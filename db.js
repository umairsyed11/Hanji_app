// Postgres in production (DATABASE_URL). With no DATABASE_URL, a local
// embedded Postgres (PGlite) is used so the app runs on a laptop with no setup.
const SCHEMA = [
  `create table if not exists users (
    id serial primary key,
    email text unique not null,
    business text not null,
    pass text not null,
    mcp_token text unique not null,
    created_at timestamptz not null default now())`,
  `create table if not exists sessions (
    token_hash text primary key,
    user_id int not null references users(id) on delete cascade,
    expires_at timestamptz not null)`,
  `create table if not exists proposals (
    id serial primary key,
    user_id int not null references users(id) on delete cascade,
    slug text unique not null,
    draft jsonb not null,
    live jsonb,
    version int not null default 0,
    source text not null default 'app',
    views int not null default 0,
    last_viewed_at timestamptz,
    accepted_by text,
    accepted_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now())`,
  `create index if not exists proposals_user on proposals(user_id)`,
];

async function connect() {
  let run;
  if (process.env.DATABASE_URL) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
    pool.on('error', (e) => console.error('db pool', e.message));
    run = (sql, args) => pool.query(sql, args);
  } else {
    if (process.env.VERCEL || process.env.NODE_ENV === 'production') {
      throw new Error('DATABASE_URL is not set');
    }
    const name = '@electric-sql/pglite'; // kept in a variable so hosts do not bundle it
    const { PGlite } = await import(name);
    const lite = new PGlite(process.env.LOCAL_DB || './.localdb');
    run = (sql, args) => lite.query(sql, args);
  }
  for (const s of SCHEMA) await run(s);
  return run;
}

let ready;
export async function q(sql, args = []) {
  ready ??= connect().catch((e) => { ready = undefined; throw e; });
  return (await (await ready)(sql, args)).rows;
}
