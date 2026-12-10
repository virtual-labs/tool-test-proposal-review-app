-- Access rules for the portal_app login.
--
-- At the start of every request the backend runs, inside the request's transaction:
--   select set_config('app.user_id', '<user uuid>', true),
--          set_config('app.active_role', '<role code>', true),
--          set_config('app.request_id', '<request id>', true);
-- The helper functions below read those settings and check them against core.user_roles.
--
-- Proposal Review reads: any signed-in user with a valid active role may read the
-- review tables, because the existing dashboards count across a whole domain or
-- institute; the backend narrows what each role sees, as it does today.
-- Proposal Review writes: each row can be written only by its owner (see policies).

-- Identity of the current request -------------------------------------------

create function app.current_user_id() returns uuid
language sql stable as $$
  select nullif(current_setting('app.user_id', true), '')::uuid
$$;

create function app.active_role() returns text
language sql stable as $$
  select nullif(current_setting('app.active_role', true), '')
$$;

-- True when the current user is active and holds this role (optionally in a module).
create function app.holds_role(p_role text, p_module text default null) returns boolean
language sql stable security definer set search_path = pg_catalog as $$
  select exists (
    select 1
      from core.user_roles ur
      join core.users u on u.user_id = ur.user_id
     where ur.user_id = app.current_user_id()
       and u.status = 'active'
       and ur.role_code = p_role
       and ur.revoked_at is null
       and (p_module is null or ur.module_code is null or ur.module_code = p_module))
$$;

-- True when the request is acting in this role right now.
create function app.has_role(p_role text, p_module text default null) returns boolean
language sql stable as $$
  select coalesce(app.active_role() = p_role, false) and app.holds_role(p_role, p_module)
$$;

create function app.is_signed_in() returns boolean
language sql stable as $$
  select app.active_role() is not null and app.holds_role(app.active_role())
$$;

create function app.user_institute() returns smallint
language sql stable security definer set search_path = pg_catalog as $$
  select institute_id from core.users where user_id = app.current_user_id()
$$;

create function app.user_domain() returns smallint
language sql stable security definer set search_path = pg_catalog as $$
  select domain_id from core.users where user_id = app.current_user_id()
$$;

create function app.authored_review(p_review_id uuid) returns boolean
language sql stable security definer set search_path = pg_catalog as $$
  select exists (select 1 from review.reviews
                  where review_id = p_review_id and reviewer_user_id = app.current_user_id())
$$;

create function app.authored_proposal_review(p_proposal_id text) returns boolean
language sql stable security definer set search_path = pg_catalog as $$
  select exists (select 1 from review.reviews
                  where proposal_id = p_proposal_id and reviewer_user_id = app.current_user_id())
$$;

create function app.authored_draft(p_draft_id uuid) returns boolean
language sql stable security definer set search_path = pg_catalog as $$
  select exists (select 1 from review.drafts
                  where draft_id = p_draft_id and author_user_id = app.current_user_id())
$$;

-- Sign-in lookup, used before any identity is set: returns an active user and
-- their active role codes, or no row.
create function app.login_user(p_email text)
returns table (user_id uuid, email text, full_name text, roles text[], primary_role text)
language sql stable security definer set search_path = pg_catalog as $$
  select u.user_id, u.email, u.full_name,
         array_agg(distinct ur.role_code order by ur.role_code),
         max(ur.role_code) filter (where ur.is_primary)
    from core.users u
    join core.user_roles ur on ur.user_id = u.user_id and ur.revoked_at is null
   where u.email = lower(btrim(p_email))
     and u.status = 'active'
   group by u.user_id, u.email, u.full_name
$$;

revoke all on all functions in schema app from public;
grant execute on all functions in schema app to portal_app;

-- Privileges: read everything the app needs; write only what the app writes today -------

grant usage on schema app, core, review, audit to portal_app;
grant select on all tables in schema core to portal_app;
grant select on all tables in schema review to portal_app;
grant insert, update on review.drafts, review.rankings, review.selections, review.review_shares to portal_app;
grant insert on review.reviews, review.review_ratings to portal_app;
grant select on audit.audit_log to portal_app;

-- Supabase's API roles get nothing here (the Data API is also switched off).
do $$
declare
  api_role text;
begin
  foreach api_role in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then
      execute format('revoke all on all tables in schema core, review, audit from %I', api_role);
      execute format('revoke all on schema app, core, review, audit from %I', api_role);
    end if;
  end loop;
end
$$;

-- Row-level security -----------------------------------------------------------------

alter table core.institutes enable row level security;
alter table core.domains enable row level security;
alter table core.modules enable row level security;
alter table core.roles enable row level security;
alter table core.role_modules enable row level security;
alter table core.users enable row level security;
alter table core.user_roles enable row level security;
alter table core.proposals enable row level security;
alter table core.proposal_people enable row level security;
alter table core.experiments enable row level security;
alter table review.assignments enable row level security;
alter table review.review_criteria enable row level security;
alter table review.reviews enable row level security;
alter table review.review_ratings enable row level security;
alter table review.drafts enable row level security;
alter table review.rankings enable row level security;
alter table review.selections enable row level security;
alter table review.review_shares enable row level security;
alter table audit.audit_log enable row level security;

-- Reads: signed-in users only.
create policy signed_in_read on core.institutes for select to portal_app using (app.is_signed_in());
create policy signed_in_read on core.domains for select to portal_app using (app.is_signed_in());
create policy signed_in_read on core.modules for select to portal_app using (app.is_signed_in());
create policy signed_in_read on core.roles for select to portal_app using (app.is_signed_in());
create policy signed_in_read on core.role_modules for select to portal_app using (app.is_signed_in());
create policy signed_in_read on core.users for select to portal_app using (app.is_signed_in());
create policy signed_in_read on core.user_roles for select to portal_app using (app.is_signed_in());
create policy signed_in_read on core.proposals for select to portal_app using (app.is_signed_in());
create policy signed_in_read on core.proposal_people for select to portal_app using (app.is_signed_in());
create policy signed_in_read on core.experiments for select to portal_app using (app.is_signed_in());
create policy signed_in_read on review.assignments for select to portal_app using (app.is_signed_in());
create policy signed_in_read on review.review_criteria for select to portal_app using (app.is_signed_in());
create policy signed_in_read on review.reviews for select to portal_app using (app.is_signed_in());
create policy signed_in_read on review.review_ratings for select to portal_app using (app.is_signed_in());
create policy signed_in_read on review.drafts for select to portal_app using (app.is_signed_in());
create policy signed_in_read on review.rankings for select to portal_app using (app.is_signed_in());
create policy signed_in_read on review.selections for select to portal_app using (app.is_signed_in());
create policy signed_in_read on review.review_shares for select to portal_app using (app.is_signed_in());

-- The change log is readable by Admins only.
create policy admin_read on audit.audit_log for select to portal_app using (app.has_role('admin'));

-- Drafts: authors write their own. An assistant's hand-off creates the LDC's draft from
-- the assistant's own draft. The final review's author closes the proposal's open drafts.
create policy own_insert on review.drafts for insert to portal_app
  with check (app.is_signed_in() and (
    author_user_id = app.current_user_id()
    or (handed_off_from is not null and app.authored_draft(handed_off_from))));
create policy own_update on review.drafts for update to portal_app
  using (app.is_signed_in() and (author_user_id = app.current_user_id() or app.authored_proposal_review(proposal_id)))
  with check (app.is_signed_in() and (author_user_id = app.current_user_id() or app.authored_proposal_review(proposal_id)));

-- Final reviews and their ratings: written once, by the reviewer.
create policy own_insert on review.reviews for insert to portal_app
  with check (app.is_signed_in() and reviewer_user_id = app.current_user_id()
              and app.active_role() in ('ldc', 'admin'));
create policy own_insert on review.review_ratings for insert to portal_app
  with check (app.is_signed_in() and app.authored_review(review_id));

-- Rankings: each reviewer's own.
create policy own_insert on review.rankings for insert to portal_app
  with check (app.has_role('ldc') and reviewer_user_id = app.current_user_id());
create policy own_update on review.rankings for update to portal_app
  using (app.has_role('ldc') and reviewer_user_id = app.current_user_id())
  with check (app.has_role('ldc') and reviewer_user_id = app.current_user_id());

-- Selections: set by the author of the proposal's final review.
create policy own_insert on review.selections for insert to portal_app
  with check (app.has_role('ldc') and app.authored_proposal_review(proposal_id));
create policy own_update on review.selections for update to portal_app
  using (app.has_role('ldc') and app.authored_proposal_review(proposal_id))
  with check (app.has_role('ldc') and app.authored_proposal_review(proposal_id));

-- Sharing: set by the author of the review.
create policy own_insert on review.review_shares for insert to portal_app
  with check (app.has_role('ldc') and app.authored_review(review_id) and shared_by = app.current_user_id());
create policy own_update on review.review_shares for update to portal_app
  using (app.has_role('ldc') and app.authored_review(review_id))
  with check (app.has_role('ldc') and app.authored_review(review_id) and shared_by = app.current_user_id());
