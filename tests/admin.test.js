import test from 'node:test';
import assert from 'node:assert/strict';
import { Portal } from '../src/service.js';
import { TestDatabase, settings } from './fixtures.js';

const ADMIN = { email: 'admin@example.com', activeRole: 'Admin', expiresAt: Date.now() + 3600000 };
const LDC = { email: 'ldc@example.com', activeRole: 'LDC', expiresAt: Date.now() + 3600000 };

function setup(options = {}) {
  const database = new TestDatabase();
  const portal = new Portal({ ...settings, ...options }, database, null, async () => {});
  const call = (action, data, session = ADMIN) => portal.execute(action, data === undefined ? ['cookie'] : ['cookie', data], session);
  const find = async email => (await call('getManagedUsers')).users.find(u => u.email === email);
  return { database, portal, call, find };
}
const rejects = (promise, status, pattern) => assert.rejects(promise, error => error.status === status && (!pattern || pattern.test(error.message)));

test('Admin adds a user who can then sign in and is listed as a reviewer', async () => {
  const { database, call, find } = setup();
  const list = await call('getManagedUsers');
  assert.deepEqual(list.institutes.map(i => i.code), ['IIT', 'Other Institute']);
  assert.ok(list.domains.includes('CSE'));
  assert.deepEqual((await find('ldc@example.com')).primaryRole + '+' + (await find('ldc@example.com')).secondaryRole, 'LDC+PIC');
  const saved = await call('saveUser', { name: 'New Reviewer', email: ' New@Example.com ', institute: 'IIT', domain: 'CSE', primaryRole: 'LDC' });
  assert.equal(saved.success, true);
  const user = await find('new@example.com');
  assert.deepEqual([user.name, user.status, user.primaryRole, user.institute, user.domain], ['New Reviewer', 'Active', 'LDC', 'IIT', 'CSE']);
  assert.deepEqual(await database.registeredUser('new@example.com'), { primaryRole: 'LDC' });
  // The change is in the audit log with the Admin as its author.
  assert.equal((await database.sql(`select count(*)::int as n from audit.audit_log a join core.users u on u.user_id = a.actor_user_id
    where u.email = 'admin@example.com' and a.table_name in ('users', 'user_roles')`))[0].n, 2);
});

test('user details are checked before saving', async () => {
  const { call } = setup();
  await rejects(call('saveUser', { name: 'X', email: 'ldc@example.com', institute: 'IIT', domain: 'CSE', primaryRole: 'LDC' }), 400, /already has this email/);
  await rejects(call('saveUser', { name: 'other', email: 'x@example.com', institute: 'IIT', domain: 'CSE', primaryRole: 'LDC' }), 400, /already called Other/);
  await rejects(call('saveUser', { name: 'X', email: 'x@example.com', institute: 'IIT', primaryRole: 'LDC' }), 400, /domain/);
  await rejects(call('saveUser', { name: 'X', email: 'x@example.com', primaryRole: 'PIC' }), 400, /institute/);
  await rejects(call('saveUser', { name: 'X', email: 'not-an-email', primaryRole: 'Admin' }), 400, /valid email/);
  await rejects(call('saveUser', { name: 'X', email: 'x@example.com', institute: 'IIT', domain: 'CSE', primaryRole: 'LDC', secondaryRole: 'Assistant Reviewer' }), 400, /second role/);
  await rejects(call('saveUser', { name: 'X', email: 'x@example.com', institute: 'Nowhere', domain: 'CSE', primaryRole: 'LDC' }), 400, /Unknown institute/);
});

test('editing roles keeps the history, and an out-of-date form is refused', async () => {
  const { database, call, find } = setup();
  const other = await find('other@example.com');
  const saved = await call('saveUser', { id: other.id, version: other.version, name: 'Other', email: 'other@example.com', institute: 'Other Institute', domain: 'CSE', primaryRole: 'PIC', secondaryRole: 'LDC' });
  const now = await find('other@example.com');
  assert.deepEqual([now.primaryRole, now.secondaryRole, now.version], ['PIC', 'LDC', saved.version]);
  await rejects(call('saveUser', { id: other.id, version: other.version, name: 'Other', email: 'other@example.com', institute: 'Other Institute', domain: 'CSE', primaryRole: 'LDC' }), 409);
  await call('saveUser', { id: other.id, version: now.version, name: 'Other', email: 'other@example.com', institute: 'Other Institute', domain: 'CSE', primaryRole: 'PIC' });
  assert.deepEqual(await database.sql(`select role_code, is_primary, revoked_at is not null as revoked from core.user_roles ur join core.users u using (user_id)
    where u.email = 'other@example.com' order by user_role_id`), [
    { role_code: 'ldc', is_primary: false, revoked: true },
    { role_code: 'pic', is_primary: true, revoked: false },
    { role_code: 'pic', is_primary: false, revoked: false }]);
  // The second PIC row is for Development Tracking; it is not shown as a second role.
  assert.deepEqual([(await find('other@example.com')).secondaryRole, (await find('other@example.com')).otherRoles], ['', []]);
  assert.deepEqual((await database.sql(`select module_code from core.user_roles ur join core.users u using (user_id)
    where u.email = 'other@example.com' and role_code = 'pic' and revoked_at is null order by module_code`)).map(r => r.module_code), ['development', 'review']);
  assert.deepEqual(await database.registeredUser('other@example.com'), { primaryRole: 'PIC' });
});

test('removing a user stops their sign-in, keeps their history, and can be undone', async () => {
  const { database, call, find } = setup();
  const other = await find('other@example.com');
  const removed = await call('setUserStatus', { id: other.id, active: false, version: other.version });
  assert.equal(await database.registeredUser('other@example.com'), null);
  assert.equal((await find('other@example.com')).status, 'Inactive');
  await call('setUserStatus', { id: other.id, active: true, version: removed.version });
  assert.deepEqual(await database.registeredUser('other@example.com'), { primaryRole: 'LDC' });
  const me = await find('admin@example.com');
  await rejects(call('setUserStatus', { id: me.id, active: false, version: me.version }), 400, /remove yourself/);
  await rejects(call('saveUser', { id: me.id, version: me.version, name: 'Admin', email: 'admin@example.com', primaryRole: 'LDC', institute: 'IIT', domain: 'CSE' }), 400, /own Admin role/);
});

test('only an Admin can manage, and the database refuses the same change from anyone else', async () => {
  const { database, call } = setup();
  await rejects(call('getManagedUsers', undefined, LDC), 403);
  await rejects(call('saveUser', { name: 'X', email: 'x@example.com', primaryRole: 'Admin' }, LDC), 403);
  await assert.rejects(database.transaction(LDC, client => client.query(`insert into core.users (full_name, email) values ('X', 'x@example.com')`), { write: true }), /row-level security/);
  await assert.rejects(database.transaction(LDC, client => client.query(`delete from review.assignments`), { write: true }).then(async () => {
    assert.equal((await database.sql('select count(*)::int as n from review.assignments'))[0].n, 3);
    throw new Error('row-level security hid every row');
  }), /row-level security/);
  await rejects(setup({ readOnly: true }).call('saveUser', { name: 'X', email: 'x@example.com', primaryRole: 'Admin' }), 503, /paused/);
});

test('Admin assigns reviewers; wrong people and reviewed proposals are refused', async () => {
  const { call, portal, find } = setup();
  const data = await call('getAssignments');
  assert.deepEqual(data.ldcs.map(p => p.name), ['Other', 'Reviewer']);
  assert.deepEqual(data.assistants.map(p => p.name), ['Assistant']);
  const p2 = data.proposals.find(p => p.id === 'A_P2'), reviewer = data.ldcs.find(p => p.name === 'Reviewer'), other = data.ldcs.find(p => p.name === 'Other');
  assert.equal(p2.ldc, other.id);
  await call('saveAssignments', { changes: [{ proposalId: 'A_P2', version: p2.version, ldc: reviewer.id, secondLdc: other.id, assistant: data.assistants[0].id }] });
  const pending = (await portal.execute('getInitialData', ['cookie'], LDC)).personal.pending.map(p => p.id);
  assert.deepEqual(pending.sort(), ['A_P1', 'A_P2']);
  const after = (await call('getAssignments')).proposals.find(p => p.id === 'A_P2');
  assert.deepEqual([after.ldc, after.secondLdc, after.assistant], [reviewer.id, other.id, data.assistants[0].id]);
  await rejects(call('saveAssignments', { changes: [{ proposalId: 'A_P2', version: p2.version, ldc: other.id }] }), 409);
  await rejects(call('saveAssignments', { changes: [{ proposalId: 'A_P2', version: after.version, ldc: data.assistants[0].id }] }), 400, /not an active ldc/);
  await rejects(call('saveAssignments', { changes: [{ proposalId: 'A_P2', version: after.version, ldc: other.id, secondLdc: other.id }] }), 400, /different person/);
  // Unassigning works, and a removed person cannot be assigned.
  await call('saveAssignments', { changes: [{ proposalId: 'A_P2', version: after.version, ldc: other.id, secondLdc: '', assistant: '' }] });
  const disabled = (await call('getManagedUsers')).users.find(u => u.email === 'disabled@example.com');
  const again = (await call('getAssignments')).proposals.find(p => p.id === 'A_P2');
  await rejects(call('saveAssignments', { changes: [{ proposalId: 'A_P2', version: again.version, ldc: disabled.id }] }), 400, /not an active ldc/);
  // After the final review the assignment is fixed.
  const ratings = { clarity: 5, academicRelevance: 5, pedagogicalNeed: 5, quality: 5, experimentDesign: 5, jobRelevance: 5, userExperience: 5, overallRating: 5 };
  await portal.execute('submitReview', ['cookie', { proposalId: 'A_P1', draftVersion: '', ...ratings }], LDC);
  const p1 = (await call('getAssignments')).proposals.find(p => p.id === 'A_P1');
  assert.equal(p1.reviewed, true);
  await rejects(call('saveAssignments', { changes: [{ proposalId: 'A_P1', version: p1.version, ldc: other.id }] }), 400, /already has a final review/);
  assert.ok(await find('ldc@example.com'));
});

test('Admin edits a proposal\'s experiments: add, rename, reorder and withdraw, never delete', async () => {
  const { call } = setup();
  const list = await call('getExperiments');
  assert.deepEqual(list.proposals.map(p => [p.id, p.total]), [['A_P1', 0], ['A_P2', 0]]);
  let current = await call('getExperiments', { proposalId: 'A_P1' });
  await call('saveExperiments', { proposalId: 'A_P1', version: current.version, experiments: [{ title: 'Ohm\'s law' }, { title: 'Kirchhoff' }, { title: 'Thevenin' }] });
  current = await call('getExperiments', { proposalId: 'A_P1' });
  assert.deepEqual(current.experiments.map(e => [e.title, e.origin, e.withdrawn]), [['Ohm\'s law', 'added', false], ['Kirchhoff', 'added', false], ['Thevenin', 'added', false]]);
  assert.ok(current.experiments.every(e => /^EXP-\d{4,}$/.test(e.id)));
  const [ohm, kirchhoff, thevenin] = current.experiments;
  await call('saveExperiments', { proposalId: 'A_P1', version: current.version, experiments: [{ ...thevenin, title: 'Thevenin theorem' }, ohm, { ...kirchhoff, withdrawn: true }] });
  const next = await call('getExperiments', { proposalId: 'A_P1' });
  assert.deepEqual(next.experiments.map(e => [e.id, e.title, e.withdrawn]), [[thevenin.id, 'Thevenin theorem', false], [ohm.id, 'Ohm\'s law', false], [kirchhoff.id, 'Kirchhoff', true]]);
  await rejects(call('saveExperiments', { proposalId: 'A_P1', version: current.version, experiments: next.experiments }), 409);
  await rejects(call('saveExperiments', { proposalId: 'A_P1', version: next.version, experiments: next.experiments.slice(1) }), 400, /never deleted/);
  await rejects(call('saveExperiments', { proposalId: 'A_P1', version: next.version, experiments: [...next.experiments, { title: ' ' }] }), 400, /title is required/);
});
