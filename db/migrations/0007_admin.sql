-- Admin manages people, roles, proposal assignments and experiment lists from the portal.
-- Only a request acting as an active Admin may write these tables; every change lands in the
-- audit log through the triggers from 0004. Nobody is ever deleted: a removed user is set to
-- inactive and a withdrawn role or experiment keeps its row with a date.

grant insert, update on core.users to portal_app;
grant insert, update on core.user_roles to portal_app;
grant insert, update, delete on review.assignments to portal_app;
grant insert, update on core.experiments to portal_app;
grant usage on sequence core.experiment_number to portal_app;

create policy admin_insert on core.users for insert to portal_app with check (app.has_role('admin'));
create policy admin_update on core.users for update to portal_app using (app.has_role('admin')) with check (app.has_role('admin'));

create policy admin_insert on core.user_roles for insert to portal_app with check (app.has_role('admin'));
create policy admin_update on core.user_roles for update to portal_app using (app.has_role('admin')) with check (app.has_role('admin'));

create policy admin_insert on review.assignments for insert to portal_app with check (app.has_role('admin'));
create policy admin_update on review.assignments for update to portal_app using (app.has_role('admin')) with check (app.has_role('admin'));
create policy admin_delete on review.assignments for delete to portal_app using (app.has_role('admin'));

create policy admin_insert on core.experiments for insert to portal_app with check (app.has_role('admin'));
create policy admin_update on core.experiments for update to portal_app using (app.has_role('admin')) with check (app.has_role('admin'));

-- Assignments made through the portal must name someone who can do the job, and stop once the
-- proposal has its final review. (The import, which runs without a portal user, is not checked.)
create function review.check_assignment() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
declare
  v_proposal text := coalesce(new.proposal_id, old.proposal_id);
  v_role text;
begin
  if app.current_user_id() is null then
    return coalesce(new, old);
  end if;
  if exists (select 1 from review.reviews r where r.proposal_id = v_proposal) then
    raise exception 'Proposal % already has a final review; its assignments cannot change.', v_proposal
      using errcode = 'check_violation';
  end if;
  if tg_op <> 'DELETE' then
    v_role := case new.assignment_role when 'assistant' then 'assistant_reviewer' else 'ldc' end;
    if not exists (
      select 1 from core.user_roles ur join core.users u on u.user_id = ur.user_id
       where ur.user_id = new.user_id and u.status = 'active' and ur.revoked_at is null
         and ur.role_code = v_role and ur.module_code = 'review') then
      raise exception 'The person assigned as % is not an active %.', new.assignment_role, v_role
        using errcode = 'check_violation';
    end if;
  end if;
  return coalesce(new, old);
end
$$;

create trigger assignments_check
  before insert or update or delete on review.assignments
  for each row execute function review.check_assignment();
