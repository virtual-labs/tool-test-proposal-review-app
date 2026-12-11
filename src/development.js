// Development Tracking: lab planning (Stage 2, step 2).
// Works on the development tables directly. The database functions in
// 0008_development.sql check the role, the institute and the workflow rules; this file
// shapes the data for the screens and turns database refusals into clear messages.
import { PortalError } from './errors.js';

export const DEVELOPMENT_READS = new Set(['getDevLabs', 'getDevLab', 'getDevApprovals', 'getDevDevelopers']);
export const DEVELOPMENT_WRITES = new Set(['saveDevPlan', 'submitDevPlan', 'discardDevPlan',
  'reviewDevPlan', 'setDevApprovalRequired', 'grantDevOverride', 'revokeDevOverride',
  'addDevDeveloper', 'removeDevDeveloper', 'assignDevDeveloper']);
// Plan approval, eligibility overrides and the approval switch are for Admins only.
const ADMIN_ONLY = new Set(['getDevApprovals', 'reviewDevPlan', 'setDevApprovalRequired', 'grantDevOverride', 'revokeDevOverride']);

const PLANNERS = ['admin', 'pic'];
const invalid = message => new PortalError(message, 400);
const iso = value => value ? new Date(value).toISOString() : '';
const day = value => value ? (value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10)) : '';

async function one(client, sql, params) { return (await client.query(sql, params)).rows[0]; }

// Who the request is in Development Tracking, and whether the module is open to them.
// An Admin can use it before release; everyone else once the module is switched on.
async function access(client) {
  const row = await one(client, `select development.acting_role() as role,
    (select is_enabled from core.modules where module_code = 'development') as enabled`);
  return { role: row.role || null, enabled: !!row.enabled, open: row.role === 'admin' || (!!row.role && row.enabled) };
}

export async function developmentAccess(data, session) {
  try {
    const result = await data.transaction(session, client => access(client));
    return result.open ? { role: result.role, enabled: result.enabled } : null;
  } catch {
    return null;
  }
}

// Active Lab Developers, newest first, with how many experiments each develops now.
async function developers(client, where = '', params = []) {
  const { rows } = await client.query(`
    select u.user_id, u.full_name, u.email, i.code as institute,
           (select count(*)::int from development.developer_assignments a where a.developer_user_id = u.user_id and a.assigned_to is null) as assigned
      from core.users u
      join core.user_roles ur on ur.user_id = u.user_id and ur.role_code = 'lab_developer' and ur.module_code = 'development' and ur.revoked_at is null
      left join core.institutes i on i.institute_id = u.institute_id
     where u.status = 'active' ${where}
     order by u.full_name`, params);
  return rows.map(r => ({ id: r.user_id, name: r.full_name, email: r.email, institute: r.institute || '', assigned: r.assigned }));
}

async function getDevLabs(client) {
  const { rows } = await client.query(`
    select lp.proposal_id, pr.lab_name, pr.set_code, i.code as institute, d.name as domain,
           s.decision, (o.override_id is not null) as override, lp.eligible, lp.lab_status,
           lp.experiments, lp.in_development, lp.planned, lp.in_progress, lp.hosted, lp.deferred, lp.shelved,
           op.plan_id, op.status as plan_status, op.revision as plan_revision, op.review_remarks
      from development.lab_progress lp
      join core.proposals pr on pr.proposal_id = lp.proposal_id
      join core.institutes i on i.institute_id = pr.institute_id
      join core.domains d on d.domain_id = pr.domain_id
      left join review.selections s on s.proposal_id = lp.proposal_id
      left join development.eligibility_overrides o on o.proposal_id = lp.proposal_id and o.revoked_at is null
      left join development.plans op on op.proposal_id = lp.proposal_id and op.status in ('draft', 'submitted', 'returned')
     order by pr.list_order`);
  return {
    labs: rows.map(r => ({
      id: r.proposal_id, name: r.lab_name, set: r.set_code, institute: r.institute, domain: r.domain,
      selection: r.decision === 'selected' ? 'Selected' : r.override ? 'Allowed by Admin' : 'Not selected', eligible: r.eligible,
      labStatus: r.lab_status, experiments: Number(r.experiments), inDevelopment: Number(r.in_development),
      counts: { planned: Number(r.planned), inProgress: Number(r.in_progress), hosted: Number(r.hosted), deferred: Number(r.deferred), shelved: Number(r.shelved) },
      plan: r.plan_id ? { id: Number(r.plan_id), status: r.plan_status, revision: r.plan_revision, remarks: r.review_remarks || '' } : null
    }))
  };
}

async function getDevLab(client, input) {
  const proposalId = String(input?.proposalId || '');
  const lab = (await getDevLabs(client)).labs.find(l => l.id === proposalId);
  if (!lab) throw invalid('That lab is not available to you.');
  const { rows: experiments } = await client.query(`
    select experiment_id, title, display_order, withdrawn, planned_fy, planned_start_date, current_status, status_label,
           developer_user_id, developer_name, team_name
      from development.experiment_overview where proposal_id = $1 order by display_order`, [proposalId]);
  const plan = lab.plan ? await one(client, `select plan_id, scope, status, revision, review_remarks, submitted_at, updated_at,
      (select full_name from core.users where user_id = submitted_by) as submitted_by
      from development.plans where plan_id = $1`, [lab.plan.id]) : null;
  const items = plan ? (await client.query(`select experiment_id, planned_fy, planned_start_date, change_reason
      from development.plan_items where plan_id = $1`, [plan.plan_id])).rows : [];
  const { rows: years } = await client.query('select fy_code from development.financial_years where is_open_for_planning order by fy_code');
  const approval = await one(client, `select boolean_value from development.settings where setting_key = 'plan_approval_required'`);
  const { rows: history } = await client.query(`
    select p.plan_id, p.scope, p.status, p.submitted_at, p.reviewed_at, p.review_remarks, count(i.plan_item_id)::int as items,
           (select full_name from core.users where user_id = p.submitted_by) as submitted_by
      from development.plans p left join development.plan_items i on i.plan_id = p.plan_id
     where p.proposal_id = $1 and p.status = 'approved' group by p.plan_id order by p.plan_id desc`, [proposalId]);
  return {
    lab,
    experiments: experiments.map(e => ({ id: e.experiment_id, title: e.title, withdrawn: e.withdrawn, plannedFy: e.planned_fy || '',
      plannedStart: day(e.planned_start_date), status: e.current_status || '', statusLabel: e.status_label || '', developer: e.developer_name || '',
      developerId: e.developer_user_id || '', team: e.team_name || '' })),
    developers: await developers(client, `and i.code = $1`, [lab.institute]),
    plan: plan ? { id: Number(plan.plan_id), scope: plan.scope, status: plan.status, revision: plan.revision, remarks: plan.review_remarks || '',
      submittedBy: plan.submitted_by || '', submittedAt: iso(plan.submitted_at),
      items: items.map(i => ({ experimentId: i.experiment_id, fy: i.planned_fy, startDate: day(i.planned_start_date), reason: i.change_reason || '' })) } : null,
    years: years.map(y => y.fy_code), approvalRequired: approval?.boolean_value !== false,
    history: history.map(h => ({ id: Number(h.plan_id), scope: h.scope, items: h.items, submittedBy: h.submitted_by || '', approvedAt: iso(h.reviewed_at || h.submitted_at) }))
  };
}

function planItems(list) {
  if (!Array.isArray(list) || !list.length) throw invalid('Choose at least one experiment.');
  if (list.length > 200) throw invalid('A plan can have at most 200 experiments.');
  return list.map(item => {
    const startDate = String(item?.startDate || '');
    if (startDate && !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) throw invalid('Planned start dates must be dates.');
    return { experimentId: String(item?.experimentId || ''), fy: String(item?.fy || ''), startDate, reason: String(item?.reason || '').slice(0, 1000) };
  });
}

async function saveDevPlan(client, input) {
  const planId = Number((await one(client, 'select development.save_plan($1, $2, $3::jsonb, $4) as id',
    [String(input.proposalId || ''), String(input.scope || ''), JSON.stringify(planItems(input.items)), input.revision ?? null])).id);
  const plan = await one(client, 'select revision from development.plans where plan_id = $1', [planId]);
  return { success: true, planId, revision: plan.revision };
}

async function submitDevPlan(client, input) {
  const status = (await one(client, 'select development.submit_plan($1, $2) as status', [Number(input.planId), input.revision ?? null])).status;
  return { success: true, status };
}

async function discardDevPlan(client, input) {
  await client.query('select development.discard_plan($1)', [Number(input.planId)]);
  return { success: true };
}

// ---- Admin: approvals, overrides, the approval switch ---------------------------------

async function getDevApprovals(client) {
  const { rows: plans } = await client.query(`
    select p.plan_id, p.proposal_id, p.scope, p.revision, p.submitted_at, pr.lab_name, pr.set_code, i.code as institute, d.name as domain,
           (select full_name from core.users where user_id = p.submitted_by) as submitted_by,
           (select count(*)::int from core.experiments e where e.proposal_id = p.proposal_id and e.withdrawn_at is null) as experiments
      from development.plans p
      join core.proposals pr on pr.proposal_id = p.proposal_id
      join core.institutes i on i.institute_id = pr.institute_id
      join core.domains d on d.domain_id = pr.domain_id
     where p.status = 'submitted' order by p.submitted_at`);
  const { rows: items } = await client.query(`
    select i.plan_id, i.experiment_id, e.title, i.planned_fy, i.planned_start_date, i.change_reason,
           ep.current_status is not null as replan, (select planned_fy from development.current_plan_items c where c.experiment_id = i.experiment_id) as previous_fy
      from development.plan_items i
      join development.plans p on p.plan_id = i.plan_id and p.status = 'submitted'
      join core.experiments e on e.experiment_id = i.experiment_id
      left join development.experiment_progress ep on ep.experiment_id = i.experiment_id
     order by e.display_order`);
  const { rows: overrides } = await client.query(`
    select o.override_id, o.proposal_id, o.reason, o.granted_at, pr.lab_name, i.code as institute,
           (select full_name from core.users where user_id = o.granted_by) as granted_by,
           exists (select 1 from development.plans p where p.proposal_id = o.proposal_id) as has_plans
      from development.eligibility_overrides o
      join core.proposals pr on pr.proposal_id = o.proposal_id
      join core.institutes i on i.institute_id = pr.institute_id
     where o.revoked_at is null order by o.granted_at desc`);
  const { rows: candidates } = await client.query(`
    select pr.proposal_id, pr.lab_name, i.code as institute, coalesce(s.decision, '') as decision
      from core.proposals pr
      join core.institutes i on i.institute_id = pr.institute_id
      left join review.selections s on s.proposal_id = pr.proposal_id
     where not development.is_eligible(pr.proposal_id) order by pr.list_order`);
  const approval = await one(client, `select boolean_value from development.settings where setting_key = 'plan_approval_required'`);
  return {
    approvalRequired: approval?.boolean_value !== false,
    plans: plans.map(p => ({ id: Number(p.plan_id), proposalId: p.proposal_id, lab: p.lab_name, set: p.set_code, institute: p.institute, domain: p.domain,
      scope: p.scope, revision: p.revision, submittedBy: p.submitted_by || '', submittedAt: iso(p.submitted_at), experiments: p.experiments,
      items: items.filter(i => Number(i.plan_id) === Number(p.plan_id)).map(i => ({ experimentId: i.experiment_id, title: i.title, fy: i.planned_fy,
        startDate: day(i.planned_start_date), reason: i.change_reason || '', replan: i.replan, previousFy: i.previous_fy || '' })) })),
    overrides: overrides.map(o => ({ id: Number(o.override_id), proposalId: o.proposal_id, lab: o.lab_name, institute: o.institute, reason: o.reason,
      grantedBy: o.granted_by || '', grantedAt: iso(o.granted_at), hasPlans: o.has_plans })),
    candidates: candidates.map(c => ({ proposalId: c.proposal_id, lab: c.lab_name, institute: c.institute,
      decision: { on_hold: 'On Hold', not_selected: 'Not selected' }[c.decision] || 'Pending' }))
  };
}

async function reviewDevPlan(client, input) {
  const approve = input.approve === true;
  const remarks = String(input.remarks || '').trim().slice(0, 2000);
  const status = (await one(client, 'select development.review_plan($1, $2, $3, $4) as status',
    [Number(input.planId), approve, remarks || null, input.revision ?? null])).status;
  return { success: true, status };
}

async function setDevApprovalRequired(client, input) {
  if (typeof input.required !== 'boolean') throw invalid('Choose on or off.');
  if (!input.required) {
    // Switching approval off does not approve the plans already waiting.
    const waiting = Number((await one(client, `select count(*) as n from development.plans where status = 'submitted'`)).n);
    if (waiting) throw invalid(`${waiting} plan${waiting === 1 ? ' is' : 's are'} waiting for approval. Approve or return ${waiting === 1 ? 'it' : 'them'} first.`);
  }
  await client.query(`update development.settings set boolean_value = $1, updated_by = app.current_user_id()
    where setting_key = 'plan_approval_required'`, [input.required]);
  return { success: true, required: input.required };
}

async function grantDevOverride(client, input) {
  const proposalId = String(input.proposalId || '');
  const reason = String(input.reason || '').trim();
  if (!reason) throw invalid('Give the reason this lab may enter development.');
  if (reason.length > 1000) throw invalid('Keep the reason under 1000 characters.');
  if (!(await one(client, 'select 1 as ok from core.proposals where proposal_id = $1', [proposalId]))) throw invalid(`Unknown proposal ${proposalId}.`);
  if ((await one(client, 'select development.is_eligible($1) as ok', [proposalId])).ok) throw invalid(`${proposalId} can already enter development.`);
  await client.query('insert into development.eligibility_overrides (proposal_id, reason) values ($1, $2)', [proposalId, reason]);
  return { success: true };
}

async function revokeDevOverride(client, input) {
  const row = await one(client, `select o.proposal_id, exists (select 1 from development.plans p where p.proposal_id = o.proposal_id) as has_plans
    from development.eligibility_overrides o where o.override_id = $1 and o.revoked_at is null`, [Number(input.overrideId)]);
  if (!row) throw invalid('That permission was already withdrawn. Refresh the page.');
  if (row.has_plans) throw invalid(`${row.proposal_id} already has a plan, so its permission cannot be withdrawn.`);
  await client.query('update development.eligibility_overrides set revoked_at = now(), revoked_by = app.current_user_id() where override_id = $1', [Number(input.overrideId)]);
  return { success: true };
}

// ---- Developers ---------------------------------------------------------------------------

async function getDevDevelopers(client, _input, who) {
  const mine = who.role === 'pic';
  const list = await developers(client, mine ? 'and u.institute_id = app.user_institute()' : '');
  const institutes = mine ? [] : (await client.query('select code, full_name as name from core.institutes where is_active order by code')).rows;
  return { developers: list, institutes };
}

async function addDevDeveloper(client, input, who) {
  const email = String(input.email || '').trim().toLowerCase(), name = String(input.name || '').trim();
  if (name.length > 120 || email.length > 254) throw invalid('Name or email is too long.');
  let institute = null;
  if (who.role === 'admin') {
    const row = await one(client, 'select institute_id from core.institutes where code = $1', [String(input.institute || '')]);
    if (!row) throw invalid('Choose the developer\'s institute.');
    institute = row.institute_id;
  }
  const id = (await one(client, 'select development.add_developer($1, $2, $3) as id', [email, name, institute])).id;
  return { success: true, id };
}

async function removeDevDeveloper(client, input) {
  await client.query('select development.remove_developer($1)', [String(input.userId || '')]);
  return { success: true };
}

async function assignDevDeveloper(client, input) {
  const team = String(input.team || '').trim();
  if (team.length > 120) throw invalid('Keep the team name under 120 characters.');
  await client.query('select development.assign_developer($1, $2, $3)', [String(input.experimentId || ''), input.userId || null, team || null]);
  return { success: true };
}

const HANDLERS = { getDevDevelopers, addDevDeveloper, removeDevDeveloper, assignDevDeveloper, getDevLabs, getDevLab, saveDevPlan, submitDevPlan, discardDevPlan,
  getDevApprovals, reviewDevPlan, setDevApprovalRequired, grantDevOverride, revokeDevOverride };

export async function developmentAction(data, action, args, session) {
  const input = args[1] ?? {};
  if (typeof input !== 'object' || Array.isArray(input) || args.length > 2) throw invalid('Invalid action arguments.');
  try {
    return await data.transaction(session, async client => {
      const who = await access(client);
      if (!who.open || !PLANNERS.includes(who.role)) throw new PortalError('Only an Admin or a PIC can plan development.', 403);
      if (ADMIN_ONLY.has(action) && who.role !== 'admin') throw new PortalError('Only an Admin can do this.', 403);
      return HANDLERS[action](client, input, who);
    }, { write: DEVELOPMENT_WRITES.has(action) });
  } catch (error) {
    if (error instanceof PortalError) throw error;
    if (error.code === '42501') throw new PortalError(error.message, 403);
    if (error.code === '22P02') throw invalid('That person is not available. Refresh the page.');
    if (error.code === '40001') throw new PortalError(error.message, 409);
    if (['23514', '23505', '22007', '22008', 'P0001'].includes(error.code)) throw invalid(error.code === '23505' ? 'This lab already has a plan being prepared. Refresh and try again.' : error.message);
    throw error;
  }
}
