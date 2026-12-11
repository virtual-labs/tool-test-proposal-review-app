// A real PostgreSQL for tests, in memory (PGlite), with every migration and access rule.
// Test data is written as small sheet-shaped tables (see fixtures.js) and loaded with the
// same import the production data went through. The portal connects as portal_app, as it
// does in production.
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { applyMigrations } from '../scripts/db-migrate.js';
import { runImport } from '../scripts/db-import.js';
import { buildImport } from '../src/db/import-workbook.js';
import { PostgresData } from '../src/postgres.js';
import { fixtureTables } from './fixtures.js';
import { portalPool } from './db-fixtures.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RATING = /\(1–6\)$/;

// The same short test ID always becomes the same UUID.
export function testUuid(value) {
  if (UUID.test(String(value))) return String(value);
  const h = createHash('sha256').update(String(value)).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

// Fills what the import insists on but test tables usually leave out.
function importTabs(tables) {
  const tabs = structuredClone(tables);
  const records = name => {
    const [headers = [], ...rows] = tabs[name] || [];
    return rows.map(row => Object.fromEntries(headers.map((h, i) => [h, row[i]])));
  };
  const users = records('Users'), proposals = records('Proposals');
  const domains = new Set(), institutes = new Set();
  for (const row of [...users, ...proposals]) {
    const domain = String(row.Domain ?? '').trim(), institute = String(row['Institute Name'] ?? '').trim();
    if (domain && domain.toLowerCase() !== 'not applicable') domains.add(domain);
    if (institute) institutes.add(institute);
  }
  for (const row of records('Completed Reviews')) if (row['Shared Domain']) domains.add(String(row['Shared Domain']).trim());
  const listed = [...domains], codes = [...institutes];
  tabs['Dropdown-lists'] = [['Domain', 'Institute', 'Institute Full Name'],
    ...Array.from({ length: Math.max(listed.length, codes.length) }, (_, i) => [listed[i] ?? '', codes[i] ?? '', codes[i] ?? ''])];
  tabs['Proposal Experiments'] ||= [['Proposal ID', 'Number of experiments', 'List of experiments', 'Proposer Name(s)', 'Proposer Email(s)', 'Proposer Phone(s)']];

  const reviews = tabs['Completed Reviews'];
  if (reviews?.length > 1) {
    const h = reviews[0], at = name => h.indexOf(name);
    const reviewerRoles = new Map(users.map(u => [String(u.Email).toLowerCase(), u.Role]));
    reviews.slice(1).forEach((row, i) => {
      const set = (name, value) => { if (at(name) >= 0) row[at(name)] = value; };
      const value = name => at(name) >= 0 ? row[at(name)] : undefined;
      set('Review ID', testUuid(value('Review ID') || `review-${i}`));
      if (!value('Submission Date/Time')) set('Submission Date/Time', new Date(Date.UTC(2026, 9, 1, 4, 30) + i * 60000));
      if (!value('Role')) set('Role', reviewerRoles.get(String(value('Reviewer Email')).toLowerCase()) === 'Admin' ? 'Admin' : 'LDC');
      set('Form Version', 2); set('Rating Maximum', 6);
      h.forEach((name, c) => { if (RATING.test(name) && (row[c] === '' || row[c] == null)) row[c] = 5; });
      for (const c of h.map((name, c) => /Revision$/.test(name) ? c : -1).filter(c => c >= 0)) if (row[c]) row[c] = testUuid(row[c]);
    });
    // Add any missing rating columns: the import needs all eight.
    for (const name of ['Clarity of the Proposal (1–6)', 'Academic Relevance (1–6)', 'Pedagogical Value (1–6)', 'Quality of the Proposed Lab (1–6)',
      'Experiment Design (1–6)', 'Job Relevance (1–6)', 'Student Experience (1–6)', 'Overall Rating (1–6)', 'Form Version', 'Rating Maximum']) {
      if (!h.includes(name)) { h.push(name); reviews.slice(1).forEach(row => { row[h.length - 1] = name === 'Rating Maximum' ? 6 : name === 'Form Version' ? 2 : 5; }); }
    }
  }
  const drafts = tabs['Draft Reviews'];
  if (drafts?.length > 1) {
    const h = drafts[0];
    drafts.slice(1).forEach(row => { for (const name of ['Draft ID', 'Review ID', 'Revision']) { const c = h.indexOf(name); if (c >= 0 && row[c]) row[c] = testUuid(row[c]); } });
  }
  return tabs;
}

// Building a database from scratch takes about two seconds; tests copy a ready-made one per data set.
const templates = new Map();
function template(tables) {
  const key = JSON.stringify(tables);
  if (!templates.has(key)) {
    templates.set(key, (async () => {
      const tabs = importTabs(tables);
      const built = buildImport({ getSheetByName: name => tabs[name] ? { values: tabs[name], cells: [] } : null });
      if (built.problems.length) throw new Error(`Test data does not import:\n${built.problems.join('\n')}`);
      const db = new PGlite();
      const client = { async query(sql, params) { if (params) return db.query(sql, params); const r = await db.exec(sql); return r.at(-1) ?? { rows: [] }; } };
      await applyMigrations(client, () => {});
      await runImport(client, built, { commit: true, log: () => {} });
      return db;
    })());
  }
  return templates.get(key);
}

// A copied database keeps timers running until it is closed, so every copy is closed when
// the test file finishes.
const open = new Set();
export async function closeTestDatabases() {
  await Promise.all([...open].map(db => db.close().catch(() => {})));
  open.clear();
}
if (process.env.NODE_TEST_CONTEXT) (await import('node:test')).after(closeTestDatabases);

export class TestDatabase {
  constructor(tables) { this.load(tables || fixtureTables()); }

  // Replaces all data with these tables.
  load(tables) {
    const previous = this.ready;
    this.ready = (async () => {
      const before = previous && await previous.catch(() => null);
      if (before) { open.delete(before); await before.close(); }
      const db = await (await template(tables)).clone();
      open.add(db);
      this.data = new PostgresData({}, portalPool(db));
      return db;
    })();
    return this.ready;
  }

  // A copy of the data as it is now, to go back to with restore().
  async checkpoint() { return (await this.ready).clone(); }
  restore(saved) {
    const previous = this.ready;
    this.ready = (async () => {
      const before = await previous.catch(() => null);
      if (before) { open.delete(before); await before.close(); }
      const db = await saved.clone();
      open.add(db);
      this.data = new PostgresData({}, portalPool(db));
      return db;
    })();
    return this.ready;
  }

  // Runs SQL with full rights, to set up a situation or check what was stored.
  async sql(text, params) { const db = await this.ready; return (await (params ? db.query(text, params) : db.exec(text).then(r => r.at(-1)))).rows; }

  async withSnapshot(...args) { await this.ready; return this.data.withSnapshot(...args); }
  async snapshot(...args) { await this.ready; return this.data.snapshot(...args); }
  async transaction(...args) { await this.ready; return this.data.transaction(...args); }
  async registeredUser(email) { await this.ready; return this.data.registeredUser(email); }
  async actingRoles(email) { await this.ready; return this.data.actingRoles(email); }
  async close() { const db = await this.ready; open.delete(db); await db.close(); }
}
