import test from 'node:test';
import assert from 'node:assert/strict';
import { preflight } from '../scripts/db-preflight.js';
import { Portal } from '../src/service.js';
import { TestDatabase, settings } from './fixtures.js';

async function setup() {
  const database = new TestDatabase();
  const db = await database.ready;
  const owner = { async query(sql, params) { if (params) return db.query(sql, params); const r = await db.exec(sql); return r.at(-1) ?? { rows: [] }; } };
  const run = appUrl => preflight({ owner, data: database, appUrl });
  return { database, owner, run };
}
const levels = results => Object.fromEntries(results.map(r => [r.name, r.level]));

test('a freshly imported database passes every pre-flight check', async () => {
  const { run } = await setup();
  const results = await run('postgresql://portal_app.ref:secret@aws-1-ap-south-1.pooler.supabase.com:6543/postgres');
  assert.deepEqual(results.filter(r => r.level !== 'pass'), []);
  assert.match(results.find(r => r.name.startsWith('Sign-in')).detail, /admin@example\.com sees 2 proposals/);
});

test('pre-flight reports saves already made, a wrong connection and switched-off access rules', async () => {
  const { database, owner, run } = await setup();
  await new Portal(settings, database, null).execute('saveDraft', ['cookie', { proposalId: 'A_P1', draftVersion: '' }], { email: 'ldc@example.com', activeRole: 'LDC' });
  await owner.query('alter table review.drafts disable row level security');
  const found = levels(await run('postgresql://postgres.ref:secret@aws-1-ap-south-1.pooler.supabase.com:5432/postgres'));
  assert.equal(found['Saves made through the portal so far'], 'warn');
  assert.equal(found['Portal connection (DATABASE_URL)'], 'fail');
  assert.equal(found['Access rules switched on for every table'], 'fail');
  assert.equal(found['All migrations applied'], 'pass');
});
