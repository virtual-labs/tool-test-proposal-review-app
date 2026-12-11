// Lab Planning actions (src/development.js), called the way the app calls them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Portal } from '../src/service.js';
import { TestDatabase, settings } from './fixtures.js';

const hour = Date.now() + 3600000;
const ADMIN = { email: 'admin@example.com', activeRole: 'Admin', expiresAt: hour };
const PIC = { email: 'ldc@example.com', activeRole: 'PIC', expiresAt: hour };
const LDC = { email: 'ldc@example.com', activeRole: 'LDC', expiresAt: hour };
const OTHER = { email: 'other@example.com', activeRole: 'LDC', expiresAt: hour };

async function setup({ enabled = true, options = {} } = {}) {
  const database = new TestDatabase();
  await database.sql(`
    update core.modules set is_enabled = ${enabled} where module_code = 'development';
    insert into core.user_roles (user_id, role_code, module_code)
      select user_id, 'pic', 'development' from core.users where email = 'ldc@example.com';
    insert into core.experiments (proposal_id, title, display_order) values
      ('A_P1', 'Ohm law', 1), ('A_P1', 'Kirchhoff laws', 2), ('A_P1', 'Thevenin theorem', 3), ('A_P2', 'Diodes', 1);
    insert into review.selections (proposal_id, decision) values ('A_P1', 'selected');`);
  const portal = new Portal({ ...settings, ...options }, database, null, async () => {});
  const call = (action, data, session = PIC) => portal.execute(action, data === undefined ? ['cookie'] : ['cookie', data], session);
  return { database, portal, call };
}
const rejects = (promise, status, pattern) => assert.rejects(promise, e => e.status === status && (!pattern || pattern.test(e.message)));

test('the app is told who may use Development Tracking', async () => {
  const { portal } = await setup({ enabled: false });
  assert.deepEqual((await portal.execute('getInitialData', ['cookie'], ADMIN)).development, { role: 'admin', enabled: false });
  assert.equal((await portal.execute('getInitialData', ['cookie'], PIC)).development, null);   // not released yet
  const live = await setup();
  assert.deepEqual((await live.portal.execute('getInitialData', ['cookie'], PIC)).development, { role: 'pic', enabled: true });
  assert.equal((await live.portal.execute('getInitialData', ['cookie'], LDC)).development, null);
  assert.equal((await live.portal.execute('getInitialData', ['cookie'], OTHER)).development, null);
});

test('a PIC lists their institute\'s labs; an Admin lists all', async () => {
  const { call } = await setup();
  const mine = (await call('getDevLabs')).labs;
  assert.deepEqual(mine.map(l => [l.id, l.selection, l.eligible, l.labStatus, l.experiments]), [['A_P1', 'Selected', true, 'not_planned', 3]]);
  assert.deepEqual((await call('getDevLabs', undefined, ADMIN)).labs.map(l => [l.id, l.eligible]), [['A_P1', true], ['A_P2', false]]);
  await rejects(call('getDevLabs', undefined, LDC), 403);
  await rejects(call('getDevLab', { proposalId: 'A_P2' }), 400, /not available/);
});

test('a PIC saves a draft, changes it, and submits it; the Admin approval puts it into effect', async () => {
  const { call, database } = await setup();
  let lab = await call('getDevLab', { proposalId: 'A_P1' });
  assert.deepEqual(lab.years, ['2026-27', '2027-28']);
  assert.equal(lab.approvalRequired, true);
  const [ohm, kir, thev] = lab.experiments.map(e => e.id);
  const saved = await call('saveDevPlan', { proposalId: 'A_P1', scope: 'partial', items: [{ experimentId: ohm, fy: '2026-27', startDate: '2026-12-15' }] });
  lab = await call('getDevLab', { proposalId: 'A_P1' });
  assert.deepEqual([lab.plan.status, lab.plan.items], ['draft', [{ experimentId: ohm, fy: '2026-27', startDate: '2026-12-15', reason: '' }]]);
  // A stale form is refused; the current one replaces the draft's lines.
  const again = await call('saveDevPlan', { proposalId: 'A_P1', scope: 'whole_lab', revision: saved.revision,
    items: [ohm, kir, thev].map(experimentId => ({ experimentId, fy: '2027-28' })) });
  await rejects(call('saveDevPlan', { proposalId: 'A_P1', scope: 'partial', revision: saved.revision, items: [{ experimentId: ohm, fy: '2026-27' }] }), 409);
  await rejects(call('saveDevPlan', { proposalId: 'A_P1', scope: 'partial', items: [{ experimentId: ohm, fy: '2026-27', startDate: '15/12/2026' }] }), 400, /dates/);
  assert.equal((await call('submitDevPlan', { planId: again.planId, revision: again.revision })).status, 'submitted');
  assert.equal((await call('getDevLabs')).labs[0].plan.status, 'submitted');
  await rejects(call('saveDevPlan', { proposalId: 'A_P1', scope: 'partial', items: [{ experimentId: ohm, fy: '2026-27' }] }), 400, /waiting for approval/);
  // Approval is step 3's screen; the database function is already there.
  await database.transaction(ADMIN, client => client.query('select development.review_plan($1, true)', [again.planId]), { write: true });
  lab = await call('getDevLab', { proposalId: 'A_P1' });
  assert.equal(lab.plan, null);
  assert.equal(lab.lab.labStatus, 'planned');
  assert.deepEqual(lab.experiments.map(e => [e.statusLabel, e.plannedFy]), [['Planned', '2027-28'], ['Planned', '2027-28'], ['Planned', '2027-28']]);
  assert.equal(lab.history.length, 1);
});

test('with approval switched off, and for a lab not selected; a draft can be discarded', async () => {
  const { call, database } = await setup();
  await database.sql(`update development.settings set boolean_value = false`);
  const lab = await call('getDevLab', { proposalId: 'A_P1' });
  const ohm = lab.experiments[0].id;
  const draft = await call('saveDevPlan', { proposalId: 'A_P1', scope: 'partial', items: [{ experimentId: ohm, fy: '2026-27' }] });
  await call('discardDevPlan', { planId: draft.planId });
  assert.equal((await call('getDevLab', { proposalId: 'A_P1' })).plan, null);
  const plan = await call('saveDevPlan', { proposalId: 'A_P1', scope: 'partial', items: [{ experimentId: ohm, fy: '2026-27' }] });
  assert.equal((await call('submitDevPlan', { planId: plan.planId, revision: plan.revision })).status, 'approved');
  // An Admin can plan any institute's lab, but not one that was not selected.
  const diodes = (await call('getDevLab', { proposalId: 'A_P2' }, ADMIN)).experiments[0].id;
  await rejects(call('saveDevPlan', { proposalId: 'A_P2', scope: 'partial', items: [{ experimentId: diodes, fy: '2026-27' }] }, ADMIN), 400, /was not selected/);
  await rejects(call('saveDevPlan', { proposalId: 'A_P2', scope: 'partial', items: [{ experimentId: diodes, fy: '2026-27' }] }), 403);
});

test('saving is refused while the portal is paused for maintenance', async () => {
  const { call } = await setup({ options: { readOnly: true } });
  await rejects(call('saveDevPlan', { proposalId: 'A_P1', scope: 'partial', items: [] }), 503, /paused/);
});

test('an Admin approves or returns a plan, and switches approval off only when nothing waits', async () => {
  const { call } = await setup();
  const lab = await call('getDevLab', { proposalId: 'A_P1' });
  const [ohm, kir] = lab.experiments.map(e => e.id);
  let plan = await call('saveDevPlan', { proposalId: 'A_P1', scope: 'partial', items: [{ experimentId: ohm, fy: '2026-27' }, { experimentId: kir, fy: '2027-28' }] });
  await call('submitDevPlan', { planId: plan.planId, revision: plan.revision });
  await rejects(call('getDevApprovals'), 403);
  let approvals = await call('getDevApprovals', undefined, ADMIN);
  assert.deepEqual(approvals.plans.map(p => [p.proposalId, p.submittedBy, p.items.map(i => i.fy), p.experiments]), [['A_P1', 'Reviewer', ['2026-27', '2027-28'], 3]]);
  await rejects(call('setDevApprovalRequired', { required: false }, ADMIN), 400, /1 plan is waiting/);
  await rejects(call('reviewDevPlan', { planId: plan.planId, approve: false }, ADMIN), 400, /Say why/);
  await call('reviewDevPlan', { planId: plan.planId, approve: false, remarks: 'Start Kirchhoff this year', revision: approvals.plans[0].revision }, ADMIN);
  assert.deepEqual([(await call('getDevLab', { proposalId: 'A_P1' })).plan.status, (await call('getDevLab', { proposalId: 'A_P1' })).plan.remarks], ['returned', 'Start Kirchhoff this year']);
  plan = await call('saveDevPlan', { proposalId: 'A_P1', scope: 'partial', revision: (await call('getDevLab', { proposalId: 'A_P1' })).plan.revision,
    items: [{ experimentId: ohm, fy: '2026-27' }, { experimentId: kir, fy: '2026-27' }] });
  await call('submitDevPlan', { planId: plan.planId, revision: plan.revision });
  approvals = await call('getDevApprovals', undefined, ADMIN);
  await rejects(call('reviewDevPlan', { planId: plan.planId, approve: true, revision: approvals.plans[0].revision - 1 }, ADMIN), 409);
  assert.equal((await call('reviewDevPlan', { planId: plan.planId, approve: true, revision: approvals.plans[0].revision }, ADMIN)).status, 'approved');
  assert.equal((await call('getDevLabs')).labs[0].labStatus, 'planned');
  await call('setDevApprovalRequired', { required: false }, ADMIN);
  assert.equal((await call('getDevApprovals', undefined, ADMIN)).approvalRequired, false);
  await rejects(call('setDevApprovalRequired', { required: true }), 403);
});

test('an Admin lets a lab that was not selected into development, with a reason, and can withdraw it until it is planned', async () => {
  const { call } = await setup();
  let data = await call('getDevApprovals', undefined, ADMIN);
  assert.deepEqual(data.candidates.map(c => [c.proposalId, c.decision]), [['A_P2', 'Pending']]);
  await rejects(call('grantDevOverride', { proposalId: 'A_P2', reason: ' ' }, ADMIN), 400, /reason/);
  await rejects(call('grantDevOverride', { proposalId: 'A_P1', reason: 'x' }, ADMIN), 400, /already enter/);
  await rejects(call('grantDevOverride', { proposalId: 'A_P2', reason: 'x' }), 403);
  await call('grantDevOverride', { proposalId: 'A_P2', reason: 'Requested by the ministry' }, ADMIN);
  data = await call('getDevApprovals', undefined, ADMIN);
  assert.deepEqual([data.candidates.length, data.overrides.map(o => [o.proposalId, o.reason, o.grantedBy, o.hasPlans])], [0, [['A_P2', 'Requested by the ministry', 'Admin', false]]]);
  assert.deepEqual((await call('getDevLabs', undefined, ADMIN)).labs.find(l => l.id === 'A_P2').selection, 'Allowed by Admin');
  await call('revokeDevOverride', { overrideId: data.overrides[0].id }, ADMIN);
  await rejects(call('revokeDevOverride', { overrideId: data.overrides[0].id }, ADMIN), 400, /already withdrawn/);
  // Once the lab has a plan, the permission stays.
  await call('grantDevOverride', { proposalId: 'A_P2', reason: 'Again' }, ADMIN);
  const diodes = (await call('getDevLab', { proposalId: 'A_P2' }, ADMIN)).experiments[0].id;
  await call('saveDevPlan', { proposalId: 'A_P2', scope: 'partial', items: [{ experimentId: diodes, fy: '2026-27' }] }, ADMIN);
  const again = (await call('getDevApprovals', undefined, ADMIN)).overrides[0];
  assert.equal(again.hasPlans, true);
  await rejects(call('revokeDevOverride', { overrideId: again.id }, ADMIN), 400, /already has a plan/);
});
