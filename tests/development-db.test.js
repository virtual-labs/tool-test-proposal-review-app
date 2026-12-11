// Development Tracking database rules (0008_development.sql), run as the portal's own
// login so every access rule applies.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TestDatabase } from './fixtures.js';

const ADMIN = { email: 'admin@example.com', activeRole: 'Admin' };
const PIC = { email: 'ldc@example.com', activeRole: 'PIC' };             // IIT
const OTHER_PIC = { email: 'other@example.com', activeRole: 'PIC' };     // Other Institute
const DEV = { email: 'assistant@example.com', activeRole: 'Lab Developer' };

async function setup() {
  const db = new TestDatabase();
  await db.sql(`
    insert into core.user_roles (user_id, role_code, module_code)
      select user_id, 'pic', 'development' from core.users where email in ('ldc@example.com', 'other@example.com');
    insert into core.user_roles (user_id, role_code, module_code)
      select user_id, 'lab_developer', 'development' from core.users where email = 'assistant@example.com';
    insert into core.experiments (proposal_id, title, display_order) values
      ('A_P1', 'Ohm law', 1), ('A_P1', 'Kirchhoff laws', 2), ('A_P1', 'Thevenin theorem', 3), ('A_P2', 'Diodes', 1);
    insert into review.selections (proposal_id, decision) values ('A_P1', 'selected');`);
  const exp = Object.fromEntries((await db.sql(`select title, experiment_id from core.experiments`)).map(r => [r.title, r.experiment_id]));
  const as = async (who, sql, params = []) => (await db.transaction(who, client => client.query(sql, params), { write: true })).rows;
  const one = async (who, sql, params) => Object.values((await as(who, sql, params))[0])[0];
  const userId = async email => (await db.sql('select user_id from core.users where email = $1', [email]))[0].user_id;
  const status = async id => (await db.sql('select current_status from development.experiment_progress where experiment_id = $1', [id]))[0]?.current_status;
  const items = (...list) => JSON.stringify(list.map(([experimentId, fy, reason]) => ({ experimentId, fy, reason })));
  return { db, exp, as, one, userId, status, items };
}
const refused = (promise, pattern, code) => assert.rejects(promise, e => (!code || e.code === code) && (!pattern || pattern.test(e.message)));

test('statuses, transitions and financial years are seeded as data', async () => {
  const { db } = await setup();
  assert.equal((await db.sql('select count(*)::int as n from development.statuses'))[0].n, 8);
  assert.deepEqual((await db.sql(`select role_code from development.status_transitions where to_status = 'hosted'`)).map(r => r.role_code), ['admin']);
  assert.deepEqual((await db.sql('select fy_code from development.financial_years where is_open_for_planning order by fy_code')).map(r => r.fy_code), ['2026-27', '2027-28']);
  await assert.rejects(db.sql(`insert into development.financial_years (fy_code, start_date, end_date) values ('2028-30', '2028-04-01', '2029-03-31')`));
});

test('a PIC plans only selected labs of their own institute; an Admin override lets another lab in', async () => {
  const { exp, as, one, items } = await setup();
  await refused(one(PIC, `select development.save_plan('A_P2', 'partial', $1)`, [items([exp.Diodes, '2026-27'])]), /Only an Admin or the institute's PIC/, '42501');
  await refused(one(OTHER_PIC, `select development.save_plan('A_P2', 'partial', $1)`, [items([exp.Diodes, '2026-27'])]), /was not selected/);
  await refused(as(OTHER_PIC, `insert into development.eligibility_overrides (proposal_id, reason) values ('A_P2', 'x')`), /row-level security/);
  await as(ADMIN, `insert into development.eligibility_overrides (proposal_id, reason) values ('A_P2', 'Strong demand from colleges')`);
  assert.ok(await one(OTHER_PIC, `select development.save_plan('A_P2', 'partial', $1)`, [items([exp.Diodes, '2026-27'])]));
  // Closed years and other labs' experiments are refused.
  await refused(one(PIC, `select development.save_plan('A_P1', 'partial', $1)`, [items([exp['Ohm law'], '2025-26'])]), /not open for planning/);
  await refused(one(PIC, `select development.save_plan('A_P1', 'partial', $1)`, [items([exp.Diodes, '2026-27'])]), /not an active experiment of A_P1/);
});

test('plan approval: submit, return with remarks, resubmit, approve; approved experiments enter Planned', async () => {
  const { exp, as, one, status, items } = await setup();
  await refused(one(PIC, `select development.save_plan('A_P1', 'whole_lab', $1)`, [items([exp['Ohm law'], '2026-27'])]), /every active experiment.*2 missing/);
  const plan = await one(PIC, `select development.save_plan('A_P1', 'whole_lab', $1)`,
    [items([exp['Ohm law'], '2026-27'], [exp['Kirchhoff laws'], '2026-27'], [exp['Thevenin theorem'], '2027-28'])]);
  assert.equal(await one(PIC, 'select development.submit_plan($1)', [plan]), 'submitted');
  assert.equal(await status(exp['Ohm law']), undefined);
  await refused(one(PIC, `select development.save_plan('A_P1', 'partial', $1)`, [items([exp['Ohm law'], '2026-27'])]), /waiting for approval/);
  await refused(one(PIC, 'select development.review_plan($1, true)', [plan]), /Only an Admin/, '42501');
  await refused(one(ADMIN, 'select development.review_plan($1, false)', [plan]), /Say why/);
  assert.equal(await one(ADMIN, `select development.review_plan($1, false, 'Move Thevenin to this year')`, [plan]), 'returned');
  await one(PIC, `select development.save_plan('A_P1', 'whole_lab', $1)`,
    [items([exp['Ohm law'], '2026-27'], [exp['Kirchhoff laws'], '2026-27'], [exp['Thevenin theorem'], '2026-27'])]);
  await one(PIC, 'select development.submit_plan($1)', [plan]);
  assert.equal(await one(ADMIN, `select development.review_plan($1, true)`, [plan]), 'approved');
  assert.equal(await status(exp['Ohm law']), 'planned');
  const lab = (await as(PIC, `select lab_status, in_development, planned from development.lab_progress where proposal_id = 'A_P1'`))[0];
  assert.deepEqual(lab, { lab_status: 'planned', in_development: 3, planned: 3 });
  assert.equal((await as(PIC, `select count(*)::int as n from development.status_history`))[0].n, 3);
});

test('with approval switched off a submitted plan takes effect at once', async () => {
  const { exp, as, one, status, items } = await setup();
  await refused(as(PIC, `update development.settings set boolean_value = false`).then(rows => { if (!rows.length) throw new Error('row-level security'); }), /row-level security/);
  await as(ADMIN, `update development.settings set boolean_value = false where setting_key = 'plan_approval_required'`);
  const plan = await one(PIC, `select development.save_plan('A_P1', 'partial', $1)`, [items([exp['Ohm law'], '2026-27'])]);
  assert.equal(await one(PIC, 'select development.submit_plan($1)', [plan]), 'approved');
  assert.equal(await status(exp['Ohm law']), 'planned');
});

async function planned(ctx) {
  const { exp, one, items } = ctx;
  const plan = await one(PIC, `select development.save_plan('A_P1', 'whole_lab', $1)`,
    [items([exp['Ohm law'], '2026-27'], [exp['Kirchhoff laws'], '2026-27'], [exp['Thevenin theorem'], '2026-27'])]);
  await one(PIC, 'select development.submit_plan($1)', [plan]);
  await one(ADMIN, 'select development.review_plan($1, true)', [plan]);
}

test('a developer moves their experiment to review; only an Admin approves and hosts', async () => {
  const ctx = await setup(), { exp, as, one, userId, status } = ctx;
  await planned(ctx);
  const ohm = exp['Ohm law'], dev = await userId('assistant@example.com');
  await refused(one(OTHER_PIC, 'select development.assign_developer($1, $2)', [ohm, dev]), /Only an Admin or the institute's PIC/);
  await refused(one(PIC, 'select development.assign_developer($1, $2)', [ohm, await userId('other@example.com')]), /not an active Lab Developer/);
  await one(PIC, `select development.assign_developer($1, $2, 'Team A')`, [ohm, dev]);
  // The developer sees only their own experiment.
  assert.deepEqual((await as(DEV, 'select experiment_id, developer_name from development.experiment_overview')).map(r => [r.experiment_id, r.developer_name]), [[ohm, 'Assistant']]);
  await refused(one(DEV, `select development.set_status($1, 'under_development')`, [exp['Kirchhoff laws']]), /cannot change the status/, '42501');
  assert.equal(await one(DEV, `select development.set_status($1, 'under_development', 'Started', 1)`, [ohm]), 2);
  await refused(one(DEV, `select development.set_status($1, 'under_review', null, 1)`, [ohm]), /changed by someone else/, '40001');
  await one(DEV, `select development.set_status($1, 'under_review')`, [ohm]);
  await refused(one(DEV, `select development.set_status($1, 'approved')`, [ohm]), /cannot be moved from Under Review to Approved by a Lab Developer/);
  await refused(one(PIC, `select development.set_status($1, 'approved')`, [ohm]), /by a PIC/);
  await one(ADMIN, `select development.set_status($1, 'approved')`, [ohm]);
  await refused(one(ADMIN, `select development.set_status($1, 'hosted')`, [ohm]), /hosted link/);
  await one(ADMIN, `select development.set_status($1, 'hosted', null, null, 'https://vlab.co.in/ohm')`, [ohm]);
  assert.equal(await status(ohm), 'hosted');
  const row = (await as(PIC, 'select actual_start_date, submitted_for_review_date, approved_date, hosted_date, hosted_url from development.experiment_overview where experiment_id = $1', [ohm]))[0];
  assert.ok(row.actual_start_date && row.submitted_for_review_date && row.approved_date && row.hosted_date);
  assert.equal((await as(PIC, `select lab_status from development.lab_progress where proposal_id = 'A_P1'`))[0].lab_status, 'partially_hosted');
  // Reassigning keeps the earlier developer in the history.
  await one(ADMIN, 'select development.assign_developer($1, null)', [ohm]);
  assert.equal((await as(ADMIN, 'select count(*)::int as n from development.developer_assignments where experiment_id = $1 and assigned_to is not null', [ohm]))[0].n, 1);
  assert.equal((await as(DEV, 'select count(*)::int as n from development.experiment_overview'))[0].n, 0);
});

test('deferring needs a reason; deferred work is replanned for a later year and the old year is kept', async () => {
  const ctx = await setup(), { exp, as, one, status, items } = ctx;
  await planned(ctx);
  const th = exp['Thevenin theorem'];
  await refused(one(PIC, `select development.set_status($1, 'deferred')`, [th]), /Give a reason/);
  await one(PIC, `select development.set_status($1, 'deferred', 'Developer left')`, [th]);
  await refused(one(PIC, `select development.save_plan('A_P1', 'partial', $1)`, [items([th, '2027-28'])]), /reason for planning/);
  const replan = await one(PIC, `select development.save_plan('A_P1', 'partial', $1)`, [items([th, '2027-28', 'New team next year'])]);
  await one(PIC, 'select development.submit_plan($1)', [replan]);
  await one(ADMIN, 'select development.review_plan($1, true)', [replan]);
  assert.equal(await status(th), 'planned');
  assert.deepEqual((await as(PIC, 'select planned_fy from development.current_plan_items where experiment_id = $1', [th])).map(r => r.planned_fy), ['2027-28']);
  assert.deepEqual((await as(PIC, 'select planned_fy, superseded_by is not null as old from development.plan_items where experiment_id = $1 order by plan_item_id', [th])).map(r => [r.planned_fy, r.old]),
    [['2026-27', true], ['2027-28', false]]);
  // Work under way cannot be replanned.
  await one(PIC, `select development.set_status($1, 'under_development')`, [exp['Ohm law']]);
  await refused(one(PIC, `select development.save_plan('A_P1', 'partial', $1)`, [items([exp['Ohm law'], '2027-28', 'x'])]), /already in development/);
  // A shelved experiment can be reopened by the PIC.
  await one(PIC, `select development.set_status($1, 'shelved', 'Out of scope')`, [exp['Kirchhoff laws']]);
  await one(PIC, `select development.set_status($1, 'planned', 'Back in scope')`, [exp['Kirchhoff laws']]);
});

test('a lab-level update moves every chosen experiment, or none when one move is not allowed', async () => {
  const ctx = await setup(), { exp, as, one, status } = ctx;
  await planned(ctx);
  const ids = [exp['Ohm law'], exp['Kirchhoff laws']];
  await one(PIC, `select development.set_status($1, 'deferred', 'Paused')`, [exp['Thevenin theorem']]);
  await refused(one(PIC, `select development.bulk_set_status('A_P1', $1, 'under_development')`, [[...ids, exp['Thevenin theorem']]]), /Deferred to Under Development/);
  assert.equal(await status(exp['Ohm law']), 'planned');
  await refused(one(OTHER_PIC, `select development.bulk_set_status('A_P1', $1, 'under_development')`, [ids]), /whole lab/);
  await refused(one(PIC, `select development.bulk_set_status('A_P1', $1, 'under_development')`, [[exp.Diodes]]), /belong to A_P1/);
  const bulk = await one(PIC, `select development.bulk_set_status('A_P1', $1, 'under_development', 'Kick-off')`, [ids]);
  assert.deepEqual((await as(PIC, 'select count(*)::int as n from development.status_history where bulk_action_id = $1', [bulk]))[0].n, 2);
  assert.equal((await as(PIC, `select lab_status from development.lab_progress where proposal_id = 'A_P1'`))[0].lab_status, 'under_development');
  await one(PIC, `select development.bulk_set_status('A_P1', $1, 'deferred', 'Funding')`, [ids]);
  assert.equal((await as(PIC, `select lab_status from development.lab_progress where proposal_id = 'A_P1'`))[0].lab_status, 'deferred');
});

test('the portal cannot write progress or history directly, nor see another institute', async () => {
  const ctx = await setup(), { exp, as } = ctx;
  await planned(ctx);
  await refused(as(ADMIN, `update development.experiment_progress set current_status = 'hosted'`), /permission denied/);
  await refused(as(ADMIN, `insert into development.status_history (experiment_id, to_status) values ($1, 'hosted')`, [exp['Ohm law']]), /permission denied/);
  await refused(as(ADMIN, `delete from development.status_history`), /permission denied/);
  await refused(as(ADMIN, 'select development.apply_plan(1)'), /permission denied/);
  assert.equal((await as(OTHER_PIC, 'select count(*)::int as n from development.experiment_progress'))[0].n, 0);
  assert.equal((await as(OTHER_PIC, `select count(*)::int as n from development.lab_progress where proposal_id = 'A_P1'`))[0].n, 0);
  assert.equal((await as(ADMIN, 'select count(*)::int as n from development.experiment_progress'))[0].n, 3);
  // Proposal Review roles see nothing here.
  assert.equal((await as({ email: 'ldc@example.com', activeRole: 'LDC' }, 'select count(*)::int as n from development.experiment_progress'))[0].n, 0);
  // Every change is in the audit log.
  assert.ok((await ctx.db.sql(`select count(*)::int as n from audit.audit_log where table_schema = 'development'`))[0].n >= 9);
});
