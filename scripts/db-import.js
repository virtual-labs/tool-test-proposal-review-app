// Copies the Google Sheets workbook into the PostgreSQL database.
//
//   npm run db:import                      dry run: loads everything, runs the checks, then undoes it
//   npm run db:import:commit         loads and saves, only if every check passes
//   npm run db:import:replace        empties the imported tables first, then loads and saves
//
// Reads the workbook with the app's Google service account (read-only) and writes with
// DATABASE_MIGRATION_URL and DATABASE_CA_CERT, all from .env.local or .env.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { GoogleAuth } from 'google-auth-library';
import pg from 'pg';
import { Sheets } from '../src/sheets.js';
import { SOURCE_TABS, DATA_TABLES, buildImport, loadImport, checkImport } from '../src/db/import-workbook.js';
import { connectionConfig, describeError } from './db-migrate.js';

export async function runImport(client, built, { commit = false, replace = false, log = console.log } = {}) {
  await client.query('begin');
  try {
    await client.query("select set_config('app.request_id', $1, true)", [`import-${new Date().toISOString()}`]);
    const existing = (await client.query('select (select count(*) from core.users) + (select count(*) from core.proposals) as n')).rows[0].n;
    if (Number(existing) > 0) {
      if (!replace) throw new Error('The database already holds data. Run npm run db:import:replace to empty the imported tables and import again.');
      const appWrites = (await client.query('select count(*)::int as n from audit.audit_log where actor_user_id is not null')).rows[0].n;
      if (appWrites > 0) throw new Error(`The portal has already saved ${appWrites} change(s) to this database. --replace is refused so live data is not lost.`);
      await client.query(`truncate ${DATA_TABLES.join(', ')}, audit.audit_log restart identity`);
      log('Emptied the imported tables.');
    }
    // Numbers taken by an earlier dry run are not given back by its rollback, so
    // experiment IDs restart at EXP-0001 on every import into the empty tables.
    await client.query('alter sequence core.experiment_number restart with 1');
    await loadImport(client, built.data);
    const checks = await checkImport(client, built.data);
    for (const item of checks) log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name}${item.ok ? '' : `\n      expected ${JSON.stringify(item.expected).slice(0, 300)}\n      found    ${JSON.stringify(item.actual).slice(0, 300)}`}`);
    const failed = checks.filter(item => !item.ok).length;
    if (failed) throw new Error(`${failed} check(s) failed. Nothing was saved.`);
    if (!commit) {
      await client.query('rollback');
      log('Dry run: every check passed and nothing was saved. Run npm run db:import:commit to save.');
      return { saved: false, checks };
    }
    await client.query('commit');
    log('Saved. Every check passed.');
    return { saved: true, checks };
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  }
}

function summary(data, log) {
  log(`Read: ${data.users.length} users, ${data.proposals.length} proposals, ${data.reviews.length} reviews, ` +
    `${data.drafts.length} drafts, ${data.experiments.length} experiments, ${data.people.length} proposers.`);
}

// Groups notes by kind: one line per kind, with the proposals and values affected.
export function printWarnings(warnings, log) {
  const kinds = new Map();
  for (const warning of warnings) {
    if (!kinds.has(warning.kind)) kinds.set(warning.kind, []);
    kinds.get(warning.kind).push(warning);
  }
  for (const [kind, list] of kinds) {
    log(`NOTE  ${kind}: ${list.length} proposal(s)`);
    for (const warning of list) log(`        ${warning.proposalId}${warning.items.length ? `: ${warning.items.join(', ')}` : ''}`);
  }
}

async function main() {
  const commit = process.argv.includes('--commit'), replace = process.argv.includes('--replace');
  const env = process.env;
  for (const name of ['GOOGLE_CLIENT_EMAIL', 'GOOGLE_PRIVATE_KEY', 'GOOGLE_SPREADSHEET_ID']) {
    if (!env[name]) throw new Error(`${name} is not set. It is the same setting the app uses to read the workbook.`);
  }
  const auth = new GoogleAuth({ credentials: { client_email: env.GOOGLE_CLIENT_EMAIL, private_key: env.GOOGLE_PRIVATE_KEY.replaceAll('\\n', '\n') },
    scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'] });
  const snapshot = await new Sheets({}, auth).snapshot(env.GOOGLE_SPREADSHEET_ID, SOURCE_TABS);
  const built = buildImport(snapshot, { timeZone: env.SPREADSHEET_TIME_ZONE || 'Asia/Kolkata' });
  summary(built.data, console.log);
  printWarnings(built.warnings, console.log);
  if (built.problems.length) {
    built.problems.forEach(problem => console.error(`PROBLEM  ${problem}`));
    throw new Error(`${built.problems.length} problem(s) in the workbook. Fix them in the sheet and run again. Nothing was written.`);
  }
  const caPath = env.DATABASE_CA_CERT;
  const ca = caPath ? await readFile(caPath, 'utf8') : undefined;
  const client = new pg.Client(connectionConfig(env.DATABASE_MIGRATION_URL, caPath, ca));
  console.log('Connecting to the database…');
  await client.connect();
  console.log('Connected. Loading and checking (this takes a few seconds)…');
  try {
    await runImport(client, built, { commit, replace });
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(`ERROR  ${describeError(error)}`); process.exitCode = 1; });
}
