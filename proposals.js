// Everything that reads or changes a proposal. The web app and the MCP server
// both go through here, so they follow the same rules.
import crypto from 'node:crypto';
import { z } from 'zod';
import { q } from './db.js';

const text = (max) => z.string().trim().max(max);

export const fields = {
  title: text(160).min(1).describe('Proposal title, e.g. "Website redesign for Sharma Sweets"'),
  client_name: text(120).min(1).describe('Client or company the proposal is for'),
  intro: text(3000).describe('Short opening: the client\'s problem and the outcome promised'),
  sections: z.array(z.object({ heading: text(160), body: text(5000) })).max(15)
    .describe('Scope of work, deliverables, approach. Plain text; start lines with "- " for bullets'),
  items: z.array(z.object({
    description: text(300),
    qty: z.number().min(0).max(100000),
    price: z.number().min(0).max(1e9).describe('Price per unit, before tax'),
  })).max(40).describe('Priced line items. Use only prices the user gave. The app calculates totals'),
  tax_percent: z.number().min(0).max(100).describe('Tax rate, e.g. 18 for 18% GST. 0 if the user did not mention tax'),
  currency: z.enum(['INR', 'USD', 'EUR', 'GBP']),
  timeline: text(1500).describe('Delivery timeline'),
  terms: text(3000).describe('Payment terms and conditions'),
};

const full = z.object({
  title: fields.title,
  client_name: fields.client_name,
  intro: fields.intro.default(''),
  sections: fields.sections.default([]),
  items: fields.items.default([]),
  tax_percent: fields.tax_percent.default(0),
  currency: fields.currency.default('INR'),
  timeline: fields.timeline.default(''),
  terms: fields.terms.default(''),
});

const cents = (n) => Math.round(n * 100);
export function totals(d) {
  const subtotal = d.items.reduce((s, i) => s + cents(i.qty * i.price), 0);
  const tax = Math.round((subtotal * d.tax_percent) / 100);
  return { subtotal: subtotal / 100, tax: tax / 100, total: (subtotal + tax) / 100 };
}
export function money(n, currency) {
  return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
    style: 'currency', currency, minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
  }).format(n);
}
export function status(p) {
  if (p.accepted_at) return 'Accepted';
  if (!p.live) return 'Draft';
  return p.views > 0 ? 'Viewed' : 'Sent';
}
// jsonb reorders keys, so compare through the schema's own order.
export const hasUnpublished = (p) =>
  !!p.live && JSON.stringify(full.parse(p.draft)) !== JSON.stringify(full.parse(p.live));

export class Problem extends Error {}

export async function create(userId, input, source) {
  const d = full.parse(input);
  const slug = crypto.randomBytes(9).toString('base64url');
  const [p] = await q(
    'insert into proposals(user_id, slug, draft, source) values ($1,$2,$3,$4) returning *',
    [userId, slug, JSON.stringify(d), source]);
  return p;
}
export const list = (userId) =>
  q('select * from proposals where user_id=$1 order by updated_at desc, id desc limit 200', [userId]);

export async function get(userId, id) {
  const n = Number(id);
  if (!Number.isInteger(n) || n < 1 || n > 2147483647) return undefined;
  return (await q('select * from proposals where id=$1 and user_id=$2', [n, userId]))[0];
}
export async function update(userId, id, changes) {
  const p = await get(userId, id);
  if (!p) throw new Problem('No proposal with that id.');
  if (p.accepted_at) throw new Problem('The client has already accepted this proposal, so it is locked.');
  const given = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined));
  const d = full.parse({ ...p.draft, ...given });
  const [row] = await q(
    `update proposals set draft=$1, updated_at=now()
     where id=$2 and user_id=$3 and accepted_at is null returning *`,
    [JSON.stringify(d), p.id, userId]);
  if (!row) throw new Problem('The client has just accepted this proposal, so it is locked.');
  return row;
}
export const publish = (userId, id) => q(
  `update proposals set live=draft, version=version+1, updated_at=now()
   where id=$1 and user_id=$2 and accepted_at is null returning *`, [id, userId]);
export const unpublish = (userId, id) => q(
  `update proposals set live=null, updated_at=now()
   where id=$1 and user_id=$2 and accepted_at is null`, [id, userId]);
export const remove = (userId, id) =>
  q('delete from proposals where id=$1 and user_id=$2 and accepted_at is null', [id, userId]);

export const bySlug = async (slug) => (await q(
  `select p.*, u.business, u.email from proposals p join users u on u.id=p.user_id
   where slug=$1 and live is not null`, [slug]))[0];
export const countView = (id) =>
  q('update proposals set views=views+1, last_viewed_at=now() where id=$1', [id]);
// The version check means a client can only accept exactly what was on their screen.
export const accept = (slug, version, name) => q(
  `update proposals set accepted_by=$3, accepted_at=now()
   where slug=$1 and version=$2 and live is not null and accepted_at is null returning id`,
  [slug, version, name]);
