// Checks that the portal shows the same thing whether it reads the Google Sheet or PostgreSQL.
// For every active user and every role they hold, it runs each read screen against both
// sources and lists any difference. Nothing is written to either source.
//
//   npm run db:compare
//
// Needs the Google service account settings and DATABASE_URL (portal_app) plus DATABASE_CA_CERT.
import { pathToFileURL } from 'node:url';
import { GoogleAuth } from 'google-auth-library';
import { Sheets } from '../src/sheets.js';
import { PostgresData, ROLE_CODES } from '../src/postgres.js';
import { createDomain } from '../src/domain.js';
import { DATA_SHEETS } from '../src/service.js';
import { describeError } from './db-migrate.js';

const SCREENS = ['getInitialData', 'getSummaryData', 'getRankingData', 'getAdminProposals', 'getAdminUsers', 'getAdminData', 'getAdminRankings'];
const PROPOSAL_SCREENS = ['getProposal', 'getReview', 'getAssistantReview', 'downloadReview'];
// Email addresses are stored in lower case in the database, so they are compared that way.
// Revision tokens are only used to detect edits made in another tab. Blank ones in the
// sheet were given new values during the import, so they are left out of the comparison.
const IGNORED_KEY = /(version|revision)$/i;

function run(db, session, action, args) {
  try { return createDomain(db, session)[action]('cookie', ...args); }
  catch (error) { return { error: error.message }; }
}

function clean(value, ignore = IGNORED_KEY) {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(item => clean(item, ignore));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([key]) => !ignore.test(key))
      .map(([key, item]) => [key, /email/i.test(key) && typeof item === 'string' ? item.toLowerCase() : clean(item, ignore)]));
  }
  return value;
}

export function sameResult(a, b, ignore = IGNORED_KEY) {
  return differences(clean(a, ignore), clean(b, ignore));
}

function differences(a, b, path = '', found = []) {
  if (found.length >= 20) return found;
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) differences(a[key], b[key], `${path}${Array.isArray(a) ? `[${key}]` : `.${key}`}`, found);
  } else if (JSON.stringify(a) !== JSON.stringify(b)) found.push({ path: path || '(whole result)', sheet: a, database: b });
  return found;
}

// sheetDb: a snapshot of the Google Sheet. databaseSnapshot(session): a snapshot from PostgreSQL for that user.
export async function compareReads(sheetDb, databaseSnapshot, { sampleSize = 15, ignore = IGNORED_KEY } = {}) {
  const [headers, ...rows] = sheetDb.getSheetByName('Users').getDataRange().getValues();
  const emails = rows.map(row => String(row[headers.indexOf('Email')] || '').trim().toLowerCase()).filter(Boolean);
  const proposalRows = sheetDb.getSheetByName('Proposals').getDataRange().getValues();
  const ids = proposalRows.slice(1).map(row => String(row[proposalRows[0].indexOf('Proposal ID')] || '').trim()).filter(Boolean);
  const step = Math.max(1, Math.floor(ids.length / sampleSize));
  const sample = ids.filter((_, index) => index % step === 0).slice(0, sampleSize);
  const report = { sessions: 0, checks: 0, mismatches: [] };
  for (const email of [...new Set(emails)]) {
    const roles = Object.keys(ROLE_CODES).filter(activeRole => {
      try { createDomain(sheetDb, { email, activeRole }).currentUser(); return true; } catch { return false; }
    });
    for (const activeRole of roles) {
      const session = { email, activeRole, expiresAt: Date.now() + 3600000 };
      const databaseDb = await databaseSnapshot(session);
      report.sessions++;
      const calls = [...SCREENS.map(action => [action, []]), ...PROPOSAL_SCREENS.flatMap(action => sample.map(id => [action, [id]]))];
      for (const [action, args] of calls) {
        report.checks++;
        const found = sameResult(run(sheetDb, session, action, args), run(databaseDb, session, action, args), ignore);
        if (found.length) report.mismatches.push({ email, role: activeRole, action, args, found });
      }
    }
  }
  return report;
}

export function printReport(report, log = console.log) {
  log(`Compared ${report.checks} screens for ${report.sessions} user roles.`);
  if (!report.mismatches.length) { log('PASS: the database shows exactly what the Google Sheet shows.'); return; }
  log(`FAIL: ${report.mismatches.length} screens differ.`);
  process.exitCode = 1;
  for (const item of report.mismatches.slice(0, 30)) {
    log(`\n${item.email} as ${item.role}: ${item.action}(${item.args.join(', ')})`);
    for (const d of item.found.slice(0, 5)) log(`  ${d.path}\n    sheet:    ${JSON.stringify(d.sheet)?.slice(0, 200)}\n    database: ${JSON.stringify(d.database)?.slice(0, 200)}`);
  }
  if (report.mismatches.length > 30) log(`\n…and ${report.mismatches.length - 30} more.`);
}

async function main() {
  const env = process.env;
  for (const key of ['GOOGLE_CLIENT_EMAIL', 'GOOGLE_PRIVATE_KEY', 'GOOGLE_SPREADSHEET_ID', 'DATABASE_URL', 'DATABASE_CA_CERT']) {
    if (!env[key]) throw new Error(`${key} is not set. Add it to .env.local or .env.`);
  }
  const settings = { spreadsheetId: env.GOOGLE_SPREADSHEET_ID, databaseUrl: env.DATABASE_URL, databaseCa: env.DATABASE_CA_CERT };
  const client = new GoogleAuth({ credentials: { client_email: env.GOOGLE_CLIENT_EMAIL, private_key: env.GOOGLE_PRIVATE_KEY.replaceAll('\\n', '\n') },
    scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'] });
  console.log('Reading the Google Sheet…');
  const sheetDb = await new Sheets(settings, client).snapshot(settings.spreadsheetId, DATA_SHEETS);
  console.log('Connecting to the database as portal_app…');
  const database = new PostgresData(settings);
  try {
    printReport(await compareReads(sheetDb, session => database.snapshot(settings.spreadsheetId, DATA_SHEETS, session)));
  } finally {
    await database.end();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch(error => { console.error(describeError(error)); process.exitCode = 1; });
}
