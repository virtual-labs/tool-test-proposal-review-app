import test from 'node:test';
import assert from 'node:assert/strict';
import { runImport } from '../scripts/db-import.js';
import { buildImport } from '../src/db/import-workbook.js';
import { PostgresData, TAB_HEADERS, poolConfig } from '../src/postgres.js';
import { createDomain } from '../src/domain.js';
import { DATA_SHEETS, Portal } from '../src/service.js';
import { config } from '../src/config.js';
import { ID1, ID2, review, workbook, workbookTabs, database, portalPool } from './db-fixtures.js';

const LDC = { email: 'ldc@example.com', activeRole: 'LDC', expiresAt: Date.now() + 3600000 };

async function loaded(options) {
  const { db, client } = await database();
  const built = buildImport(workbook(options));
  assert.deepEqual(built.problems, []);
  await runImport(client, built, { commit: true, log: () => {} });
  return new PostgresData({}, portalPool(db));
}

const records = (snapshot, name) => {
  const [headers, ...rows] = snapshot.getSheetByName(name).getDataRange().getValues();
  return rows.map(row => Object.fromEntries(headers.map((header, i) => [header, row[i]])));
};

test('the database hands domain.js the same tabs and columns as the Google Sheet', async () => {
  const data = await loaded();
  const snapshot = await data.snapshot('x', DATA_SHEETS, LDC);
  for (const name of DATA_SHEETS) assert.deepEqual(snapshot.getSheetByName(name).getDataRange().getValues()[0], TAB_HEADERS[name]);
  const [ldc, admin] = records(snapshot, 'Users');
  assert.deepEqual([ldc.Email, ldc.Role, ldc['Secondary Role'], ldc.Status, ldc.Domain], ['ldc@example.com', 'LDC', 'PIC', 'Active', 'Computer Science & Engineering']);
  assert.deepEqual([admin.Role, admin.Domain], ['Admin', 'Not Applicable']);
  const [reviewed, pending] = records(snapshot, 'Proposals');
  assert.deepEqual([reviewed.Set, reviewed.Status, reviewed.Reviewer, reviewed['Reviewer Email'], reviewed['Assigned LDC'], reviewed['No. of Experiments']],
    ['Set A', 'Reviewed', 'Reviewer One', 'ldc@example.com', 'Reviewer One', 2]);
  assert.equal(reviewed['Review Date'], '2026-11-13T17:08:59.000Z');
  assert.deepEqual([pending.Status, pending.Reviewer, pending['Review Date']], ['', '', '']);
  const [completed] = records(snapshot, 'Completed Reviews');
  assert.deepEqual([completed['Review ID'], completed.Role, completed.Rank, completed.Selected, completed['Rank Order Mode'], completed['Overall Rating (1–6)'], completed['Form Version']],
    [ID1, 'LDC', 1, 'Yes', 'Manual', 5, 2]);
  assert.equal(completed['Shared With Domain'], '');
  // The read screens run unchanged on it.
  const domain = createDomain(snapshot, LDC);
  assert.deepEqual(domain.currentUser().roles, ['LDC', 'PIC']);
  assert.equal(domain.getInitialData('cookie').personal.reviewed.length, 1);
});

test('lists keep sheet order, and review rows use the proposal\'s domain', async () => {
  const tabs = workbookTabs({ reviews: [review(ID1, 'A_CSE02'), review(ID2, 'A_CSE01', { Rank: 2 })] });
  const proposals = tabs.Proposals;
  tabs.Proposals = [proposals[0], proposals[2], proposals[1]];
  const { db, client } = await database();
  const built = buildImport({ getSheetByName: name => tabs[name] ? { values: tabs[name], cells: [] } : null });
  await runImport(client, built, { commit: true, log: () => {} });
  const snapshot = await new PostgresData({}, portalPool(db)).snapshot('x', DATA_SHEETS, LDC);
  assert.deepEqual(records(snapshot, 'Proposals').map(p => p['Proposal ID']), ['A_CSE02', 'A_CSE01']);
  assert.deepEqual(records(snapshot, 'Completed Reviews').map(r => r['Proposal ID']), ['A_CSE02', 'A_CSE01']);
});

test('a review row whose domain disagrees with its proposal is reported at import', () => {
  const tabs = workbookTabs();
  tabs['Completed Reviews'][0].push('Domain');
  tabs['Completed Reviews'][1].push('FA');
  const { warnings } = buildImport({ getSheetByName: name => tabs[name] ? { values: tabs[name], cells: [] } : null });
  const found = warnings.find(w => w.kind.startsWith('Completed Reviews row disagrees'));
  assert.deepEqual(found?.items, ['Domain "FA" (Proposals: "Computer Science & Engineering")']);
});

test('the database shows nothing without a valid sign-in, and sign-in uses the primary role', async () => {
  const data = await loaded();
  for (const session of [null, { email: 'ldc@example.com', activeRole: 'Admin' }, { email: 'nobody@example.com', activeRole: 'LDC' }]) {
    const snapshot = await data.snapshot('x', ['Users', 'Completed Reviews'], session);
    assert.equal(snapshot.getSheetByName('Users').getLastRow(), 1);
    assert.equal(snapshot.getSheetByName('Completed Reviews').getLastRow(), 1);
  }
  assert.deepEqual(await data.registeredUser('LDC@example.com'), { primaryRole: 'LDC' });
  assert.deepEqual(await data.registeredUser('admin@example.com'), { primaryRole: 'Admin' });
  assert.equal(await data.registeredUser('nobody@example.com'), null);
});

test('a save goes through the database inside the portal lock, and reads stay read-only', async () => {
  const data = await loaded();
  let locked = 0;
  const lock = { withLock: async (_key, callback) => { locked++; return callback({ assert() {}, async verify() {} }); } };
  const portal = new Portal({ spreadsheetId: 'x' }, data, lock, null);
  const saved = await portal.execute('saveDraft', ['cookie', { proposalId: 'A_CSE02', draftVersion: '' }], LDC);
  assert.equal(saved.success, true);
  assert.equal(locked, 1);
  const drafts = records(await data.snapshot('x', ['Draft Reviews'], LDC), 'Draft Reviews');
  assert.deepEqual(drafts.map(d => [d['Proposal ID'], d.Status, d.Revision]), [['A_CSE02', 'Draft', saved.version]]);
  const result = await portal.execute('getRankingData', ['cookie'], LDC);
  assert.ok(Array.isArray(result.proposals));
  assert.equal(locked, 1);
});

test('DATA_SOURCE settings and the database connection settings', () => {
  const base = { APP_ORIGIN: 'http://localhost:3000', REDIS_REST_URL: 'https://redis.example.com', REDIS_REST_TOKEN: 't',
    OTP_SECRET: 'o'.repeat(32), MAIL_RELAY_URL: 'https://script.google.com/macros/s/abc/exec', MAIL_RELAY_SECRET: 'm'.repeat(32) };
  assert.throws(() => config({ ...base, DATA_SOURCE: 'excel' }), /DATA_SOURCE/);
  assert.throws(() => config({ ...base }), /GOOGLE_CLIENT_EMAIL/);
  assert.throws(() => config({ ...base, DATA_SOURCE: 'postgres' }), /DATABASE_URL/);
  const settings = config({ ...base, DATA_SOURCE: 'Postgres', DATABASE_URL: 'postgresql://u:p@db.example.com:6543/postgres?sslmode=require', DATABASE_CA_CERT: '-----BEGIN CERTIFICATE-----\\nabc' });
  assert.equal(settings.dataSource, 'postgres');
  const pool = poolConfig(settings);
  assert.equal(pool.connectionString, 'postgresql://u:p@db.example.com:6543/postgres');
  assert.equal(pool.ssl.ca, '-----BEGIN CERTIFICATE-----\nabc');
  assert.equal(pool.ssl.rejectUnauthorized, true);
});
