// End-to-end check: a real MCP client creates a proposal, a person edits and
// publishes it, a client accepts it. Run: npm test
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

process.env.LOCAL_DB = 'memory://';
process.env.PORT ??= '3111';
await import('./server.js');
const B = `http://localhost:${process.env.PORT}`;
const UA = { 'user-agent': 'Mozilla/5.0 test' };

const post = (path, data, cookie, extra = {}) => fetch(B + path, {
  method: 'POST', redirect: 'manual', headers: { ...UA, ...(cookie && { cookie }), ...extra }, body: new URLSearchParams(data) });
const read = async (path, cookie) => (await fetch(B + path, { headers: { ...UA, ...(cookie && { cookie }) } })).text();
const signup = async (email) => {
  const r = await post('/signup', { email, business: 'Asha <Studio>', password: 'test-pass-1' });
  assert.equal(r.status, 302);
  const cookie = r.headers.get('set-cookie').split(';')[0];
  return { cookie, mcp: /value="(http[^"]+\/mcp\/[^"]+)"/.exec(await read('/connect', cookie))[1] };
};
const claude = async (url) => {
  const c = new Client({ name: 'test', version: '1' });
  await c.connect(new StreamableHTTPClientTransport(new URL(url)));
  return async (name, args = {}) => {
    const r = await c.callTool({ name, arguments: args });
    return r.isError ? { error: r.content[0].text } : JSON.parse(r.content[0].text);
  };
};

const a = await signup('a@example.com'), b = await signup('b@example.com');
const asA = await claude(a.mcp), asB = await claude(b.mcp);

const made = await asA('create_proposal', {
  title: 'Website for Sharma Sweets', client_name: 'Sharma Sweets', intro: '<script>x</script>', tax_percent: 18,
  sections: [{ heading: 'Scope', body: '- Home\n- Menu' }],
  items: [{ description: 'Website', qty: 1, price: 45000 }, { description: 'Photos', qty: 1, price: 12000 }] });
assert.equal(made.total, '₹67,260');
assert.equal(made.status, 'Draft');
const id = made.id;

// other accounts cannot reach it, by Claude or by browser
assert.match((await asB('get_proposal', { id })).error, /No proposal/);
assert.match((await asB('update_proposal', { id, title: 'x' })).error, /No proposal/);
assert.match(await read(`/proposals/${id}`, b.cookie), /no such proposal/);

// a person edits and publishes
const form = { title: 'Website for Sharma Sweets', client_name: 'Sharma Sweets', intro: '<script>x</script>', currency: 'INR',
  tax_percent: '18', s_heading: 'Scope', s_body: '- Home', i_desc: 'Website', i_qty: '1', i_price: '50000', timeline: '', terms: '' };
assert.equal((await post(`/proposals/${id}`, { ...form, do: 'publish' }, a.cookie)).headers.get('location'), `/proposals/${id}?ok=live`);
const { client_link } = await asA('get_proposal', { id });
const path = new URL(client_link).pathname;
let html = await read(path);
assert.match(html, /₹59,000/);
assert.ok(!html.includes('<script>x'), 'client page escapes HTML');
await read(path, a.cookie); // owner visit is not counted
assert.equal((await asA('get_proposal', { id })).client_views, 1);

// Claude's later edit stays hidden until a person publishes; a stale accept is refused
const upd = await asA('update_proposal', { id, items: [{ description: 'Website', qty: 1, price: 60000 }] });
assert.equal(upd.unpublished_changes, true);
assert.match(await read(path), /₹59,000/);
await post(`/proposals/${id}`, { ...form, i_price: '60000', do: 'publish' }, a.cookie);
assert.equal((await post(`${path}/accept`, { version: 1, name: 'R Sharma', agree: 'yes' })).status, 409);
assert.equal((await post(`${path}/accept`, { version: 2, name: 'R Sharma', agree: 'yes' })).status, 302);
assert.equal((await post(`${path}/accept`, { version: 2, name: 'Other', agree: 'yes' })).status, 409);

// accepted means locked
assert.match((await asA('update_proposal', { id, title: 'x' })).error, /locked/);
await post(`/proposals/${id}/delete`, {}, a.cookie);
const all = (await asA('list_proposals')).proposals;
assert.equal(all[0].status, 'Accepted'); assert.equal(all[0].accepted_by, 'R Sharma');

// basics
assert.equal((await post('/login', { email: 'a@example.com', password: 'wrong-pass' })).status, 400);
assert.equal((await post('/proposals', {}, a.cookie, { origin: 'https://evil.example' })).status, 403);
assert.equal((await post(`/proposals/${id}`, form)).headers.get('location'), '/login');
await post('/connect/reset', {}, a.cookie);
assert.equal((await fetch(a.mcp, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 404);
console.log('All checks passed');
process.exit(0);
