// Development Tracking: lab planning (Stage 2, step 2).
// Works on the development tables directly. The database functions in
// 0008_development.sql check the role, the institute and the workflow rules; this file
// shapes the data for the screens and turns database refusals into clear messages.
import { PortalError } from './errors.js';

export const DEVELOPMENT_READS = new Set(['getDevLabs', 'getDevLab']);
export const DEVELOPMENT_WRITES = new Set(['saveDevPlan', 'submitDevPlan', 'discardDevPlan']);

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
    select experiment_id, title, display_order, withdrawn, planned_fy, planned_start_date, current_status, status_label, developer_name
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
      plannedStart: day(e.planned_start_date), status: e.current_status || '', statusLabel: e.status_label || '', developer: e.developer_name || '' })),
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

const HANDLERS = { getDevLabs, getDevLab, saveDevPlan, submitDevPlan, discardDevPlan };

export async function developmentAction(data, action, args, session) {
  const input = args[1] ?? {};
  if (typeof input !== 'object' || Array.isArray(input) || args.length > 2) throw invalid('Invalid action arguments.');
  try {
    return await data.transaction(session, async client => {
      const who = await access(client);
      if (!who.open || !PLANNERS.includes(who.role)) throw new PortalError('Only an Admin or a PIC can plan development.', 403);
      return HANDLERS[action](client, input);
    }, { write: DEVELOPMENT_WRITES.has(action) });
  } catch (error) {
    if (error instanceof PortalError) throw error;
    if (error.code === '42501') throw new PortalError(error.message, 403);
    if (error.code === '40001') throw new PortalError(error.message, 409);
    if (['23514', '23505', '22007', '22008', 'P0001'].includes(error.code)) throw invalid(error.code === '23505' ? 'This lab already has a plan being prepared. Refresh and try again.' : error.message);
    throw error;
  }
}
