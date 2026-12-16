-- Development Tracking and Lab Review are no longer planned (decision of 16 December 2026).
-- The portal is Proposal Review only. This removes:
--   * the development schema: plans, developers, progress, status history, settings, pilot
--     institutes, and their access rules and workflow functions (all its data is deleted);
--   * every Development Tracking and Lab Review role held by a user (the PIC's second role,
--     Lab Developer access);
--   * the Development Tracking and Lab Review modules and the Lab Developer and Lab Reviewer roles.
-- People who had only Lab Developer access are marked inactive, so they no longer count as users.
-- Proposals, reviews, rankings, selections and experiments are not touched. The audit log keeps
-- the record of what was there.

drop schema if exists development cascade;

-- Who held only a Development Tracking or Lab Review role, before the roles go.
create temporary table removed_only on commit drop as
select distinct ur.user_id
  from core.user_roles ur
 where ur.revoked_at is null
   and (ur.module_code in ('development', 'lab_review') or ur.role_code in ('lab_developer', 'lab_reviewer'))
   and not exists (select 1 from core.user_roles other
                    where other.user_id = ur.user_id and other.revoked_at is null
                      and (other.module_code is null or other.module_code = 'review')
                      and other.role_code not in ('lab_developer', 'lab_reviewer'));

delete from core.user_roles
 where module_code in ('development', 'lab_review') or role_code in ('lab_developer', 'lab_reviewer');

update core.users set status = 'inactive', updated_at = now()
 where status = 'active' and user_id in (select user_id from removed_only);

-- Someone whose primary role was removed keeps one: their first remaining Proposal Review role.
update core.user_roles ur set is_primary = true
 where ur.user_role_id in (
   select distinct on (r.user_id) r.user_role_id
     from core.user_roles r
    where r.revoked_at is null
      and not exists (select 1 from core.user_roles p where p.user_id = r.user_id and p.revoked_at is null and p.is_primary)
    order by r.user_id, case r.role_code when 'admin' then 1 when 'pic' then 2 when 'ldc' then 3 else 4 end, r.user_role_id);

delete from core.role_modules where module_code in ('development', 'lab_review') or role_code in ('lab_developer', 'lab_reviewer');
delete from core.modules where module_code in ('development', 'lab_review');
delete from core.roles where role_code in ('lab_developer', 'lab_reviewer');
