-- Shared data used by every module: reference lists, users and roles,
-- proposals (the Proposal ID is the lab's ID), proposers and experiments.

create table core.institutes (
  institute_id smallint generated always as identity primary key,
  code         text not null unique check (code = btrim(code) and code <> ''),
  full_name    text not null check (btrim(full_name) <> ''),
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table core.domains (
  domain_id  smallint generated always as identity primary key,
  name       text not null unique check (name = btrim(name) and name <> ''),
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table core.modules (
  module_code text primary key,
  name        text not null,
  is_enabled  boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

insert into core.modules (module_code, name, is_enabled) values
  ('review',      'Proposal Review',      true),
  ('development', 'Development Tracking', false),
  ('lab_review',  'Lab Review',           false);

create table core.roles (
  role_code  text primary key,
  name       text not null unique,
  scope      text not null check (scope in ('global', 'institute', 'domain', 'own')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into core.roles (role_code, name, scope) values
  ('admin',              'Admin',              'global'),
  ('pic',                'PIC',                'institute'),
  ('ldc',                'LDC',                'domain'),
  ('assistant_reviewer', 'Assistant Reviewer', 'own'),
  ('lab_developer',      'Lab Developer',      'own'),
  ('lab_reviewer',       'Lab Reviewer',       'own');

-- Which modules each role belongs to.
create table core.role_modules (
  role_code   text not null references core.roles,
  module_code text not null references core.modules,
  primary key (role_code, module_code)
);

insert into core.role_modules (role_code, module_code) values
  ('admin', 'review'), ('admin', 'development'), ('admin', 'lab_review'),
  ('pic', 'review'), ('pic', 'development'),
  ('ldc', 'review'),
  ('assistant_reviewer', 'review'),
  ('lab_developer', 'development'),
  ('lab_reviewer', 'lab_review');

create table core.users (
  user_id      uuid primary key default gen_random_uuid(),
  email        text not null unique check (email = lower(btrim(email)) and email like '%_@_%._%'),
  full_name    text not null check (btrim(full_name) <> ''),
  institute_id smallint references core.institutes,
  domain_id    smallint references core.domains,
  status       text not null default 'active' check (status in ('active', 'inactive')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Roles are granted per module. An Admin row with no module covers every module.
create table core.user_roles (
  user_role_id bigint generated always as identity primary key,
  user_id      uuid not null references core.users,
  role_code    text not null references core.roles,
  module_code  text references core.modules,
  institute_id smallint references core.institutes,
  domain_id    smallint references core.domains,
  is_primary   boolean not null default false,
  granted_by   uuid references core.users,
  granted_at   timestamptz not null default now(),
  revoked_at   timestamptz,
  constraint user_roles_module_fits_role foreign key (role_code, module_code) references core.role_modules,
  constraint user_roles_module_required check (module_code is not null or role_code = 'admin'),
  constraint user_roles_revoked_after_granted check (revoked_at is null or revoked_at >= granted_at)
);

create unique index user_roles_active_key
  on core.user_roles (user_id, role_code, coalesce(module_code, '*')) where revoked_at is null;
create unique index user_roles_one_primary
  on core.user_roles (user_id) where is_primary and revoked_at is null;

create table core.proposals (
  proposal_id               text primary key check (proposal_id ~ '^[AB]_[A-Za-z0-9]+$'),
  set_code                  char(1) generated always as (left(proposal_id, 1)) stored,
  institute_id              smallint not null references core.institutes,
  domain_id                 smallint not null references core.domains,
  lab_name                  text not null check (btrim(lab_name) <> ''),
  declared_experiment_count integer check (declared_experiment_count >= 0),
  proposal_link             text check (proposal_link ~* '^https?://'),
  existing_lab_link_1       text check (existing_lab_link_1 ~* '^https?://'),
  existing_lab_link_2       text check (existing_lab_link_2 ~* '^https?://'),
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now()
);

create index proposals_institute_idx on core.proposals (institute_id);
create index proposals_domain_idx on core.proposals (domain_id);

create table core.proposal_people (
  person_id     bigint generated always as identity primary key,
  proposal_id   text not null references core.proposals,
  full_name     text not null check (btrim(full_name) <> ''),
  email         text check (email = lower(btrim(email))),
  phone         text,
  person_role   text not null default 'proposer' check (person_role in ('proposer', 'author', 'coordinator')),
  display_order smallint not null check (display_order > 0),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint proposal_people_order_key unique (proposal_id, person_role, display_order)
);

-- Permanent experiment IDs: EXP-0001 onward, never reused. Past EXP-9999 they grow
-- to five digits rather than being cut short.
create sequence core.experiment_number;

create function core.next_experiment_id() returns text
language plpgsql as $$
declare
  n bigint := nextval('core.experiment_number');
begin
  return 'EXP-' || lpad(n::text, greatest(4, length(n::text)), '0');
end
$$;

create table core.experiments (
  experiment_id text primary key default core.next_experiment_id() check (experiment_id ~ '^EXP-[0-9]{4,}$'),
  proposal_id   text not null references core.proposals,
  title         text not null check (btrim(title) <> ''),
  description   text,
  display_order smallint not null check (display_order > 0),
  origin        text not null default 'proposal' check (origin in ('proposal', 'added')),
  withdrawn_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint experiments_order_key unique (proposal_id, display_order) deferrable initially immediate
);

create trigger institutes_touch before update on core.institutes for each row execute function app.touch_updated_at();
create trigger domains_touch before update on core.domains for each row execute function app.touch_updated_at();
create trigger modules_touch before update on core.modules for each row execute function app.touch_updated_at();
create trigger roles_touch before update on core.roles for each row execute function app.touch_updated_at();
create trigger users_touch before update on core.users for each row execute function app.touch_updated_at();
create trigger proposals_touch before update on core.proposals for each row execute function app.touch_updated_at();
create trigger proposal_people_touch before update on core.proposal_people for each row execute function app.touch_updated_at();
create trigger experiments_touch before update on core.experiments for each row execute function app.touch_updated_at();
