import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { applyMigrations, pendingMigrations } from '../scripts/db-migrate.js';

// PGlite runs PostgreSQL inside this process: no installation, no Supabase data touched.
async function database() {
  const db = new PGlite();
  const client = {
    async query(sql, params) {
      if (params) return db.query(sql, params);
      const results = await db.exec(sql);
      return results.at(-1) ?? { rows: [] };
    }
  };
  await applyMigrations(client, () => {});
  await db.exec(`
    insert into core.institutes (code, full_name) values ('IIT', 'Test Institute'), ('OTH', 'Other Institute');
    insert into core.domains (name) values ('CSE'), ('ECE');
    insert into core.users (email, full_name, institute_id, domain_id) values
      ('ldc@example.com', 'Reviewer', 1, 1), ('other@example.com', 'Other', 2, 1),
      ('admin@example.com', 'Admin', null, null), ('assistant@example.com', 'Assistant', 1, 1);
    insert into core.user_roles (user_id, role_code, module_code, is_primary)
      select user_id, 'ldc', 'review', true from core.users where email in ('ldc@example.com', 'other@example.com');
    insert into core.user_roles (user_id, role_code, module_code, is_primary)
      select user_id, 'admin', null, true from core.users where email = 'admin@example.com';
    insert into core.user_roles (user_id, role_code, module_code, is_primary)
      select user_id, 'assistant_reviewer', 'review', true from core.users where email = 'assistant@example.com';
    insert into core.proposals (proposal_id, institute_id, domain_id, lab_name) values
      ('A_P1', 1, 1, 'Test Lab'), ('A_P2', 1, 1, 'Second Lab');
  `);
  const ids = Object.fromEntries((await db.query('select email, user_id from core.users')).rows
    .map(row => [row.email.split('@')[0], row.user_id]));
  // Runs fn as the portal's login with the given identity; returns its result or the error.
  async function as(user, role, fn) {
    await db.exec('begin');
    await db.exec('set local role portal_app');
    await db.query("select set_config('app.user_id', $1, true), set_config('app.active_role', $2, true)", [user ?? '', role ?? '']);
    try {
      const result = await fn(db);
      await db.exec('commit');
      return result;
    } catch (error) {
      await db.exec('rollback');
      return error;
    }
  }
  return { db, client, ids, as };
}

// Fails with the database's own message if the call was refused.
async function succeeds(pending) {
  const result = await pending;
  assert.ok(!(result instanceof Error), String(result));
  return result;
}

const count = async (db, table) => (await db.query(`select count(*)::int as n from ${table}`)).rows[0].n;
const review = (db, id, proposal, user) => db.query(
  "insert into review.reviews (review_id, proposal_id, reviewer_user_id, reviewer_role, submitted_at) values ($1, $2, $3, 'ldc', now())",
  [id, proposal, user]);

test('migrations apply once and experiment IDs are permanent and padded', async () => {
  const { db, client } = await database();
  assert.equal((await pendingMigrations(client)).pending.length, 0);
  assert.equal(await applyMigrations(client, () => {}), 0);
  await db.exec("insert into core.experiments (proposal_id, title, display_order) values ('A_P1', 'One', 1), ('A_P1', 'Two', 2)");
  assert.deepEqual((await db.query('select experiment_id from core.experiments order by 1')).rows.map(r => r.experiment_id), ['EXP-0001', 'EXP-0002']);
  await db.exec("select setval('core.experiment_number', 9999)");
  assert.equal((await db.query('select core.next_experiment_id() as id')).rows[0].id, 'EXP-10000');
  assert.equal((await db.query("select set_code from core.proposals where proposal_id = 'A_P1'")).rows[0].set_code, 'A');
});

test('nothing is readable without a valid signed-in role', async () => {
  const { ids, as } = await database();
  assert.equal(await as(null, null, db => count(db, 'core.proposals')), 0);
  assert.equal(await as(ids.ldc, 'admin', db => count(db, 'core.users')), 0);
  assert.equal(await as(ids.ldc, 'ldc', db => count(db, 'core.proposals')), 2);
  assert.match(String(await as(ids.ldc, 'ldc', db => db.query("update core.proposals set lab_name = 'x'"))), /permission denied/);
});

test('one draft claim per proposal, assistant hand-off, and reviews written once by their author', async () => {
  const { ids, as } = await database();
  const draft = await as(ids.assistant, 'assistant_reviewer', async db => (await db.query(
    "insert into review.drafts (proposal_id, author_user_id, author_role, status) values ('A_P1', $1, 'assistant_reviewer', 'assistant_draft') returning draft_id",
    [ids.assistant])).rows[0].draft_id);
  assert.equal(typeof draft, 'string');
  await succeeds(as(ids.assistant, 'assistant_reviewer', db => db.query(
    "insert into review.drafts (proposal_id, author_user_id, author_role, status, handed_off_from) values ('A_P1', $1, 'ldc', 'draft', $2)",
    [ids.ldc, draft])));
  assert.match(String(await as(ids.other, 'ldc', db => db.query(
    "insert into review.drafts (proposal_id, author_user_id, author_role, status) values ('A_P1', $1, 'ldc', 'draft')", [ids.other]))), /drafts_one_open_claim/);
  assert.match(String(await as(ids.other, 'ldc', db => review(db, '11111111-1111-4111-8111-111111111111', 'A_P1', ids.ldc))), /row-level security/);
  await succeeds(as(ids.ldc, 'ldc', db => review(db, '11111111-1111-4111-8111-111111111111', 'A_P1', ids.ldc)));
  assert.match(String(await as(ids.ldc, 'ldc', db => db.query("update review.reviews set comments = 'changed'"))), /permission denied/);
});

test('rankings, selections and sharing belong to the review author', async () => {
  const { ids, as } = await database();
  const first = '11111111-1111-4111-8111-111111111111', second = '22222222-2222-4222-8222-222222222222';
  await succeeds(as(ids.ldc, 'ldc', async db => {
    await review(db, first, 'A_P1', ids.ldc);
    await review(db, second, 'A_P2', ids.ldc);
    await db.query("insert into review.rankings (review_id, reviewer_user_id, domain_id, set_code, rank) values ($1, $3, 1, 'A', 1), ($2, $3, 1, 'A', 2)", [first, second, ids.ldc]);
    await db.query("insert into review.selections (proposal_id, decision, decided_by) values ('A_P1', 'selected', $1)", [ids.ldc]);
    await db.query('insert into review.review_shares (review_id, shared_domain_id, shared_by) values ($1, 1, $2)', [first, ids.ldc]);
  }));
  // Two ranks can be swapped inside one transaction; a duplicate rank cannot be saved.
  await succeeds(as(ids.ldc, 'ldc', async db => {
    await db.query('update review.rankings set rank = 2 where review_id = $1', [first]);
    await db.query('update review.rankings set rank = 1 where review_id = $1', [second]);
  }));
  assert.match(String(await as(ids.ldc, 'ldc', db => db.query('update review.rankings set rank = 1'))), /rankings_unique_rank/);
  assert.match(String(await as(ids.ldc, 'ldc', db => db.query("update review.rankings set set_code = 'B' where review_id = $1", [first]))), /must match/);
  assert.equal(await as(ids.other, 'ldc', async db => (await db.query("update review.selections set decision = 'not_selected' returning 1")).rows.length), 0);
});

test('the change log records the actor and is readable by Admins only', async () => {
  const { ids, as } = await database();
  await as(ids.ldc, 'ldc', db => db.query(
    "insert into review.drafts (proposal_id, author_user_id, author_role, status) values ('A_P1', $1, 'ldc', 'draft')", [ids.ldc]));
  assert.equal(await as(ids.ldc, 'ldc', db => count(db, 'audit.audit_log')), 0);
  const rows = await as(ids.admin, 'admin', async db => (await db.query(
    "select actor_user_id, actor_role, action from audit.audit_log where table_name = 'drafts'")).rows);
  assert.deepEqual(rows, [{ actor_user_id: ids.ldc, actor_role: 'ldc', action: 'INSERT' }]);
});
