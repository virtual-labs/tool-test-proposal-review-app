-- Development Tracking (Stage 2, step 1).
--
-- Follows each experiment of a selected lab from plan to hosting, by financial year.
-- Design: "Database Design and Migration Plan" (development tables) and the decisions
-- in the "Module Implementation Plan":
--   4  a lab's status is worked out from its experiments' statuses (view lab_progress);
--   6  only an Admin sets Approved or Hosted;
--   7  Deferred work can be planned for a later year by the PIC or an Admin;
--      a Shelved experiment can be reopened by the PIC or an Admin;
--   8  an Admin can do everything a PIC can, for every institute; plan approval is on
--      and can be switched off (development.settings);
--   9  an experiment keeps every developer and planned year it has had, as history.
--
-- The portal only reads these tables directly. Every change goes through the
-- functions at the end of this file, which check the role, the institute, the
-- workflow rules and the record's revision, and write the history in the same step.
-- Reference data (financial years, overrides, settings) is written directly by Admins.

create schema if not exists development;
revoke all on schema development from public;
grant usage on schema development to portal_app;

-- A PIC works in both Proposal Review and Development Tracking: every current PIC gets
-- the Development Tracking PIC role too. (Manage Users keeps the two in step from now on.)
insert into core.user_roles (user_id, role_code, module_code, is_primary, granted_by)
select ur.user_id, 'pic', 'development', false, null
  from core.user_roles ur
 where ur.role_code = 'pic' and ur.module_code = 'review' and ur.revoked_at is null
   and not exists (select 1 from core.user_roles x where x.user_id = ur.user_id and x.role_code = 'pic'
                    and x.module_code = 'development' and x.revoked_at is null);

-- ---- Reference data -----------------------------------------------------------------

create table development.statuses (
  status_code      text primary key,
  label            text not null unique,
  sort_order       smallint not null unique,
  is_terminal      boolean not null default false,
  counts_as_hosted boolean not null default false,
  requires_reason  boolean not null default false,
  is_parked        boolean not null default false   -- Deferred and Shelved: out of the current plan
);

insert into development.statuses (status_code, label, sort_order, is_terminal, counts_as_hosted, requires_reason, is_parked) values
  ('planned',           'Planned',           1, false, false, false, false),
  ('under_development', 'Under Development', 2, false, false, false, false),
  ('under_review',      'Under Review',      3, false, false, false, false),
  ('changes_required',  'Changes Required',  4, false, false, true,  false),
  ('approved',          'Approved',          5, false, false, false, false),
  ('hosted',            'Hosted',            6, true,  true,  false, false),
  ('deferred',          'Deferred',          7, false, false, true,  true),
  ('shelved',           'Shelved',           8, false, false, true,  true);

-- Who may make which move. Changing a rule is a data change, not a code change.
create table development.status_transitions (
  from_status text not null references development.statuses,
  to_status   text not null references development.statuses,
  role_code   text not null references core.roles,
  primary key (from_status, to_status, role_code),
  check (from_status <> to_status)
);

insert into development.status_transitions (from_status, to_status, role_code)
select f, t, r from (values
  -- Work moves forward: the developer, the PIC or an Admin.
  ('planned',           'under_development', array['lab_developer', 'pic', 'admin']),
  ('under_development', 'under_review',      array['lab_developer', 'pic', 'admin']),
  ('under_review',      'under_development', array['lab_developer', 'pic', 'admin']),
  ('changes_required',  'under_development', array['lab_developer', 'pic', 'admin']),
  ('changes_required',  'under_review',      array['lab_developer', 'pic', 'admin']),
  -- The review outcome and hosting: Admin only (decision 6).
  ('under_review',      'changes_required',  array['admin']),
  ('under_review',      'approved',          array['admin']),
  ('approved',          'hosted',            array['admin']),
  ('approved',          'changes_required',  array['admin']),
  -- Parking and bringing back: the PIC or an Admin (decision 7).
  ('planned',           'deferred',          array['pic', 'admin']),
  ('under_development', 'deferred',          array['pic', 'admin']),
  ('changes_required',  'deferred',          array['pic', 'admin']),
  ('planned',           'shelved',           array['pic', 'admin']),
  ('under_development', 'shelved',           array['pic', 'admin']),
  ('changes_required',  'shelved',           array['pic', 'admin']),
  ('deferred',          'shelved',           array['pic', 'admin']),
  ('deferred',          'planned',           array['pic', 'admin']),
  ('shelved',           'planned',           array['pic', 'admin'])
) as rules(f, t, roles), unnest(roles) as r;

-- Financial years run 1 April to 31 March; fy_code is '2026-27'.
create table development.financial_years (
  fy_code              text primary key check (fy_code ~ '^[0-9]{4}-[0-9]{2}$'),
  start_date           date not null unique,
  end_date             date not null,
  is_open_for_planning boolean not null default true,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  check (extract(month from start_date) = 4 and extract(day from start_date) = 1),
  check (end_date = (start_date + interval '1 year' - interval '1 day')::date),
  check (right(fy_code, 2) = lpad(((extract(year from start_date)::int + 1) % 100)::text, 2, '0')
         and left(fy_code, 4) = extract(year from start_date)::int::text)
);

insert into development.financial_years (fy_code, start_date, end_date, is_open_for_planning) values
  ('2025-26', '2025-04-01', '2026-03-31', false),
  ('2026-27', '2026-04-01', '2027-03-31', true),
  ('2027-28', '2027-04-01', '2028-03-31', true);

-- Module switches. plan_approval_required: false means a submitted plan is approved at once.
create table development.settings (
  setting_key   text primary key,
  boolean_value boolean,
  updated_by    uuid,   -- no link to core.users, so an import can still empty that table; the audit log names the user
  updated_at    timestamptz not null default now()
);

insert into development.settings (setting_key, boolean_value) values ('plan_approval_required', true);

-- Release to pilot institutes first: while this list has institutes, only their PICs and
-- Lab Developers see Development Tracking. Empty means every institute, once the module
-- is switched on (core.modules.is_enabled). Admins always see it.
create table development.pilot_institutes (
  institute_id smallint primary key references core.institutes,
  added_by     uuid,
  added_at     timestamptz not null default now()
);

-- Lets a proposal that was not selected enter development, with a record of why.
create table development.eligibility_overrides (
  override_id bigint generated always as identity primary key,
  proposal_id text not null references core.proposals,
  reason      text not null check (btrim(reason) <> ''),
  granted_by  uuid not null references core.users default app.current_user_id(),
  granted_at  timestamptz not null default now(),
  revoked_by  uuid references core.users,
  revoked_at  timestamptz,
  check (revoked_at is null or revoked_at >= granted_at)
);

create unique index eligibility_overrides_active_key on development.eligibility_overrides (proposal_id) where revoked_at is null;

-- ---- Plans --------------------------------------------------------------------------

-- One submission of a lab's plan. A replan is a new plan; the earlier one stays.
create table development.plans (
  plan_id        bigint generated always as identity primary key,
  proposal_id    text not null references core.proposals,
  scope          text not null check (scope in ('whole_lab', 'partial')),
  status         text not null default 'draft' check (status in ('draft', 'submitted', 'approved', 'returned')),
  created_by     uuid not null references core.users,
  created_at     timestamptz not null default now(),
  submitted_by   uuid references core.users,
  submitted_at   timestamptz,
  reviewed_by    uuid references core.users,
  reviewed_at    timestamptz,
  review_remarks text,
  revision       integer not null default 1,
  updated_at     timestamptz not null default now(),
  check (status = 'draft' or submitted_at is not null),
  check (status <> 'returned' or btrim(coalesce(review_remarks, '')) <> '')
);

-- A lab has at most one plan being prepared or waiting for approval at a time.
create unique index plans_one_open on development.plans (proposal_id) where status in ('draft', 'submitted', 'returned');
create index plans_proposal_idx on development.plans (proposal_id);

create table development.plan_items (
  plan_item_id       bigint generated always as identity primary key,
  plan_id            bigint not null references development.plans on delete cascade,
  experiment_id      text not null references core.experiments,
  planned_fy         text not null references development.financial_years,
  planned_start_date date,
  change_reason      text,
  superseded_by      bigint references development.plan_items,
  constraint plan_items_once_per_plan unique (plan_id, experiment_id),
  check (superseded_by is null or superseded_by <> plan_item_id)
);

create index plan_items_experiment_idx on development.plan_items (experiment_id);

-- ---- Developers and progress --------------------------------------------------------

create table development.developer_assignments (
  assignment_id     bigint generated always as identity primary key,
  experiment_id     text not null references core.experiments,
  developer_user_id uuid not null references core.users,
  team_name         text,
  assigned_by       uuid not null references core.users,
  assigned_from     date not null default current_date,
  assigned_to       date,
  check (assigned_to is null or assigned_to >= assigned_from)
);

-- One current developer per experiment; earlier ones stay as history.
create unique index developer_assignments_current on development.developer_assignments (experiment_id) where assigned_to is null;
create index developer_assignments_user_idx on development.developer_assignments (developer_user_id) where assigned_to is null;

-- Current state of an experiment that has entered development.
create table development.experiment_progress (
  experiment_id             text primary key references core.experiments,
  current_status            text not null references development.statuses,
  status_changed_at         timestamptz not null default now(),
  actual_start_date         date,
  submitted_for_review_date date,
  approved_date             date,
  hosted_date               date,
  hosted_url                text check (hosted_url ~* '^https?://'),
  revision                  integer not null default 1,
  check (current_status <> 'hosted' or (hosted_date is not null and hosted_url is not null))
);

create index experiment_progress_status_idx on development.experiment_progress (current_status);

-- Groups a lab-level update of several experiments.
create table development.bulk_actions (
  bulk_action_id   bigint generated always as identity primary key,
  proposal_id      text not null references core.proposals,
  to_status        text not null references development.statuses,
  experiment_count integer not null check (experiment_count > 0),
  performed_by     uuid not null references core.users,
  performed_at     timestamptz not null default now(),
  remarks          text
);

-- Append-only: the portal can neither change nor delete a row.
create table development.status_history (
  history_id     bigint generated always as identity primary key,
  experiment_id  text not null references core.experiments,
  from_status    text references development.statuses,
  to_status      text not null references development.statuses,
  changed_by     uuid references core.users,
  changed_role   text,
  changed_at     timestamptz not null default now(),
  remarks        text,
  bulk_action_id bigint references development.bulk_actions
);

create index status_history_experiment_idx on development.status_history (experiment_id, changed_at);

create trigger financial_years_touch before update on development.financial_years for each row execute function app.touch_updated_at();
create trigger settings_touch before update on development.settings for each row execute function app.touch_updated_at();
create trigger plans_touch before update on development.plans for each row execute function app.touch_updated_at();

-- Every table is in the audit log.
create trigger financial_years_audit after insert or update or delete on development.financial_years for each row execute function audit.log_change('fy_code');
create trigger settings_audit after insert or update or delete on development.settings for each row execute function audit.log_change('setting_key');
create trigger status_transitions_audit after insert or update or delete on development.status_transitions for each row execute function audit.log_change('to_status');
create trigger eligibility_overrides_audit after insert or update or delete on development.eligibility_overrides for each row execute function audit.log_change('override_id');
create trigger plans_audit after insert or update or delete on development.plans for each row execute function audit.log_change('plan_id');
create trigger plan_items_audit after insert or update or delete on development.plan_items for each row execute function audit.log_change('plan_item_id');
create trigger developer_assignments_audit after insert or update or delete on development.developer_assignments for each row execute function audit.log_change('assignment_id');
create trigger experiment_progress_audit after insert or update or delete on development.experiment_progress for each row execute function audit.log_change('experiment_id');
create trigger bulk_actions_audit after insert or update or delete on development.bulk_actions for each row execute function audit.log_change('bulk_action_id');
create trigger pilot_institutes_audit after insert or update or delete on development.pilot_institutes for each row execute function audit.log_change('institute_id');

-- ---- Helpers ------------------------------------------------------------------------

create function development.proposal_institute(p_proposal_id text) returns smallint
language sql stable security definer set search_path = pg_catalog as $$
  select institute_id from core.proposals where proposal_id = p_proposal_id
$$;

create function development.experiment_institute(p_experiment_id text) returns smallint
language sql stable security definer set search_path = pg_catalog as $$
  select p.institute_id from core.experiments e join core.proposals p using (proposal_id) where e.experiment_id = p_experiment_id
$$;

create function development.is_assigned_developer(p_experiment_id text) returns boolean
language sql stable security definer set search_path = pg_catalog as $$
  select exists (select 1 from development.developer_assignments
                  where experiment_id = p_experiment_id and developer_user_id = app.current_user_id() and assigned_to is null)
$$;

create function development.develops_in_proposal(p_proposal_id text) returns boolean
language sql stable security definer set search_path = pg_catalog as $$
  select exists (select 1 from development.developer_assignments a join core.experiments e using (experiment_id)
                  where e.proposal_id = p_proposal_id and a.developer_user_id = app.current_user_id() and a.assigned_to is null)
$$;

-- Whether Development Tracking is open to this person (Admins aside): the module is on,
-- and either no pilot is set or their institute is in it. Sign-in uses it before anyone
-- is signed in, so it runs with its owner's rights and reveals only this yes or no.
create function development.is_open_to(p_user_id uuid) returns boolean
language sql stable security definer set search_path = pg_catalog as $$
  select coalesce((select is_enabled from core.modules where module_code = 'development'), false)
     and (not exists (select 1 from development.pilot_institutes)
          or exists (select 1 from development.pilot_institutes pi join core.users u on u.institute_id = pi.institute_id
                      where u.user_id = p_user_id))
$$;

-- An Admin switches the module on or off, and sets the pilot institutes (empty: all).
create function development.set_release(p_enabled boolean, p_institute_ids smallint[]) returns void
language plpgsql security definer set search_path = pg_catalog as $$
begin
  if not app.has_role('admin', 'development') then
    perform development.fail('Only an Admin can release Development Tracking.', 'insufficient_privilege');
  end if;
  if p_enabled is null then
    perform development.fail('Choose on or off.');
  end if;
  if exists (select 1 from unnest(coalesce(p_institute_ids, '{}')) as x(id) where not exists (select 1 from core.institutes where institute_id = x.id)) then
    perform development.fail('Unknown institute in the pilot list.');
  end if;
  update core.modules set is_enabled = p_enabled where module_code = 'development';
  delete from development.pilot_institutes where institute_id <> all (coalesce(p_institute_ids, '{}'));
  insert into development.pilot_institutes (institute_id, added_by)
  select distinct x.id, app.current_user_id() from unnest(coalesce(p_institute_ids, '{}')) as x(id)
  on conflict (institute_id) do nothing;
end
$$;

-- The role the request acts in for Development Tracking, or null.
create function development.acting_role() returns text
language sql stable as $$
  select case when app.has_role('admin', 'development') then 'admin'
              when app.has_role('pic', 'development') then 'pic'
              when app.has_role('lab_developer', 'development') then 'lab_developer' end
$$;

-- True when the request may manage this proposal: an Admin for any, a PIC for their institute.
create function development.manages_proposal(p_proposal_id text) returns boolean
language sql stable as $$
  select app.has_role('admin', 'development')
      or (app.has_role('pic', 'development') and development.proposal_institute(p_proposal_id) = app.user_institute())
$$;

create function development.can_see_proposal(p_proposal_id text) returns boolean
language sql stable as $$
  select development.manages_proposal(p_proposal_id)
      or (app.has_role('lab_developer', 'development') and development.develops_in_proposal(p_proposal_id))
$$;

create function development.can_see_experiment(p_experiment_id text) returns boolean
language sql stable as $$
  select app.has_role('admin', 'development')
      or (app.has_role('pic', 'development') and development.experiment_institute(p_experiment_id) = app.user_institute())
      or (app.has_role('lab_developer', 'development') and development.is_assigned_developer(p_experiment_id))
$$;

-- A proposal may enter development when it was selected or an Admin granted an override.
create function development.is_eligible(p_proposal_id text) returns boolean
language sql stable security definer set search_path = pg_catalog as $$
  select exists (select 1 from review.selections where proposal_id = p_proposal_id and decision = 'selected')
      or exists (select 1 from development.eligibility_overrides where proposal_id = p_proposal_id and revoked_at is null)
$$;

create function development.fail(p_message text, p_code text default 'check_violation') returns void
language plpgsql as $$
begin
  raise exception using message = p_message, errcode = p_code;
end
$$;

-- ---- Workflow -----------------------------------------------------------------------

-- Moves one experiment to a new status, if the acting role may make that move,
-- and records it in the history. Dates are filled in automatically.
-- p_revision: the revision the user saw (null skips the check, for bulk updates).
create function development.set_status(
  p_experiment_id text, p_to_status text, p_remarks text default null,
  p_revision integer default null, p_hosted_url text default null, p_bulk_action_id bigint default null)
returns integer
language plpgsql security definer set search_path = pg_catalog as $$
declare
  v_role text := development.acting_role();
  v_progress development.experiment_progress;
  v_status development.statuses;
  v_remarks text := nullif(btrim(coalesce(p_remarks, '')), '');
begin
  if v_role is null or not development.can_see_experiment(p_experiment_id) then
    perform development.fail('You cannot change the status of ' || p_experiment_id || '.', 'insufficient_privilege');
  end if;
  select * into v_progress from development.experiment_progress where experiment_id = p_experiment_id for update;
  if not found then
    perform development.fail(p_experiment_id || ' has not entered development yet. Its plan must be approved first.');
  end if;
  if p_revision is not null and p_revision <> v_progress.revision then
    perform development.fail(p_experiment_id || ' was changed by someone else. Refresh and try again.', 'serialization_failure');
  end if;
  select * into v_status from development.statuses where status_code = p_to_status;
  if not found then
    perform development.fail('Unknown status ' || coalesce(p_to_status, '') || '.');
  end if;
  if not exists (select 1 from development.status_transitions
                  where from_status = v_progress.current_status and to_status = p_to_status and role_code = v_role) then
    perform development.fail(format('%s cannot be moved from %s to %s by a %s.', p_experiment_id,
      (select label from development.statuses where status_code = v_progress.current_status), v_status.label,
      case v_role when 'pic' then 'PIC' when 'lab_developer' then 'Lab Developer' else 'Admin' end));
  end if;
  if v_status.requires_reason and v_remarks is null then
    perform development.fail('Give a reason for moving ' || p_experiment_id || ' to ' || v_status.label || '.');
  end if;
  if p_to_status = 'hosted' and nullif(btrim(coalesce(p_hosted_url, '')), '') is null then
    perform development.fail('Give the hosted link for ' || p_experiment_id || '.');
  end if;
  update development.experiment_progress set
    current_status = p_to_status,
    status_changed_at = now(),
    actual_start_date = case when p_to_status = 'under_development' then coalesce(actual_start_date, current_date) else actual_start_date end,
    submitted_for_review_date = case when p_to_status = 'under_review' then current_date else submitted_for_review_date end,
    approved_date = case when p_to_status = 'approved' then current_date else approved_date end,
    hosted_date = case when p_to_status = 'hosted' then current_date else hosted_date end,
    hosted_url = case when p_to_status = 'hosted' then btrim(p_hosted_url) else hosted_url end,
    revision = revision + 1
  where experiment_id = p_experiment_id;
  insert into development.status_history (experiment_id, from_status, to_status, changed_by, changed_role, remarks, bulk_action_id)
  values (p_experiment_id, v_progress.current_status, p_to_status, app.current_user_id(), v_role, v_remarks, p_bulk_action_id);
  return v_progress.revision + 1;
end
$$;

-- Moves several experiments of one lab to the same status in one step. Either every
-- listed experiment moves or none does; the caller shows a preview first.
create function development.bulk_set_status(p_proposal_id text, p_experiment_ids text[], p_to_status text, p_remarks text default null)
returns bigint
language plpgsql security definer set search_path = pg_catalog as $$
declare
  v_bulk bigint;
  v_id text;
begin
  if coalesce(cardinality(p_experiment_ids), 0) = 0 then
    perform development.fail('Choose at least one experiment.');
  end if;
  if not development.manages_proposal(p_proposal_id) then
    perform development.fail('Only an Admin or the institute''s PIC can update a whole lab.', 'insufficient_privilege');
  end if;
  if exists (select 1 from unnest(p_experiment_ids) as x(id) left join core.experiments e on e.experiment_id = x.id
              where e.proposal_id is distinct from p_proposal_id) then
    perform development.fail('Every experiment must belong to ' || p_proposal_id || '.');
  end if;
  insert into development.bulk_actions (proposal_id, to_status, experiment_count, performed_by, remarks)
  values (p_proposal_id, p_to_status, cardinality(p_experiment_ids), app.current_user_id(), nullif(btrim(coalesce(p_remarks, '')), ''))
  returning bulk_action_id into v_bulk;
  foreach v_id in array p_experiment_ids loop
    perform development.set_status(v_id, p_to_status, p_remarks, null, null, v_bulk);
  end loop;
  return v_bulk;
end
$$;

-- Creates or replaces the lab's open plan (draft or returned) with these items:
-- [{"experimentId": "EXP-0001", "fy": "2026-27", "startDate": "2026-07-01", "reason": "…"}].
-- An experiment already planned in an approved plan can be planned again only when it
-- is Planned, Deferred or Shelved, and only with a reason; its earlier year is kept.
create function development.save_plan(p_proposal_id text, p_scope text, p_items jsonb, p_revision integer default null)
returns bigint
language plpgsql security definer set search_path = pg_catalog as $$
declare
  v_plan development.plans;
  v_item jsonb;
  v_exp text;
  v_status text;
  v_count integer;
begin
  if not development.manages_proposal(p_proposal_id) then
    perform development.fail('Only an Admin or the institute''s PIC can plan this lab.', 'insufficient_privilege');
  end if;
  if not development.is_eligible(p_proposal_id) then
    perform development.fail(p_proposal_id || ' was not selected. An Admin can allow it into development with a recorded reason.');
  end if;
  if p_scope not in ('whole_lab', 'partial') then
    perform development.fail('Choose whole lab or chosen experiments.');
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    perform development.fail('Choose at least one experiment.');
  end if;
  select * into v_plan from development.plans where proposal_id = p_proposal_id and status in ('draft', 'submitted', 'returned') for update;
  if found and v_plan.status = 'submitted' then
    perform development.fail('The plan for ' || p_proposal_id || ' is waiting for approval and cannot be changed now.');
  end if;
  if found and p_revision is not null and p_revision <> v_plan.revision then
    perform development.fail('The plan for ' || p_proposal_id || ' was changed by someone else. Refresh and try again.', 'serialization_failure');
  end if;
  if not found then
    insert into development.plans (proposal_id, scope, created_by) values (p_proposal_id, p_scope, app.current_user_id()) returning * into v_plan;
  else
    update development.plans set scope = p_scope, revision = revision + 1 where plan_id = v_plan.plan_id returning * into v_plan;
    delete from development.plan_items where plan_id = v_plan.plan_id;
  end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_exp := v_item ->> 'experimentId';
    if not exists (select 1 from core.experiments where experiment_id = v_exp and proposal_id = p_proposal_id and withdrawn_at is null) then
      perform development.fail(coalesce(v_exp, 'An experiment') || ' is not an active experiment of ' || p_proposal_id || '.');
    end if;
    if not exists (select 1 from development.financial_years where fy_code = v_item ->> 'fy' and is_open_for_planning) then
      perform development.fail('Financial year ' || coalesce(v_item ->> 'fy', '') || ' is not open for planning (' || v_exp || ').');
    end if;
    select current_status into v_status from development.experiment_progress where experiment_id = v_exp;
    if v_status is not null then
      if v_status not in ('planned', 'deferred', 'shelved') then
        perform development.fail(v_exp || ' is already in development and cannot be planned again.');
      end if;
      if btrim(coalesce(v_item ->> 'reason', '')) = '' then
        perform development.fail('Give a reason for planning ' || v_exp || ' again.');
      end if;
    end if;
    insert into development.plan_items (plan_id, experiment_id, planned_fy, planned_start_date, change_reason)
    values (v_plan.plan_id, v_exp, v_item ->> 'fy', nullif(v_item ->> 'startDate', '')::date, nullif(btrim(coalesce(v_item ->> 'reason', '')), ''));
  end loop;
  if p_scope = 'whole_lab' then
    select count(*) into v_count from core.experiments e
     where e.proposal_id = p_proposal_id and e.withdrawn_at is null
       and not exists (select 1 from development.plan_items i where i.plan_id = v_plan.plan_id and i.experiment_id = e.experiment_id)
       and not exists (select 1 from development.experiment_progress p where p.experiment_id = e.experiment_id
                        and p.current_status not in ('planned', 'deferred', 'shelved'));
    if v_count > 0 then
      perform development.fail('A whole-lab plan must include every active experiment that is not already in development (' || v_count || ' missing).');
    end if;
  end if;
  return v_plan.plan_id;
end
$$;

-- Puts an approved plan into effect: earlier plan lines for the same experiments are
-- marked as superseded, and each experiment enters (or returns to) Planned.
create function development.apply_plan(p_plan_id bigint) returns void
language plpgsql security definer set search_path = pg_catalog as $$
declare
  v_item development.plan_items;
  v_from text;
begin
  for v_item in select * from development.plan_items where plan_id = p_plan_id loop
    update development.plan_items old set superseded_by = v_item.plan_item_id
      from development.plans p
     where p.plan_id = old.plan_id and p.status = 'approved' and old.plan_id <> p_plan_id
       and old.experiment_id = v_item.experiment_id and old.superseded_by is null;
    select current_status into v_from from development.experiment_progress where experiment_id = v_item.experiment_id for update;
    if v_from is null then
      insert into development.experiment_progress (experiment_id, current_status) values (v_item.experiment_id, 'planned');
      insert into development.status_history (experiment_id, from_status, to_status, changed_by, changed_role, remarks)
      values (v_item.experiment_id, null, 'planned', app.current_user_id(), development.acting_role(), 'Planned for ' || v_item.planned_fy);
    elsif v_from in ('deferred', 'shelved') then
      update development.experiment_progress set current_status = 'planned', status_changed_at = now(), revision = revision + 1
       where experiment_id = v_item.experiment_id;
      insert into development.status_history (experiment_id, from_status, to_status, changed_by, changed_role, remarks)
      values (v_item.experiment_id, v_from, 'planned', app.current_user_id(), development.acting_role(),
              'Replanned for ' || v_item.planned_fy || coalesce(': ' || v_item.change_reason, ''));
    end if;
  end loop;
end
$$;

-- revoke all from public on the internal step: only the workflow functions call it.
revoke all on function development.apply_plan(bigint) from public;

-- Sends the open plan for approval. With approval switched off it takes effect at once.
create function development.submit_plan(p_plan_id bigint, p_revision integer default null) returns text
language plpgsql security definer set search_path = pg_catalog as $$
declare
  v_plan development.plans;
  v_auto boolean := not coalesce((select boolean_value from development.settings where setting_key = 'plan_approval_required'), true);
begin
  select * into v_plan from development.plans where plan_id = p_plan_id for update;
  if not found or not development.manages_proposal(v_plan.proposal_id) then
    perform development.fail('You cannot submit this plan.', 'insufficient_privilege');
  end if;
  if v_plan.status not in ('draft', 'returned') then
    perform development.fail('This plan has already been submitted.');
  end if;
  if p_revision is not null and p_revision <> v_plan.revision then
    perform development.fail('The plan was changed by someone else. Refresh and try again.', 'serialization_failure');
  end if;
  if not exists (select 1 from development.plan_items where plan_id = p_plan_id) then
    perform development.fail('Add at least one experiment before submitting.');
  end if;
  update development.plans set
    status = case when v_auto then 'approved' else 'submitted' end,
    submitted_by = app.current_user_id(), submitted_at = now(),
    reviewed_by = null, reviewed_at = case when v_auto then now() end, review_remarks = null,
    revision = revision + 1
  where plan_id = p_plan_id;
  if v_auto then
    perform development.apply_plan(p_plan_id);
    return 'approved';
  end if;
  return 'submitted';
end
$$;

-- An Admin approves a submitted plan or returns it to the PIC with remarks.
create function development.review_plan(p_plan_id bigint, p_approve boolean, p_remarks text default null, p_revision integer default null) returns text
language plpgsql security definer set search_path = pg_catalog as $$
declare
  v_plan development.plans;
begin
  if not app.has_role('admin', 'development') then
    perform development.fail('Only an Admin can approve or return a plan.', 'insufficient_privilege');
  end if;
  select * into v_plan from development.plans where plan_id = p_plan_id for update;
  if not found or v_plan.status <> 'submitted' then
    perform development.fail('Only a submitted plan can be approved or returned.');
  end if;
  if p_revision is not null and p_revision <> v_plan.revision then
    perform development.fail('The plan was changed by someone else. Refresh and try again.', 'serialization_failure');
  end if;
  if not p_approve and btrim(coalesce(p_remarks, '')) = '' then
    perform development.fail('Say why the plan is being returned.');
  end if;
  update development.plans set status = case when p_approve then 'approved' else 'returned' end,
    reviewed_by = app.current_user_id(), reviewed_at = now(), review_remarks = nullif(btrim(coalesce(p_remarks, '')), ''),
    revision = revision + 1
  where plan_id = p_plan_id;
  if p_approve then
    perform development.apply_plan(p_plan_id);
    return 'approved';
  end if;
  return 'returned';
end
$$;

-- Deletes a plan that was never submitted.
create function development.discard_plan(p_plan_id bigint) returns void
language plpgsql security definer set search_path = pg_catalog as $$
declare
  v_plan development.plans;
begin
  select * into v_plan from development.plans where plan_id = p_plan_id for update;
  if not found or not development.manages_proposal(v_plan.proposal_id) then
    perform development.fail('You cannot discard this plan.', 'insufficient_privilege');
  end if;
  if v_plan.status <> 'draft' then
    perform development.fail('Only a plan that was never submitted can be discarded.');
  end if;
  delete from development.plans where plan_id = p_plan_id;
end
$$;

-- Makes someone the experiment's developer (or, with null, ends the current
-- assignment). The earlier developer stays in the history.
create function development.assign_developer(p_experiment_id text, p_user_id uuid, p_team_name text default null) returns void
language plpgsql security definer set search_path = pg_catalog as $$
declare
  v_proposal text := (select proposal_id from core.experiments where experiment_id = p_experiment_id);
  v_current development.developer_assignments;
begin
  if v_proposal is null or not development.manages_proposal(v_proposal) then
    perform development.fail('Only an Admin or the institute''s PIC can assign developers.', 'insufficient_privilege');
  end if;
  if p_user_id is not null and not exists (
      select 1 from core.user_roles ur join core.users u using (user_id)
       where ur.user_id = p_user_id and u.status = 'active' and ur.role_code = 'lab_developer'
         and ur.module_code = 'development' and ur.revoked_at is null) then
    perform development.fail('That person is not an active Lab Developer.');
  end if;
  if p_user_id is not null and not app.has_role('admin', 'development')
     and (select institute_id from core.users where user_id = p_user_id) is distinct from development.proposal_institute(v_proposal) then
    perform development.fail('A PIC can assign only developers of their own institute.');
  end if;
  if p_user_id is not null and not exists (select 1 from development.experiment_progress where experiment_id = p_experiment_id) then
    perform development.fail(p_experiment_id || ' has not entered development yet. Its plan must be approved first.');
  end if;
  select * into v_current from development.developer_assignments where experiment_id = p_experiment_id and assigned_to is null for update;
  if found and v_current.developer_user_id = p_user_id and v_current.team_name is not distinct from nullif(btrim(coalesce(p_team_name, '')), '') then
    return;
  end if;
  if found then
    -- An assignment started and ended on the same day is kept, with both dates today.
    update development.developer_assignments set assigned_to = greatest(current_date, assigned_from) where assignment_id = v_current.assignment_id;
  end if;
  if p_user_id is not null then
    insert into development.developer_assignments (experiment_id, developer_user_id, team_name, assigned_by)
    values (p_experiment_id, p_user_id, nullif(btrim(coalesce(p_team_name, '')), ''), app.current_user_id());
  end if;
end
$$;

-- Gives someone Lab Developer access (decision 10): an Admin for any institute, a PIC
-- for their own. A new person is added as a user of that institute. Returns their user id.
create function development.add_developer(p_email text, p_full_name text, p_institute_id smallint default null) returns uuid
language plpgsql security definer set search_path = pg_catalog as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_name text := btrim(coalesce(p_full_name, ''));
  v_institute smallint;
  v_user core.users;
begin
  if app.has_role('admin', 'development') then
    v_institute := p_institute_id;
  elsif app.has_role('pic', 'development') then
    v_institute := app.user_institute();
  else
    perform development.fail('Only an Admin or a PIC can give Lab Developer access.', 'insufficient_privilege');
  end if;
  if v_institute is null or not exists (select 1 from core.institutes where institute_id = v_institute) then
    perform development.fail('Choose the developer''s institute.');
  end if;
  if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    perform development.fail('Enter a valid email address.');
  end if;
  select * into v_user from core.users where email = v_email for update;
  if found then
    if v_user.status <> 'active' then
      perform development.fail(v_user.full_name || ' was removed from the portal. Ask an Admin to restore them first.');
    end if;
    if v_user.institute_id is distinct from v_institute and not app.has_role('admin', 'development') then
      perform development.fail(v_user.full_name || ' belongs to another institute. Ask an Admin.');
    end if;
    if v_user.institute_id is null then
      update core.users set institute_id = v_institute where user_id = v_user.user_id;
    end if;
  else
    if v_name = '' then
      perform development.fail('Enter the developer''s name.');
    end if;
    -- Reviewers are matched by name in Proposal Review, so active names stay unique.
    if exists (select 1 from core.users where status = 'active' and lower(btrim(full_name)) = lower(v_name)) then
      perform development.fail('Another active user is already called ' || v_name || '. Add something to tell them apart.');
    end if;
    insert into core.users (email, full_name, institute_id) values (v_email, v_name, v_institute) returning * into v_user;
  end if;
  if not exists (select 1 from core.user_roles where user_id = v_user.user_id and role_code = 'lab_developer'
                  and module_code = 'development' and revoked_at is null) then
    insert into core.user_roles (user_id, role_code, module_code, institute_id, is_primary, granted_by)
    values (v_user.user_id, 'lab_developer', 'development', v_institute,
            not exists (select 1 from core.user_roles where user_id = v_user.user_id and revoked_at is null and is_primary),
            app.current_user_id());
  end if;
  return v_user.user_id;
end
$$;

-- Ends someone's Lab Developer access. Their experiments must be given to someone else first;
-- the history of what they developed stays.
create function development.remove_developer(p_user_id uuid) returns void
language plpgsql security definer set search_path = pg_catalog as $$
declare
  v_role core.user_roles;
  v_count integer;
begin
  select * into v_role from core.user_roles where user_id = p_user_id and role_code = 'lab_developer'
     and module_code = 'development' and revoked_at is null for update;
  if not found then
    perform development.fail('That person does not have Lab Developer access.');
  end if;
  if not (app.has_role('admin', 'development')
          or (app.has_role('pic', 'development') and (select institute_id from core.users where user_id = p_user_id) = app.user_institute())) then
    perform development.fail('Only an Admin or the institute''s PIC can remove a developer.', 'insufficient_privilege');
  end if;
  select count(*) into v_count from development.developer_assignments where developer_user_id = p_user_id and assigned_to is null;
  if v_count > 0 then
    perform development.fail(format('This developer is still assigned to %s experiment%s. Assign %s to someone else first.',
      v_count, case when v_count = 1 then '' else 's' end, case when v_count = 1 then 'it' else 'them' end));
  end if;
  update core.user_roles set revoked_at = now(), is_primary = false where user_role_id = v_role.user_role_id;
end
$$;

-- ---- Views --------------------------------------------------------------------------

-- The plan line in effect for each experiment: from its latest approved plan.
create view development.current_plan_items with (security_invoker = true) as
select i.*, p.proposal_id, p.reviewed_at as approved_at
  from development.plan_items i
  join development.plans p on p.plan_id = i.plan_id
 where p.status = 'approved' and i.superseded_by is null;

-- One row per experiment, with its plan, status and developer. A developer sees only
-- the experiments they are assigned to.
create view development.experiment_overview with (security_invoker = true) as
select e.experiment_id, e.proposal_id, e.title, e.display_order, e.withdrawn_at is not null as withdrawn,
       pr.lab_name, pr.set_code, i.code as institute, d.name as domain,
       ci.planned_fy, ci.planned_start_date,
       ep.current_status, s.label as status_label, ep.status_changed_at, ep.actual_start_date,
       ep.submitted_for_review_date, ep.approved_date, ep.hosted_date, ep.hosted_url, ep.revision,
       da.developer_user_id, u.full_name as developer_name, da.team_name
  from core.experiments e
  join core.proposals pr on pr.proposal_id = e.proposal_id
  join core.institutes i on i.institute_id = pr.institute_id
  join core.domains d on d.domain_id = pr.domain_id
  left join development.current_plan_items ci on ci.experiment_id = e.experiment_id
  left join development.experiment_progress ep on ep.experiment_id = e.experiment_id
  left join development.statuses s on s.status_code = ep.current_status
  left join development.developer_assignments da on da.experiment_id = e.experiment_id and da.assigned_to is null
  left join core.users u on u.user_id = da.developer_user_id
 where development.manages_proposal(e.proposal_id)
    or (app.has_role('lab_developer', 'development') and development.is_assigned_developer(e.experiment_id));

-- A lab's status, worked out from its experiments (decision 4):
--   none in development → Not Planned; all Planned → Planned;
--   all included Hosted → Hosted; some Hosted → Partially Hosted;
--   any other work under way → Under Development; all Deferred or Shelved → Deferred / Shelved.
-- "Included" means not Deferred or Shelved.
create view development.lab_progress with (security_invoker = true) as
with counts as (
  select pr.proposal_id,
         count(e.experiment_id) filter (where e.withdrawn_at is null) as experiments,
         count(ep.experiment_id) filter (where e.withdrawn_at is null) as in_development,
         count(*) filter (where e.withdrawn_at is null and ep.current_status = 'planned') as planned,
         count(*) filter (where e.withdrawn_at is null and ep.current_status in ('under_development', 'under_review', 'changes_required', 'approved')) as in_progress,
         count(*) filter (where e.withdrawn_at is null and ep.current_status = 'hosted') as hosted,
         count(*) filter (where e.withdrawn_at is null and ep.current_status = 'deferred') as deferred,
         count(*) filter (where e.withdrawn_at is null and ep.current_status = 'shelved') as shelved
    from core.proposals pr
    left join core.experiments e on e.proposal_id = pr.proposal_id
    left join development.experiment_progress ep on ep.experiment_id = e.experiment_id
   where development.can_see_proposal(pr.proposal_id)
   group by pr.proposal_id)
select c.*, development.is_eligible(c.proposal_id) as eligible,
       case
         when c.in_development = 0 then 'not_planned'
         when c.deferred + c.shelved = c.in_development then case when c.deferred > 0 then 'deferred' else 'shelved' end
         when c.hosted = c.in_development - c.deferred - c.shelved then 'hosted'
         when c.hosted > 0 then 'partially_hosted'
         when c.in_progress > 0 then 'under_development'
         else 'planned'
       end as lab_status
  from counts c;

-- ---- Access -------------------------------------------------------------------------

grant select on all tables in schema development to portal_app;
grant insert, update on development.financial_years, development.settings to portal_app;
grant insert, update on development.eligibility_overrides to portal_app;
grant execute on all functions in schema development to portal_app;
revoke execute on function development.apply_plan(bigint) from portal_app;

alter table development.statuses enable row level security;
alter table development.status_transitions enable row level security;
alter table development.financial_years enable row level security;
alter table development.settings enable row level security;
alter table development.eligibility_overrides enable row level security;
alter table development.plans enable row level security;
alter table development.plan_items enable row level security;
alter table development.developer_assignments enable row level security;
alter table development.experiment_progress enable row level security;
alter table development.bulk_actions enable row level security;
alter table development.status_history enable row level security;
alter table development.pilot_institutes enable row level security;

-- Reference data: any signed-in user reads it; Admins change years, overrides and settings.
create policy signed_in_read on development.statuses for select to portal_app using (app.is_signed_in());
create policy signed_in_read on development.status_transitions for select to portal_app using (app.is_signed_in());
create policy signed_in_read on development.financial_years for select to portal_app using (app.is_signed_in());
create policy signed_in_read on development.settings for select to portal_app using (app.is_signed_in());
create policy signed_in_read on development.pilot_institutes for select to portal_app using (app.is_signed_in());
create policy admin_insert on development.financial_years for insert to portal_app with check (app.has_role('admin', 'development'));
create policy admin_update on development.financial_years for update to portal_app using (app.has_role('admin', 'development'));
create policy admin_update on development.settings for update to portal_app using (app.has_role('admin', 'development'));

create policy scoped_read on development.eligibility_overrides for select to portal_app using (development.can_see_proposal(proposal_id));
create policy admin_insert on development.eligibility_overrides for insert to portal_app with check (app.has_role('admin', 'development'));
create policy admin_update on development.eligibility_overrides for update to portal_app using (app.has_role('admin', 'development'));

-- Workflow records: an Admin sees all, a PIC their institute's, a developer what they work on.
create policy scoped_read on development.plans for select to portal_app using (development.can_see_proposal(proposal_id));
create policy scoped_read on development.plan_items for select to portal_app using (development.can_see_experiment(experiment_id));
create policy scoped_read on development.developer_assignments for select to portal_app
  using (development.manages_proposal((select proposal_id from core.experiments x where x.experiment_id = developer_assignments.experiment_id))
         or developer_user_id = app.current_user_id());
create policy scoped_read on development.experiment_progress for select to portal_app using (development.can_see_experiment(experiment_id));
create policy scoped_read on development.bulk_actions for select to portal_app using (development.can_see_proposal(proposal_id));
create policy scoped_read on development.status_history for select to portal_app using (development.can_see_experiment(experiment_id));
