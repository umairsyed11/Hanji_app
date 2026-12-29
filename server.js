import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { ZodError } from 'zod';
import { q } from './db.js';
import * as P from './proposals.js';
import * as V from './views.js';
import { handleMcp } from './mcp.js';

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; frame-ancestors 'none'; base-uri 'none'",
  });
  next();
});
app.use(express.static(fileURLToPath(new URL('./public', import.meta.url))));

const base = (req) => (process.env.BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex');
const secret = () => crypto.randomBytes(24).toString('base64url');

// ---------- MCP: the private link identifies the user ----------
app.post('/mcp/:token', express.json({ limit: '1mb' }), async (req, res) => {
  const [user] = await q('select * from users where mcp_token=$1', [req.params.token]);
  if (!user) return res.status(404).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Unknown MCP link' }, id: null });
  await handleMcp(req, res, user, base(req));
});
app.all('/mcp/:token', (req, res) => res.status(405).set('Allow', 'POST')
  .json({ jsonrpc: '2.0', error: { code: -32000, message: 'Add this link to Claude as a custom connector' }, id: null }));

// ---------- web ----------
app.use(express.urlencoded({ extended: false, limit: '300kb', parameterLimit: 500 }));
app.use((req, res, next) => { // block form posts coming from other sites
  const origin = req.get('origin');
  if (req.method === 'POST' && origin && (origin === 'null' || new URL(origin).host !== req.get('host'))) {
    return res.status(403).send(V.message('Request blocked', 'That form came from another site.'));
  }
  next();
});
app.use(async (req, res, next) => {
  const token = /(?:^|;\s*)sid=([^;]+)/.exec(req.get('cookie') || '')?.[1];
  if (token) {
    [req.user] = await q(`select u.* from sessions s join users u on u.id=s.user_id
      where s.token_hash=$1 and s.expires_at > now()`, [hash(token)]);
  }
  next();
});
const need = (req, res, next) => (req.user ? next() : res.redirect('/login'));
const limit = rateLimit({ windowMs: 15 * 60e3, limit: 30, skip: (r) => r.method !== 'POST', standardHeaders: true, legacyHeaders: false });

const scrypt = promisify(crypto.scrypt);
async function hashPass(pw) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${(await scrypt(pw, salt, 64)).toString('hex')}`;
}
async function checkPass(pw, stored) {
  const [salt, key] = stored.split(':');
  return crypto.timingSafeEqual(await scrypt(pw, Buffer.from(salt, 'hex'), 64), Buffer.from(key, 'hex'));
}
async function startSession(req, res, userId) {
  const token = secret();
  await q("insert into sessions values ($1,$2, now() + interval '30 days')", [hash(token), userId]);
  res.cookie('sid', token, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 30 * 864e5 });
  res.redirect('/proposals');
}

app.get('/', (req, res) => (req.user ? res.redirect('/proposals') : res.send(V.landing())));
app.get('/signup', (req, res) => res.send(V.auth('signup')));
app.get('/login', (req, res) => res.send(V.auth('login')));

app.post('/signup', limit, async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const business = String(req.body?.business || '').trim().slice(0, 100);
  const password = String(req.body?.password || '');
  const fail = (m) => res.status(400).send(V.auth('signup', m, { email, business }));
  if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 200) return fail('Enter a valid email address.');
  if (!business) return fail('Enter your business name.');
  if (password.length < 8 || password.length > 200) return fail('Use a password of at least 8 characters.');
  const [u] = await q(`insert into users(email, business, pass, mcp_token) values ($1,$2,$3,$4)
    on conflict (email) do nothing returning id`, [email, business, await hashPass(password), secret()]);
  if (!u) return fail('That email already has an account. Log in instead.');
  await startSession(req, res, u.id);
});
app.post('/login', limit, async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const [u] = await q('select * from users where email=$1', [email]);
  if (!u || !(await checkPass(String(req.body?.password || '').slice(0, 200), u.pass))) {
    return res.status(400).send(V.auth('login', 'That email and password do not match.', { email }));
  }
  await startSession(req, res, u.id);
});
app.post('/logout', async (req, res) => {
  const token = /(?:^|;\s*)sid=([^;]+)/.exec(req.get('cookie') || '')?.[1];
  if (token) await q('delete from sessions where token_hash=$1', [hash(token)]);
  res.clearCookie('sid').redirect('/');
});

app.get('/connect', need, (req, res) => res.send(V.connect(req.user, `${base(req)}/mcp/${req.user.mcp_token}`)));
app.post('/connect/reset', need, async (req, res) => {
  await q('update users set mcp_token=$1 where id=$2', [secret(), req.user.id]);
  res.redirect('/connect');
});

app.get('/proposals', need, async (req, res) => res.send(V.dashboard(req.user, await P.list(req.user.id))));
app.post('/proposals', need, async (req, res) => {
  const p = await P.create(req.user.id, { title: 'Untitled proposal', client_name: 'Client name' }, 'app');
  res.redirect(`/proposals/${p.id}`);
});

const own = async (req, res, next) => {
  req.p = await P.get(req.user.id, req.params.id);
  if (!req.p) return res.status(404).send(V.message('Not found', 'There is no such proposal in your account.', req.user));
  next();
};
const NOTICES = { saved: 'Draft saved.', live: 'Published. Copy the client link and send it.', off: 'The client page is offline.' };
app.get('/proposals/:id', need, own, (req, res) =>
  res.send(V.editor(req.user, req.p, base(req), Object.hasOwn(NOTICES, req.query.ok) ? NOTICES[req.query.ok] : '')));

const arr = (v) => (v === undefined ? [] : [].concat(v));
app.post('/proposals/:id', need, own, async (req, res) => {
  const b = req.body || {};
  const bodies = arr(b.s_body), qty = arr(b.i_qty), price = arr(b.i_price);
  const input = {
    title: b.title, client_name: b.client_name, intro: b.intro, timeline: b.timeline, terms: b.terms,
    currency: b.currency, tax_percent: Number(b.tax_percent || 0),
    sections: arr(b.s_heading).map((heading, i) => ({ heading, body: bodies[i] || '' })).filter((s) => s.heading.trim() || s.body.trim()),
    items: arr(b.i_desc).map((description, i) => ({ description, qty: Number(qty[i] || 0), price: Number(price[i] || 0) }))
      .filter((i) => i.description.trim() || i.price),
  };
  try {
    await P.update(req.user.id, req.p.id, input);
  } catch (e) {
    const msg = e instanceof ZodError ? `Not saved. Check "${String(e.issues[0].path[0]).replace('_', ' ')}": ${e.issues[0].message}`
      : e instanceof P.Problem ? e.message : null;
    if (!msg) throw e;
    return res.status(400).send(V.editor(req.user, req.p, base(req), '', msg));
  }
  if (b.do === 'publish') await P.publish(req.user.id, req.p.id);
  res.redirect(`/proposals/${req.p.id}?ok=${b.do === 'publish' ? 'live' : 'saved'}`);
});
app.post('/proposals/:id/unpublish', need, own, async (req, res) => {
  await P.unpublish(req.user.id, req.p.id);
  res.redirect(`/proposals/${req.p.id}?ok=off`);
});
app.post('/proposals/:id/delete', need, own, async (req, res) => {
  await P.remove(req.user.id, req.p.id);
  res.redirect('/proposals');
});

// ---------- the client's side ----------
const gone = (res) => res.status(404).send(V.message('Proposal not available', 'This link is not live. Ask the sender for a new one.'));
const BOT = /bot|crawl|spider|preview|whatsapp|facebookexternalhit|slack|telegram|curl|wget/i;
app.get('/p/:slug', async (req, res) => {
  const p = await P.bySlug(req.params.slug);
  if (!p) return gone(res);
  // The owner's own visits and chat-app link previews are not client views.
  if (!p.accepted_at && req.user?.id !== p.user_id && !BOT.test(req.get('user-agent') || 'bot')) await P.countView(p.id);
  res.set('Cache-Control', 'no-store').send(V.client(p));
});
app.post('/p/:slug/accept', limit, async (req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 120);
  const p = await P.bySlug(req.params.slug);
  if (!p) return gone(res);
  if (!name || req.body?.agree !== 'yes') return res.status(400).send(V.client(p, 'Enter your name and tick the box to accept.'));
  const [done] = await P.accept(req.params.slug, Number(req.body.version) || 0, name);
  if (!done) {
    const now = await P.bySlug(req.params.slug);
    if (!now) return gone(res);
    return res.status(409).send(V.client(now, now.accepted_at ? 'This proposal was already accepted.'
      : 'This proposal was updated while you were reading. Please check the new version below.'));
  }
  res.redirect(`/p/${req.params.slug}`);
});

app.use((req, res) => res.status(404).send(V.message('Page not found', 'Check the address and try again.', req.user)));
app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return next(err);
  res.status(err.status || 500).send(V.message('Something went wrong', 'Please try again in a moment.'));
});

export default app;
if (!process.env.VERCEL) {
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`HaanJi on http://localhost:${port}`));
}
