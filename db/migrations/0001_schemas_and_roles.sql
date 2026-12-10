-- Schemas and the login role the running portal uses.
-- core: shared data; review: Proposal Review; audit: change log; app: helper functions.

create schema if not exists app;
create schema if not exists core;
create schema if not exists review;
create schema if not exists audit;

-- The running app connects as portal_app. It does not own any table, so row-level
-- security always applies to it. Its password is set separately (db/README.md)
-- and is never stored in Git.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'portal_app') then
    create role portal_app login noinherit;
  end if;
end
$$;

revoke all on schema app, core, review, audit from public;

-- Keeps updated_at current on every table that has it.
create or replace function app.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end
$$;
