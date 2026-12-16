// Migration 0009 removes Development Tracking from a database that had it (as the live one does).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const folder = new URL('../db/migrations/', import.meta.url);

test('0009 drops the development schema and roles, and keeps Proposal Review users working', async () => {
  const db = new PGlite();
  const files = (await readdir(folder)).filter(name => /^\d{4}_.*\.sql$/.test(name)).sort();
  for (const file of files.filter(name => name < '0009')) await db.exec(await readFile(new URL(file, folder), 'utf8'));
  await db.exec(`
    insert into core.users (email, full_name) values ('pic@example.com', 'Pic'), ('dev@example.com', 'Dev'), ('both@example.com', 'Both');
    insert into core.user_roles (user_id, role_code, module_code, is_primary) select user_id, 'pic', 'review', true from core.users where email = 'pic@example.com';
    insert into core.user_roles (user_id, role_code, module_code, is_primary) select user_id, 'pic', 'development', false from core.users where email = 'pic@example.com';
    insert into core.user_roles (user_id, role_code, module_code, is_primary) select user_id, 'lab_developer', 'development', true from core.users where email = 'dev@example.com';
    insert into core.user_roles (user_id, role_code, module_code, is_primary) select user_id, 'lab_developer', 'development', true from core.users where email = 'both@example.com';
    insert into core.user_roles (user_id, role_code, module_code, is_primary) select user_id, 'ldc', 'review', false from core.users where email = 'both@example.com';
    insert into development.pilot_institutes (institute_id) select institute_id from core.institutes limit 1;`);
  assert.equal((await db.query(`select count(*)::int as n from development.statuses`)).rows[0].n, 8);
  await db.exec(await readFile(new URL(files.find(name => name.startsWith('0009')), folder), 'utf8'));
  const q = async sql => (await db.query(sql)).rows;
  assert.deepEqual(await q(`select to_regnamespace('development') is null as gone`), [{ gone: true }]);
  assert.deepEqual((await q('select module_code from core.modules order by 1')).map(r => r.module_code), ['review']);
  assert.deepEqual((await q('select role_code from core.roles order by 1')).map(r => r.role_code), ['admin', 'assistant_reviewer', 'ldc', 'pic']);
  assert.deepEqual(await q(`select u.email, u.status, ur.role_code, ur.module_code, ur.is_primary from core.users u
    left join core.user_roles ur on ur.user_id = u.user_id and ur.revoked_at is null order by u.email, ur.role_code`), [
    { email: 'both@example.com', status: 'active', role_code: 'ldc', module_code: 'review', is_primary: true },
    { email: 'dev@example.com', status: 'inactive', role_code: null, module_code: null, is_primary: null },
    { email: 'pic@example.com', status: 'active', role_code: 'pic', module_code: 'review', is_primary: true }]);
  // Sign-in still finds the Proposal Review roles.
  assert.deepEqual((await q(`select primary_role from app.login_user('both@example.com')`)).map(r => r.primary_role), ['ldc']);
  await db.close();
});
