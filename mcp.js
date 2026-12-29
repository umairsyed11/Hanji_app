// The plug between Claude and the app. Four actions, no AI on this side.
// Claude can only write drafts: publishing to a client is a human click in the app.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import * as P from './proposals.js';

function build(user, base) {
  const server = new McpServer({ name: 'haanji', version: '1.0.0' }, {
    instructions:
      `HaanJi stores and hosts client proposals for ${user.business}. Write the proposal yourself from what the user ` +
      'tells you, then save it with create_proposal. Never invent prices, dates or commitments: ask if a price is ' +
      'missing. Everything you save is a draft. The user reviews and publishes it in the app, so give them the edit_link.',
  });

  const view = (p) => ({
    id: p.id,
    title: p.draft.title,
    client: p.draft.client_name,
    status: P.status(p),
    total: P.money(P.totals(p.draft).total, p.draft.currency),
    client_views: p.views,
    accepted_by: p.accepted_by ?? undefined,
    accepted_at: p.accepted_at ?? undefined,
    unpublished_changes: P.hasUnpublished(p) || undefined,
    edit_link: `${base}/proposals/${p.id}`,
    client_link: p.live ? `${base}/p/${p.slug}` : undefined,
  });
  const ok = (data) => ({ content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] });
  const guard = (fn) => async (args) => {
    try { return ok(await fn(args)); } catch (e) {
      if (!(e instanceof P.Problem)) console.error('mcp', e);
      const text = e instanceof P.Problem ? e.message : 'The app could not complete that. Please try again.';
      return { isError: true, content: [{ type: 'text', text }] };
    }
  };

  const { title, client_name, ...rest } = P.fields;
  const optional = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, v.optional()]));
  const id = z.number().int().positive().describe('Proposal id from list_proposals');

  server.registerTool('create_proposal', {
    title: 'Create proposal',
    description: 'Save a new client proposal as a draft in the app. Returns a link where the user can edit and publish it.',
    inputSchema: { title, client_name, ...optional },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, guard(async (a) => view(await P.create(user.id, a, 'claude'))));

  server.registerTool('update_proposal', {
    title: 'Update proposal',
    description: 'Change fields of a proposal. Send only what changes; sections and items are replaced as whole lists, ' +
      'so call get_proposal first. A client who already has the link sees no change until the user publishes again.',
    inputSchema: { id, title: title.optional(), client_name: client_name.optional(), ...optional },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, guard(async ({ id, ...changes }) => view(await P.update(user.id, id, changes))));

  server.registerTool('list_proposals', {
    title: 'List proposals',
    description: 'List proposals with status (Draft, Sent, Viewed, Accepted), client views and totals. ' +
      'Use it to find an id or to see which clients need a follow-up.',
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, guard(async () => ({ proposals: (await P.list(user.id)).map(view) })));

  server.registerTool('get_proposal', {
    title: 'Get proposal',
    description: 'Read the full current draft of one proposal.',
    inputSchema: { id },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, guard(async ({ id }) => {
    const p = await P.get(user.id, id);
    if (!p) throw new P.Problem('No proposal with that id.');
    return { ...view(p), draft: p.draft };
  }));

  return server;
}

export async function handleMcp(req, res, user, base) {
  const server = build(user, base);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => { transport.close(); server.close(); });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}
