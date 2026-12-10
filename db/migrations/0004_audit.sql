-- Append-only change log, written by triggers on every core and review table.

create table audit.audit_log (
  event_id      bigint generated always as identity primary key,
  occurred_at   timestamptz not null default now(),
  actor_user_id uuid,
  actor_role    text,
  request_id    text,
  table_schema  text not null,
  table_name    text not null,
  action        text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  entity_id     text,
  before        jsonb,
  after         jsonb
);

create index audit_log_entity_idx on audit.audit_log (table_schema, table_name, entity_id);
create index audit_log_time_idx on audit.audit_log (occurred_at);

-- Runs with its owner's rights, so the portal can write the log without being
-- able to read, change or delete it. The first trigger argument names the key column.
create function audit.log_change() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
declare
  row_data jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  insert into audit.audit_log
    (actor_user_id, actor_role, request_id, table_schema, table_name, action, entity_id, before, after)
  values (
    nullif(current_setting('app.user_id', true), '')::uuid,
    nullif(current_setting('app.active_role', true), ''),
    nullif(current_setting('app.request_id', true), ''),
    tg_table_schema, tg_table_name, tg_op,
    row_data ->> tg_argv[0],
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return null;
end
$$;

revoke all on function audit.log_change() from public;

create trigger institutes_audit after insert or update or delete on core.institutes for each row execute function audit.log_change('institute_id');
create trigger domains_audit after insert or update or delete on core.domains for each row execute function audit.log_change('domain_id');
create trigger modules_audit after insert or update or delete on core.modules for each row execute function audit.log_change('module_code');
create trigger roles_audit after insert or update or delete on core.roles for each row execute function audit.log_change('role_code');
create trigger role_modules_audit after insert or update or delete on core.role_modules for each row execute function audit.log_change('role_code');
create trigger users_audit after insert or update or delete on core.users for each row execute function audit.log_change('user_id');
create trigger user_roles_audit after insert or update or delete on core.user_roles for each row execute function audit.log_change('user_role_id');
create trigger proposals_audit after insert or update or delete on core.proposals for each row execute function audit.log_change('proposal_id');
create trigger proposal_people_audit after insert or update or delete on core.proposal_people for each row execute function audit.log_change('person_id');
create trigger experiments_audit after insert or update or delete on core.experiments for each row execute function audit.log_change('experiment_id');
create trigger assignments_audit after insert or update or delete on review.assignments for each row execute function audit.log_change('assignment_id');
create trigger review_criteria_audit after insert or update or delete on review.review_criteria for each row execute function audit.log_change('criterion_code');
create trigger reviews_audit after insert or update or delete on review.reviews for each row execute function audit.log_change('review_id');
create trigger review_ratings_audit after insert or update or delete on review.review_ratings for each row execute function audit.log_change('review_id');
create trigger drafts_audit after insert or update or delete on review.drafts for each row execute function audit.log_change('draft_id');
create trigger rankings_audit after insert or update or delete on review.rankings for each row execute function audit.log_change('review_id');
create trigger selections_audit after insert or update or delete on review.selections for each row execute function audit.log_change('proposal_id');
create trigger review_shares_audit after insert or update or delete on review.review_shares for each row execute function audit.log_change('review_id');
