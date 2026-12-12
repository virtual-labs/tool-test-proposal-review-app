// Admin management: users and their roles, proposal assignments and experiment lists.
// This module talks to the tables directly (no sheet-shaped copy). Each action runs in one
// transaction as the signed-in Admin; the database's access rules (0007_admin.sql) refuse the
// same changes from anyone else, and every change is written to the audit log.
import { PortalError } from './errors.js';
import { ROLE_CODES } from './postgres.js';

export const ADMIN_READS = new Set(['getManagedUsers', 'getAssignments', 'getExperiments']);
export const ADMIN_WRITES = new Set(['saveUser', 'setUserStatus', 'saveAssignments', 'saveExperiments']);

const LABELS = Object.fromEntries(Object.entries(ROLE_CODES).map(([label, code]) => [code, label]));
const REVIEW_ROLES = ['Admin', 'PIC', 'LDC', 'Assistant Reviewer'];
const ASSIGNMENT_ROLES = { ldc: 'ldc', secondLdc: 'second_ldc', assistant: 'assistant' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const invalid = message => new PortalError(message, 400);
const stale = () => new PortalError('This was changed by someone else since you opened it. Refresh and try again.', 409);
const iso = value => value ? new Date(value).toISOString() : '';
function text(value, label, { required = true, max = 200 } = {}) {
  const result = String(value ?? '').trim();
  if (required && !result) throw invalid(`${label} is required.`);
  if (result.length > max) throw invalid(`${label} must be at most ${max} characters.`);
  return result;
}
const userId = (value, label) => {
  const id = String(value ?? '').trim();
  if (id && !UUID.test(id)) throw invalid(`${label} is not a valid user.`);
  return id;
};

async function one(client, sql, params) { return (await client.query(sql, params)).rows[0]; }

// ---- Users -------------------------------------------------------------------------------

async function lists(client) {
  const institutes = (await client.query('select code, full_name as name from core.institutes where is_active order by code')).rows;
  const domains = (await client.query('select name from core.domains where is_active order by name')).rows.map(r => r.name);
  return { institutes, domains };
}

async function getManagedUsers(client, _input, me) {
  const { rows } = await client.query(`
    select u.user_id, u.full_name, u.email, u.status, i.code as institute, d.name as domain, u.updated_at,
           coalesce((select json_agg(json_build_object('role', ur.role_code, 'module', ur.module_code, 'primary', ur.is_primary)
                                     order by ur.is_primary desc, ur.role_code)
                       from core.user_roles ur where ur.user_id = u.user_id and ur.revoked_at is null), '[]') as roles,
           (select count(*)::int from review.assignments a where a.user_id = u.user_id) as assignments
      from core.users u
      left join core.institutes i on i.institute_id = u.institute_id
      left join core.domains d on d.domain_id = u.domain_id
     order by u.list_order`);
  const users = rows.map(r => {
    const review = r.roles.filter(x => x.module === null || x.module === 'review');
    const primary = review.find(x => x.primary) || review[0];
    const secondary = review.find(x => x !== primary);
    return { id: r.user_id, name: r.full_name, email: r.email, status: r.status === 'active' ? 'Active' : 'Inactive',
      institute: r.institute || '', domain: r.domain || '', primaryRole: LABELS[primary?.role] || '', secondaryRole: LABELS[secondary?.role] || '',
      otherRoles: r.roles.filter(x => !review.includes(x) && !(x.role === 'pic' && x.module === 'development')).map(x => LABELS[x.role] || x.role), assignments: r.assignments, version: iso(r.updated_at) };
  });
  return { users, me: me.user_id, ...(await lists(client)) };
}

function desiredRoles(primaryRole, secondaryRole) {
  if (!REVIEW_ROLES.includes(primaryRole)) throw invalid('Choose a role: Admin, PIC, LDC or Assistant Reviewer.');
  const roles = [{ code: ROLE_CODES[primaryRole], module: primaryRole === 'Admin' ? null : 'review', primary: true }];
  if (secondaryRole) {
    const pair = [primaryRole, secondaryRole].sort().join('+');
    if (pair !== 'LDC+PIC') throw invalid('A second role is only possible for a PIC who is also an LDC.');
    roles.push({ code: ROLE_CODES[secondaryRole], module: 'review', primary: false });
  }
  // A PIC works in both Proposal Review and Development Tracking.
  if (roles.some(r => r.code === 'pic')) roles.push({ code: 'pic', module: 'development', primary: false });
  return roles;
}

async function saveUser(client, input, me) {
  const name = text(input.name, 'Name', { max: 120 });
  const email = text(input.email, 'Email', { max: 254 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw invalid('Enter a valid email address.');
  const primaryRole = text(input.primaryRole, 'Role'), secondaryRole = text(input.secondaryRole, 'Second role', { required: false });
  const roles = desiredRoles(primaryRole, secondaryRole);
  const instituteCode = text(input.institute, 'Institute', { required: false }), domainName = text(input.domain, 'Domain', { required: false });
  const codes = roles.map(r => r.code);
  if (codes.some(c => ['pic', 'ldc', 'assistant_reviewer'].includes(c)) && !instituteCode) throw invalid('Choose the institute for a PIC, LDC or Assistant Reviewer.');
  if (codes.some(c => ['ldc', 'assistant_reviewer'].includes(c)) && !domainName) throw invalid('Choose the domain for an LDC or Assistant Reviewer.');
  const institute = instituteCode ? await one(client, 'select institute_id from core.institutes where code = $1', [instituteCode]) : null;
  if (instituteCode && !institute) throw invalid(`Unknown institute ${instituteCode}.`);
  const domain = domainName ? await one(client, 'select domain_id from core.domains where name = $1', [domainName]) : null;
  if (domainName && !domain) throw invalid(`Unknown domain ${domainName}.`);
  const id = userId(input.id, 'User');
  if (id === me.user_id && primaryRole !== 'Admin') throw invalid('You cannot remove your own Admin role.');
  // Reviewers are matched to proposals by name, so two active people cannot share one.
  const twin = await one(client, `select full_name from core.users where status = 'active' and lower(btrim(full_name)) = lower($1) and user_id <> coalesce($2::uuid, '00000000-0000-0000-0000-000000000000')`, [name, id || null]);
  if (twin) throw invalid(`Another active user is already called ${twin.full_name}. Add something to tell them apart, such as a title or initial.`);

  let user;
  if (id) {
    const current = await one(client, 'select updated_at from core.users where user_id = $1 for update', [id]);
    if (!current) throw invalid('That user no longer exists. Refresh the list.');
    if (iso(current.updated_at) !== String(input.version || '')) throw stale();
    user = await one(client, `update core.users set full_name = $2, email = $3, institute_id = $4, domain_id = $5, updated_at = now()
      where user_id = $1 returning user_id, updated_at`, [id, name, email, institute?.institute_id ?? null, domain?.domain_id ?? null]);
  } else {
    user = await one(client, `insert into core.users (full_name, email, institute_id, domain_id) values ($1, $2, $3, $4)
      returning user_id, updated_at`, [name, email, institute?.institute_id ?? null, domain?.domain_id ?? null]);
  }
  // Proposal Review and Admin roles are replaced by the chosen ones; roles in other modules stay.
  const { rows: held } = await client.query(`select user_role_id, role_code, module_code, is_primary from core.user_roles
    where user_id = $1 and revoked_at is null and (module_code is null or module_code = 'review' or (role_code = 'pic' and module_code = 'development'))`, [user.user_id]);
  const same = (a, b) => a.code === b.role_code && (a.module ?? null) === (b.module_code ?? null);
  for (const row of held) if (!roles.some(r => same(r, row))) await client.query('update core.user_roles set revoked_at = now(), is_primary = false where user_role_id = $1', [row.user_role_id]);
  await client.query('update core.user_roles set is_primary = false where user_id = $1 and revoked_at is null and is_primary', [user.user_id]);
  for (const role of roles) {
    const row = held.find(h => same(role, h));
    if (row) await client.query('update core.user_roles set is_primary = $2 where user_role_id = $1', [row.user_role_id, role.primary]);
    else await client.query(`insert into core.user_roles (user_id, role_code, module_code, is_primary, granted_by) values ($1, $2, $3, $4, $5)`,
      [user.user_id, role.code, role.module, role.primary, me.user_id]);
  }
  const saved = await one(client, 'select updated_at from core.users where user_id = $1', [user.user_id]);
  return { success: true, id: user.user_id, version: iso(saved.updated_at) };
}

async function setUserStatus(client, input, me) {
  const id = userId(input.id, 'User');
  if (!id) throw invalid('Choose a user.');
  const active = input.active === true;
  if (!active && id === me.user_id) throw invalid('You cannot remove yourself.');
  const current = await one(client, 'select updated_at, full_name from core.users where user_id = $1 for update', [id]);
  if (!current) throw invalid('That user no longer exists. Refresh the list.');
  if (iso(current.updated_at) !== String(input.version || '')) throw stale();
  if (active) {
    const twin = await one(client, `select 1 from core.users where status = 'active' and lower(btrim(full_name)) = lower(btrim($1)) and user_id <> $2`, [current.full_name, id]);
    if (twin) throw invalid(`Another active user is already called ${current.full_name}. Rename one of them first.`);
  }
  const saved = await one(client, `update core.users set status = $2, updated_at = now() where user_id = $1 returning updated_at`, [id, active ? 'active' : 'inactive']);
  return { success: true, version: iso(saved.updated_at) };
}

// ---- Assignments -------------------------------------------------------------------------

const ASSIGNMENT_VERSION = `coalesce(md5(string_agg(a.assignment_role || ':' || a.user_id || ':' || a.assigned_at, ',' order by a.assignment_role)), '')`;

async function getAssignments(client) {
  const { rows } = await client.query(`
    select p.proposal_id, p.lab_name, p.set_code, d.name as domain, i.code as institute,
           max(case when a.assignment_role = 'ldc' then a.user_id::text end) as ldc,
           max(case when a.assignment_role = 'second_ldc' then a.user_id::text end) as second_ldc,
           max(case when a.assignment_role = 'assistant' then a.user_id::text end) as assistant,
           exists (select 1 from review.reviews r where r.proposal_id = p.proposal_id) as reviewed,
           ${ASSIGNMENT_VERSION} as version
      from core.proposals p
      join core.domains d on d.domain_id = p.domain_id
      join core.institutes i on i.institute_id = p.institute_id
      left join review.assignments a on a.proposal_id = p.proposal_id
     group by p.proposal_id, p.lab_name, p.set_code, d.name, i.code, p.list_order
     order by p.list_order`);
  const people = async role => (await client.query(`
    select u.user_id as id, u.full_name as name, coalesce(d.name, '') as domain
      from core.users u join core.user_roles ur on ur.user_id = u.user_id
      left join core.domains d on d.domain_id = u.domain_id
     where u.status = 'active' and ur.revoked_at is null and ur.role_code = $1 and ur.module_code = 'review'
     order by u.full_name`, [role])).rows;
  return {
    proposals: rows.map(r => ({ id: r.proposal_id, name: r.lab_name, set: r.set_code, domain: r.domain, institute: r.institute,
      ldc: r.ldc || '', secondLdc: r.second_ldc || '', assistant: r.assistant || '', reviewed: r.reviewed, version: r.version })),
    ldcs: await people('ldc'), assistants: await people('assistant_reviewer')
  };
}

async function saveAssignments(client, input, me) {
  const changes = Array.isArray(input.changes) ? input.changes : [];
  if (!changes.length) throw invalid('There are no changes to save.');
  if (changes.length > 500) throw invalid('Save at most 500 proposals at a time.');
  let saved = 0;
  for (const change of changes) {
    const proposalId = text(change.proposalId, 'Proposal ID', { max: 40 });
    const wanted = Object.fromEntries(Object.keys(ASSIGNMENT_ROLES).map(key => [key, userId(change[key], key)]));
    if (wanted.ldc && wanted.ldc === wanted.secondLdc) throw invalid(`${proposalId}: the second LDC must be a different person.`);
    const current = await one(client, `select p.proposal_id, ${ASSIGNMENT_VERSION} as version
      from core.proposals p left join review.assignments a on a.proposal_id = p.proposal_id
      where p.proposal_id = $1 group by p.proposal_id`, [proposalId]);
    if (!current) throw invalid(`Unknown proposal ${proposalId}.`);
    if (current.version !== String(change.version ?? '')) throw stale();
    for (const [key, role] of Object.entries(ASSIGNMENT_ROLES)) {
      const row = await one(client, 'select user_id::text from review.assignments where proposal_id = $1 and assignment_role = $2', [proposalId, role]);
      if ((row?.user_id || '') === wanted[key]) continue;
      if (!wanted[key]) await client.query('delete from review.assignments where proposal_id = $1 and assignment_role = $2', [proposalId, role]);
      else if (row) await client.query('update review.assignments set user_id = $3, assigned_by = $4, assigned_at = now() where proposal_id = $1 and assignment_role = $2', [proposalId, role, wanted[key], me.user_id]);
      else await client.query('insert into review.assignments (proposal_id, assignment_role, user_id, assigned_by) values ($1, $2, $3, $4)', [proposalId, role, wanted[key], me.user_id]);
    }
    saved++;
  }
  return { success: true, saved };
}

// ---- Experiments -------------------------------------------------------------------------

const EXPERIMENT_VERSION = `coalesce(md5(string_agg(e.experiment_id || ':' || e.updated_at, ',' order by e.experiment_id)), '')`;

async function getExperiments(client, input) {
  const proposalId = typeof input === 'string' ? input : String(input?.proposalId || '');
  if (!proposalId) {
    const { rows } = await client.query(`
      select p.proposal_id, p.lab_name, p.set_code, d.name as domain, i.code as institute, p.declared_experiment_count,
             count(e.experiment_id) filter (where e.withdrawn_at is null)::int as active, count(e.experiment_id)::int as total
        from core.proposals p join core.domains d on d.domain_id = p.domain_id join core.institutes i on i.institute_id = p.institute_id
        left join core.experiments e on e.proposal_id = p.proposal_id
       group by p.proposal_id, p.lab_name, p.set_code, d.name, i.code, p.declared_experiment_count, p.list_order order by p.list_order`);
    return { proposals: rows.map(r => ({ id: r.proposal_id, name: r.lab_name, set: r.set_code, domain: r.domain, institute: r.institute,
      declared: r.declared_experiment_count, active: r.active, total: r.total })) };
  }
  const proposal = await one(client, 'select proposal_id, lab_name, declared_experiment_count from core.proposals where proposal_id = $1', [proposalId]);
  if (!proposal) throw invalid(`Unknown proposal ${proposalId}.`);
  const { rows } = await client.query(`select experiment_id, title, display_order, origin, withdrawn_at from core.experiments
    where proposal_id = $1 order by display_order`, [proposalId]);
  const version = (await one(client, `select ${EXPERIMENT_VERSION} as version from core.experiments e where e.proposal_id = $1`, [proposalId])).version;
  return { proposal: { id: proposal.proposal_id, name: proposal.lab_name, declared: proposal.declared_experiment_count },
    experiments: rows.map(r => ({ id: r.experiment_id, title: r.title, origin: r.origin, withdrawn: !!r.withdrawn_at })), version };
}

async function saveExperiments(client, input) {
  const proposalId = text(input.proposalId, 'Proposal ID', { max: 40 });
  const list = Array.isArray(input.experiments) ? input.experiments : [];
  if (list.length > 200) throw invalid('A proposal can have at most 200 experiments.');
  const version = (await one(client, `select ${EXPERIMENT_VERSION} as version from core.experiments e where e.proposal_id = $1`, [proposalId])).version;
  if (version !== String(input.version ?? '')) throw stale();
  const { rows: existing } = await client.query('select experiment_id, title, display_order, withdrawn_at from core.experiments where proposal_id = $1 for update', [proposalId]);
  const ids = list.map(e => String(e?.id || '')).filter(Boolean);
  if (new Set(ids).size !== ids.length) throw invalid('An experiment appears twice in the list.');
  if (ids.some(id => !existing.some(e => e.experiment_id === id))) throw invalid('An experiment in the list does not belong to this proposal. Refresh and try again.');
  if (existing.some(e => !ids.includes(e.experiment_id))) throw invalid('Experiments are never deleted. Withdraw one instead.');
  if (!(await one(client, 'select 1 as ok from core.proposals where proposal_id = $1', [proposalId]))) throw invalid(`Unknown proposal ${proposalId}.`);
  await client.query('set constraints core.experiments_order_key deferred');
  let added = 0, changed = 0;
  for (const [index, item] of list.entries()) {
    const title = text(item?.title, `Experiment ${index + 1} title`, { max: 300 });
    const withdrawn = item?.withdrawn === true, order = index + 1;
    const row = existing.find(e => e.experiment_id === item?.id);
    if (!row) {
      await client.query(`insert into core.experiments (proposal_id, title, display_order, origin, withdrawn_at)
        values ($1, $2, $3, 'added', case when $4 then now() end)`, [proposalId, title, order, withdrawn]);
      added++;
    } else if (row.title !== title || row.display_order !== order || !!row.withdrawn_at !== withdrawn) {
      await client.query(`update core.experiments set title = $2, display_order = $3,
        withdrawn_at = case when $4 then coalesce(withdrawn_at, now()) end where experiment_id = $1`, [row.experiment_id, title, order, withdrawn]);
      changed++;
    }
  }
  return { success: true, added, changed };
}

const HANDLERS = { getManagedUsers, saveUser, setUserStatus, getAssignments, saveAssignments, getExperiments, saveExperiments };

// Runs an Admin action. The session must be acting as Admin, and the database checks again.
export async function adminAction(data, action, args, session) {
  if (session?.activeRole !== 'Admin') throw new PortalError('ADMIN_REQUIRED: Only an Admin can do this.', 403);
  const input = args[1] ?? {};
  if (ADMIN_WRITES.has(action) && (typeof input !== 'object' || Array.isArray(input) || args.length > 2)) throw invalid('Invalid action arguments.');
  try {
    return await data.transaction(session, async (client, user) => {
      if (!user?.roles?.includes('admin')) throw new PortalError('ADMIN_REQUIRED: Only an Admin can do this.', 403);
      return HANDLERS[action](client, input, user);
    }, { write: ADMIN_WRITES.has(action) });
  } catch (error) {
    if (error.code === '23505') throw invalid(/email/.test(error.constraint || error.detail || error.message) ? 'Another user already has this email address.' : 'That would create a duplicate. Refresh and try again.');
    if (error.code === '23514') throw invalid(error.message);
    throw error;
  }
}
