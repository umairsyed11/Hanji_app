# HaanJi

Proposals for freelancers and small agencies. The user's own Claude writes the proposal and saves it here over MCP. HaanJi lets a person edit it, puts it live on a link, counts client views and records acceptance. There is no AI in this app and no AI key.

## Run on a laptop

    npm install
    npm start        # http://localhost:3000, uses a local embedded database
    npm test         # end-to-end check, including a real MCP client

## Put it live

1. Create a free Postgres database at neon.tech and copy its connection string.
2. Push this folder to a GitHub repository.
3. On vercel.com, import that repository. Add an environment variable `DATABASE_URL` with the connection string. Deploy.
4. Open the site and sign up. Tables are created on first use.

Optional: set `BASE_URL` (for example `https://haanji.example.com`) if you use your own domain.

## Connect to Claude

Sign in, open **Connect Claude**, copy the private link. In Claude: Customize, Connectors, Add, Custom, Web. Paste the link and add it.

## MCP actions

| Action | What it does |
|---|---|
| `create_proposal` | Saves a new draft |
| `update_proposal` | Changes a draft; the live page stays as it is until a person publishes |
| `list_proposals` | Status, client views and totals |
| `get_proposal` | Reads one full draft |

Claude cannot publish, delete or accept. Those are human clicks in the app.

## Files

`server.js` web routes, `mcp.js` MCP server, `proposals.js` rules and totals, `views.js` HTML, `db.js` database.

## Known limits

No password reset or email yet. The MCP link itself is the credential, so keep it private; it can be replaced on the Connect page.
