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
  assert.deepEqual((await portal.execute('getInitialData', ['cookie'], ADMIN)).development, { role: 'admin', enabled: false, pilot: [] });
  assert.equal((await portal.execute('getInitialData', ['cookie'], PIC)).development, null);   // not released yet
  const live = await setup();
  assert.deepEqual((await live.portal.execute('getInitialData', ['cookie'], PIC)).development, { role: 'pic', enabled: true, pilot: [] });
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

test('PICs give Lab Developer access for their institute; Admins for any; access ends only when nothing is assigned', async () => {
  const { call, database } = await setup();
  await rejects(call('addDevDeveloper', { email: 'dev@example.com' }), 400, /name/);
  const added = await call('addDevDeveloper', { email: ' Dev@Example.com ', name: 'New Dev' });
  let list = (await call('getDevDevelopers')).developers;
  assert.deepEqual(list.map(d => [d.name, d.email, d.institute, d.assigned]), [['New Dev', 'dev@example.com', 'IIT', 0]]);
  assert.equal((await database.sql(`select is_primary from core.user_roles where user_id = $1`, [added.id]))[0].is_primary, true);
  // Someone already in the portal keeps their roles and gains this one.
  await call('addDevDeveloper', { email: 'assistant@example.com' });
  assert.deepEqual((await database.sql(`select role_code, is_primary from core.user_roles ur join core.users u using (user_id)
    where u.email = 'assistant@example.com' and revoked_at is null order by role_code`)).map(r => [r.role_code, r.is_primary]),
    [['assistant_reviewer', true], ['lab_developer', false]]);
  await rejects(call('addDevDeveloper', { email: 'other@example.com' }), 400, /another institute/);
  await rejects(call('addDevDeveloper', { email: 'x@example.com', name: 'Assistant' }), 400, /already called Assistant/);
  await rejects(call('addDevDeveloper', { email: 'disabled@example.com' }), 400, /was removed/);
  await rejects(call('addDevDeveloper', { email: 'y@example.com', name: 'Y' }, ADMIN), 400, /institute/);
  await call('addDevDeveloper', { email: 'y@example.com', name: 'Y Dev', institute: 'Other Institute' }, ADMIN);
  assert.deepEqual((await call('getDevDevelopers', undefined, ADMIN)).developers.map(d => d.name), ['Assistant', 'New Dev', 'Y Dev']);
  assert.deepEqual((await call('getDevDevelopers')).developers.map(d => d.name), ['Assistant', 'New Dev']);
  const y = (await call('getDevDevelopers', undefined, ADMIN)).developers.find(d => d.name === 'Y Dev');
  await rejects(call('removeDevDeveloper', { userId: y.id }), 403);
  await call('removeDevDeveloper', { userId: y.id }, ADMIN);
  assert.equal((await call('getDevDevelopers', undefined, ADMIN)).developers.length, 2);
});

test('developers are assigned to planned experiments of their own institute, keeping the history', async () => {
  const { call } = await setup();
  const dev = (await call('addDevDeveloper', { email: 'dev@example.com', name: 'New Dev' })).id;
  const second = (await call('addDevDeveloper', { email: 'dev2@example.com', name: 'Second Dev' })).id;
  const other = (await call('addDevDeveloper', { email: 'od@example.com', name: 'Other Dev', institute: 'Other Institute' }, ADMIN)).id;
  let lab = await call('getDevLab', { proposalId: 'A_P1' });
  assert.deepEqual(lab.developers.map(d => d.name), ['New Dev', 'Second Dev']);
  const ohm = lab.experiments[0].id;
  await rejects(call('assignDevDeveloper', { experimentId: ohm, userId: dev }), 400, /not entered development/);
  await call('setDevApprovalRequired', { required: false }, ADMIN);
  const plan = await call('saveDevPlan', { proposalId: 'A_P1', scope: 'partial', items: [{ experimentId: ohm, fy: '2026-27' }] });
  await call('submitDevPlan', { planId: plan.planId, revision: plan.revision });
  await rejects(call('assignDevDeveloper', { experimentId: ohm, userId: other }), 400, /own institute/);
  await call('assignDevDeveloper', { experimentId: ohm, userId: dev, team: 'Team A' });
  lab = await call('getDevLab', { proposalId: 'A_P1' });
  assert.deepEqual([lab.experiments[0].developer, lab.experiments[0].team], ['New Dev', 'Team A']);
  await rejects(call('removeDevDeveloper', { userId: dev }), 400, /still assigned to 1 experiment/);
  await call('assignDevDeveloper', { experimentId: ohm, userId: second });
  await call('removeDevDeveloper', { userId: dev });
  // An Admin may assign someone from another institute.
  await call('assignDevDeveloper', { experimentId: ohm, userId: other }, ADMIN);
  assert.equal((await call('getDevLab', { proposalId: 'A_P1' })).experiments[0].developer, 'Other Dev');
});

async function inDevelopment(call) {
  await call('setDevApprovalRequired', { required: false }, ADMIN);
  const lab = await call('getDevLab', { proposalId: 'A_P1' });
  const plan = await call('saveDevPlan', { proposalId: 'A_P1', scope: 'whole_lab', items: lab.experiments.map(e => ({ experimentId: e.id, fy: '2026-27' })) });
  await call('submitDevPlan', { planId: plan.planId, revision: plan.revision });
  const dev = (await call('addDevDeveloper', { email: 'dev@example.com', name: 'New Dev' })).id;
  return { ids: lab.experiments.map(e => e.id), dev };
}
const DEV = { email: 'dev@example.com', activeRole: 'Lab Developer', expiresAt: hour };

test('a Lab Developer signs in once the module is released, and sees only their experiments', async () => {
  const { call, database, portal } = await setup({ enabled: false });
  await database.sql(`update core.modules set is_enabled = true where module_code = 'development'`);
  const { ids, dev } = await inDevelopment(call);
  await database.sql(`update core.modules set is_enabled = false where module_code = 'development'`);
  assert.equal(await database.registeredUser('dev@example.com'), null);
  await database.sql(`update core.modules set is_enabled = true where module_code = 'development'`);
  assert.deepEqual(await database.registeredUser('dev@example.com'), { primaryRole: 'Lab Developer' });
  const start = await portal.execute('getInitialData', ['cookie'], DEV);
  assert.deepEqual([start.user.name, start.user.role, start.user.roles, start.user.institute, start.development.role], ['New Dev', 'Lab Developer', ['Lab Developer'], 'IIT', 'lab_developer']);
  await rejects(portal.execute('getAdminData', ['cookie', {}], DEV), 403);
  await rejects(call('getDevLabs', undefined, DEV), 403);
  assert.deepEqual((await call('getDevWork', undefined, DEV)).experiments, []);
  await call('assignDevDeveloper', { experimentId: ids[0], userId: dev });
  const work = await call('getDevWork', undefined, DEV);
  assert.deepEqual(work.experiments.map(e => [e.id, e.statusLabel, e.plannedFy]), [[ids[0], 'Planned', '2026-27']]);
  assert.deepEqual(work.transitions.planned, ['under_development']);
  // A reviewer who also develops can switch to that role.
  await call('addDevDeveloper', { email: 'assistant@example.com' });
  assert.ok((await portal.execute('getInitialData', ['cookie'], { email: 'assistant@example.com', activeRole: 'Assistant Reviewer', expiresAt: hour })).user.roles.includes('Lab Developer'));
  assert.deepEqual(await database.actingRoles('assistant@example.com'), ['Assistant Reviewer', 'Lab Developer']);
});

test('progress: a developer moves work to review, the Admin approves and hosts, the history shows each step', async () => {
  const { call } = await setup();
  const { ids, dev } = await inDevelopment(call);
  await call('assignDevDeveloper', { experimentId: ids[0], userId: dev, team: 'A' });
  let mine = (await call('getDevWork', undefined, DEV)).experiments[0];
  await call('setDevStatus', { experimentId: ids[0], toStatus: 'under_development', remarks: 'Started', revision: mine.revision }, DEV);
  await rejects(call('setDevStatus', { experimentId: ids[0], toStatus: 'under_review', revision: mine.revision }, DEV), 409);
  mine = (await call('getDevWork', undefined, DEV)).experiments[0];
  await call('setDevStatus', { experimentId: ids[0], toStatus: 'under_review', revision: mine.revision }, DEV);
  await rejects(call('setDevStatus', { experimentId: ids[0], toStatus: 'approved' }, DEV), 400, /by a Lab Developer/);
  await rejects(call('setDevStatus', { experimentId: ids[1], toStatus: 'under_development' }, DEV), 403);
  await call('setDevStatus', { experimentId: ids[0], toStatus: 'approved' }, ADMIN);
  await rejects(call('setDevStatus', { experimentId: ids[0], toStatus: 'hosted', hostedUrl: 'ftp://x' }, ADMIN), 400, /http/);
  await call('setDevStatus', { experimentId: ids[0], toStatus: 'hosted', hostedUrl: 'https://vlab.co.in/ohm' }, ADMIN);
  const history = await call('getDevHistory', { experimentId: ids[0] }, DEV);
  assert.deepEqual(history.changes.map(c => [c.from, c.to, c.role]), [
    ['Approved', 'Hosted', 'Admin'], ['Under Review', 'Approved', 'Admin'], ['Under Development', 'Under Review', 'Lab Developer'],
    ['Planned', 'Under Development', 'Lab Developer'], ['', 'Planned', 'PIC']]);
  assert.equal(history.changes[3].remarks, 'Started');
  assert.deepEqual(history.developers.map(d => [d.name, d.team, d.to]), [['New Dev', 'A', '']]);
  assert.deepEqual(history.plans.map(p => [p.fy, p.current]), [['2026-27', true]]);
  await rejects(call('getDevHistory', { experimentId: ids[1] }, DEV), 400, /not available/);
  const lab = await call('getDevLab', { proposalId: 'A_P1' });
  assert.equal(lab.experiments[0].hostedUrl, 'https://vlab.co.in/ohm');
  assert.equal(lab.lab.labStatus, 'partially_hosted');
});

test('a PIC updates several experiments of a lab at once; a reason is needed to defer', async () => {
  const { call } = await setup();
  const { ids } = await inDevelopment(call);
  await rejects(call('bulkDevStatus', { proposalId: 'A_P1', experimentIds: ids, toStatus: 'deferred' }), 400, /reason/);
  const result = await call('bulkDevStatus', { proposalId: 'A_P1', experimentIds: ids.slice(0, 2), toStatus: 'under_development', remarks: 'Kick-off' });
  assert.equal(result.count, 2);
  const lab = await call('getDevLab', { proposalId: 'A_P1' });
  assert.deepEqual(lab.experiments.map(e => e.status), ['under_development', 'under_development', 'planned']);
  assert.equal((await call('getDevHistory', { experimentId: ids[0] })).changes[0].bulk, true);
  await rejects(call('bulkDevStatus', { proposalId: 'A_P1', experimentIds: ids, toStatus: 'under_review' }), 400, /Planned to Under Review/);
  await rejects(call('bulkDevStatus', { proposalId: 'A_P1', experimentIds: ids, toStatus: 'under_development' }, DEV), 403);
});

test('the dashboard lists the experiments in development and the eligible labs, scoped to the PIC\'s institute', async () => {
  const { call } = await setup();
  const { ids } = await inDevelopment(call);
  await call('setDevStatus', { experimentId: ids[2], toStatus: 'deferred', remarks: 'No developer' });
  await call('grantDevOverride', { proposalId: 'A_P2', reason: 'Requested' }, ADMIN);
  const mine = await call('getDevDashboard');
  assert.deepEqual(mine.experiments.map(e => [e.id, e.status, e.fy, e.institute, e.reason]),
    [[ids[0], 'planned', '2026-27', 'IIT', ''], [ids[1], 'planned', '2026-27', 'IIT', ''], [ids[2], 'deferred', '2026-27', 'IIT', 'No developer']]);
  assert.deepEqual(mine.labs.map(l => [l.id, l.labStatus]), [['A_P1', 'planned']]);
  assert.equal(mine.statuses.length, 8);
  const all = await call('getDevDashboard', undefined, ADMIN);
  assert.deepEqual(all.labs.map(l => [l.id, l.labStatus, l.inDevelopment]), [['A_P1', 'planned', 3], ['A_P2', 'not_planned', 0]]);
  await rejects(call('getDevDashboard', undefined, DEV), 403);
});

test('an Admin releases the module to pilot institutes first, then to all, and can switch it off again', async () => {
  const { call, portal, database } = await setup({ enabled: false });
  await rejects(call('getDevRelease'), 403);
  let release = await call('getDevRelease', undefined, ADMIN);
  assert.deepEqual([release.enabled, release.pilot, release.institutes.map(i => [i.code, i.pics, i.labs])], [false, [], [['IIT', 1, 1], ['Other Institute', 0, 0]]]);
  assert.deepEqual(release.checks, { statuses: 8, openYears: 2, eligibleLabs: 1, picsMissing: 0 });
  const other = release.institutes.find(i => i.code === 'Other Institute').id, iit = release.institutes.find(i => i.code === 'IIT').id;
  // Piloting with Other Institute only: the IIT PIC does not see it yet.
  await call('saveDevRelease', { enabled: true, pilot: [other] }, ADMIN);
  assert.equal((await portal.execute('getInitialData', ['cookie'], PIC)).development, null);
  await rejects(call('getDevLabs'), 403);
  await call('saveDevRelease', { enabled: true, pilot: [other, iit] }, ADMIN);
  assert.deepEqual((await portal.execute('getInitialData', ['cookie'], PIC)).development, { role: 'pic', enabled: true, pilot: ['IIT', 'Other Institute'] });
  // A developer outside the pilot cannot sign in as Lab Developer.
  const dev = await call('addDevDeveloper', { email: 'dev@example.com', name: 'New Dev' });
  assert.deepEqual(await database.registeredUser('dev@example.com'), { primaryRole: 'Lab Developer' });
  await call('saveDevRelease', { enabled: true, pilot: [other] }, ADMIN);
  assert.equal(await database.registeredUser('dev@example.com'), null);
  await call('saveDevRelease', { enabled: true, pilot: [] }, ADMIN);
  assert.deepEqual(await database.registeredUser('dev@example.com'), { primaryRole: 'Lab Developer' });
  assert.ok(dev.id);
  // Switching off hides it from everyone but Admins; nothing is lost.
  await call('saveDevRelease', { enabled: false, pilot: [] }, ADMIN);
  assert.equal((await portal.execute('getInitialData', ['cookie'], PIC)).development, null);
  assert.equal((await call('getDevDevelopers', undefined, ADMIN)).developers.length, 1);
  await rejects(call('saveDevRelease', { enabled: true, pilot: [999] }, ADMIN), 400, /Unknown institute/);
});
