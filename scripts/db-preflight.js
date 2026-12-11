// Checks that the database is ready for the portal, before the switch-over and any time after.
// It only reads: nothing is changed.
//
//   npm run db:preflight
//
// Needs DATABASE_MIGRATION_URL (postgres, port 5432), DATABASE_URL (portal_app, port 6543)
// and DATABASE_CA_CERT.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { connectionConfig, describeError, pendingMigrations } from './db-migrate.js';
import { PostgresData } from '../src/postgres.js';
import { createDomain } from '../src/domain.js';
import { DATA_SHEETS } from '../src/service.js';

const SCHEMAS = ['app', 'core', 'review', 'audit'];

// owner: a client signed in as the schema owner. data: the portal's own connection (portal_app).
export async function preflight({ owner, data, appUrl = '' }) {
  const results = [];
  const check = async (name, fn) => {
    try {
      const outcome = await fn();
      results.push({ name, level: outcome?.level || 'pass', detail: outcome?.detail || '' });
    } catch (error) {
      results.push({ name, level: 'fail', detail: describeError(error) });
    }
  };
  const one = async (sql, params) => (await owner.query(sql, params)).rows[0];

  await check('Database server', async () => ({ detail: `PostgreSQL ${(await one('show server_version')).server_version}` }));
  await check('All migrations applied', async () => {
    const pending = await pendingMigrations(owner);
    if (pending.length) return { level: 'fail', detail: `Not applied: ${pending.map(p => p.filename).join(', ')}. Run npm run db:migrate.` };
    return { detail: `${(await one('select count(*)::int as n from app.schema_migrations')).n} files` };
  });
  await check('portal_app is a limited login', async () => {
    const role = await one(`select rolsuper, rolbypassrls, rolcanlogin from pg_roles where rolname = 'portal_app'`);
    if (!role) return { level: 'fail', detail: 'The portal_app role does not exist.' };
    if (role.rolsuper || role.rolbypassrls) return { level: 'fail', detail: 'portal_app can bypass the access rules. It must not.' };
    if (!role.rolcanlogin) return { level: 'fail', detail: 'portal_app cannot log in.' };
  });
  await check('Access rules switched on for every table', async () => {
    const { rows } = await owner.query(`select n.nspname || '.' || c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = any($1) and c.relkind = 'r' and not c.relrowsecurity and c.relname <> 'schema_migrations' order by 1`, [SCHEMAS.slice(1)]);
    if (rows.length) return { level: 'fail', detail: `Row-level security is off on: ${rows.map(r => r.name).join(', ')}` };
  });
  await check('Supabase Data API roles cannot reach the portal data', async () => {
    const { rows } = await owner.query(`select r.rolname, s as schema from pg_roles r, unnest($1::text[]) s
      where r.rolname in ('anon', 'authenticated') and has_schema_privilege(r.rolname, s, 'USAGE')`, [SCHEMAS]);
    if (rows.length) return { level: 'fail', detail: rows.map(r => `${r.rolname} can use schema ${r.schema}`).join('; ') };
  });
  await check('portal_app can save reviews', async () => {
    const tables = ['review.drafts', 'review.reviews', 'review.review_ratings', 'review.rankings', 'review.selections', 'review.review_shares'];
    const missing = [];
    for (const table of tables) if (!(await one(`select has_table_privilege('portal_app', $1, 'INSERT') as ok`, [table])).ok) missing.push(table);
    if (missing.length) return { level: 'fail', detail: `No insert permission on ${missing.join(', ')}` };
  });
  let admin;
  await check('Data is loaded', async () => {
    const counts = await one(`select (select count(*)::int from core.proposals) as proposals, (select count(*)::int from review.reviews) as reviews,
      (select count(*)::int from core.experiments) as experiments, (select count(*)::int from core.users where status = 'active') as active_users`);
    admin = (await one(`select u.email from core.users u join core.user_roles r on r.user_id = u.user_id
      where u.status = 'active' and r.role_code = 'admin' and r.revoked_at is null order by u.email limit 1`))?.email;
    const detail = `${counts.proposals} proposals, ${counts.reviews} reviews, ${counts.experiments} experiments, ${counts.active_users} active users`;
    if (!counts.proposals || !counts.active_users) return { level: 'fail', detail: `${detail}. Run the import.` };
    if (!admin) return { level: 'fail', detail: `${detail}; no active Admin.` };
    return { detail };
  });
  await check('Development Tracking', async () => {
    if (!(await one(`select to_regclass('development.statuses') is not null as ok`)).ok) return { level: 'warn', detail: 'not installed yet (migration 0008)' };
    const d = await one(`select (select count(*)::int from development.statuses) as statuses,
        (select is_enabled from core.modules where module_code = 'development') as enabled,
        (select string_agg(i.code, ', ' order by i.code) from development.pilot_institutes p join core.institutes i using (institute_id)) as pilot,
        (select count(distinct ur.user_id)::int from core.user_roles ur where ur.role_code = 'pic' and ur.module_code = 'review' and ur.revoked_at is null
           and not exists (select 1 from core.user_roles x where x.user_id = ur.user_id and x.role_code = 'pic' and x.module_code = 'development' and x.revoked_at is null)) as pics_missing`);
    if (d.statuses !== 8) return { level: 'fail', detail: `${d.statuses} statuses instead of 8` };
    const state = !d.enabled ? 'switched off (Admins only)' : d.pilot ? `pilot: ${d.pilot}` : 'released to every institute';
    if (d.pics_missing) return { level: 'warn', detail: `${state}; ${d.pics_missing} PIC(s) have no Development Tracking role` };
    return { detail: state };
  });
  await check('Saves made through the portal so far', async () => {
    const { n, last } = await one(`select count(*)::int as n, max(occurred_at) as last from audit.audit_log where actor_user_id is not null`);
    return n ? { level: 'warn', detail: `${n} changes, the last at ${new Date(last).toISOString()}. npm run db:import:replace will refuse to run.` }
      : { detail: 'none yet, so a fresh import is still possible' };
  });
  await check('Portal connection (DATABASE_URL)', async () => {
    if (!appUrl) return;
    const url = new URL(appUrl);
    const notes = [];
    if (!/^portal_app([.]|$)/.test(decodeURIComponent(url.username))) notes.push('the user should be portal_app.<project-ref>');
    if (url.port !== '6543') notes.push('use the transaction pooler, port 6543');
    if (notes.length) return { level: 'fail', detail: notes.join('; ') };
  });
  await check('Sign-in and Admin dashboard work as portal_app', async () => {
    if (!admin) return { level: 'fail', detail: 'No active Admin to sign in as.' };
    const user = await data.registeredUser(admin);
    if (!user) return { level: 'fail', detail: `${admin} cannot sign in.` };
    const session = { email: admin, activeRole: 'Admin', expiresAt: Date.now() + 60000 };
    const snapshot = await data.snapshot(DATA_SHEETS, session);
    const board = createDomain(snapshot, session).getAdminData('cookie');
    const shown = board.all.reviewed.length + board.all.pending.length;
    return { detail: `${admin} sees ${shown} proposals on the Admin dashboard` };
  });
  return results;
}

export function printPreflight(results, log = console.log) {
  for (const r of results) log(`${{ pass: 'PASS', warn: 'NOTE', fail: 'FAIL' }[r.level]}  ${r.name}${r.detail ? `: ${r.detail}` : ''}`);
  const failed = results.filter(r => r.level === 'fail').length;
  log(failed ? `\n${failed} check(s) failed. Fix these before switching over.` : '\nReady.');
  return failed;
}

async function main() {
  const env = process.env;
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is not set. Add it to .env.');
  const ca = readFileSync(env.DATABASE_CA_CERT || '', 'utf8');
  const owner = new pg.Client(connectionConfig(env.DATABASE_MIGRATION_URL, env.DATABASE_CA_CERT, ca));
  console.log('Connecting to the database…');
  await owner.connect();
  const data = new PostgresData({ databaseUrl: env.DATABASE_URL, databaseCa: env.DATABASE_CA_CERT });
  try {
    process.exitCode = printPreflight(await preflight({ owner, data, appUrl: env.DATABASE_URL })) ? 1 : 0;
  } finally {
    await owner.end();
    await data.end();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch(error => { console.error(describeError(error)); process.exitCode = 1; });
}
