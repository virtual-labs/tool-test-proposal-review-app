-- Proposal Review module.

-- Who reviews which proposal. Replaces the name columns Assigned LDC,
-- Second LDC Reviewer and Assistant Reviewer with links to users.
create table review.assignments (
  assignment_id   bigint generated always as identity primary key,
  proposal_id     text not null references core.proposals,
  user_id         uuid not null references core.users,
  assignment_role text not null check (assignment_role in ('ldc', 'second_ldc', 'assistant')),
  assigned_by     uuid references core.users,
  assigned_at     timestamptz not null default now(),
  constraint assignments_one_per_role unique (proposal_id, assignment_role)
);

create index assignments_user_idx on review.assignments (user_id);

-- Review form version 2: eight criteria on a 1-6 scale; the first seven make the 42-point score.
create table review.review_criteria (
  criterion_code      text primary key,
  form_version        smallint not null,
  label               text not null,
  question            text not null,
  scale_max           smallint not null check (scale_max > 0),
  counts_toward_score boolean not null,
  display_order       smallint not null,
  constraint review_criteria_order_key unique (form_version, display_order)
);

insert into review.review_criteria
  (criterion_code, form_version, label, question, scale_max, counts_toward_score, display_order) values
  ('clarity',            2, 'Clarity of the Proposal',     'How clearly is the purpose of the proposed lab explained?',                     6, true,  1),
  ('academic_relevance', 2, 'Academic Relevance',          'How relevant is the proposed lab to the intended subject or course area?',      6, true,  2),
  ('pedagogical_need',   2, 'Pedagogical Value',           'How well does the proposed lab address a teaching-learning need?',              6, true,  3),
  ('quality',            2, 'Quality of the Proposed Lab', 'How would you rate the overall quality of the proposed lab?',                   6, true,  4),
  ('experiment_design',  2, 'Experiment Design',           'How well are the proposed experiments designed to support learning?',           6, true,  5),
  ('job_relevance',      2, 'Job Relevance',               'How relevant is the proposed lab to current or emerging job roles?',            6, true,  6),
  ('user_experience',    2, 'Student Experience',          'How would you rate the overall student experience of the proposed lab?',        6, true,  7),
  ('overall_rating',     2, 'Overall Rating',              'Considering the proposal as a whole, how would you rate it?',                   6, false, 8);

-- Final reviews: one per proposal, never edited or deleted after submission.
create table review.reviews (
  review_id         uuid primary key,
  proposal_id       text not null unique references core.proposals,
  reviewer_user_id  uuid not null references core.users,
  reviewer_role     text not null check (reviewer_role in ('ldc', 'admin')),
  assistant_user_id uuid references core.users,
  submitted_at      timestamptz not null,
  form_version      smallint not null default 2 check (form_version = 2),
  rating_max        smallint not null default 6 check (rating_max = 6),
  comments          text not null default '' check (length(comments) <= 10000),
  created_at        timestamptz not null default now()
);

create index reviews_reviewer_idx on review.reviews (reviewer_user_id);

create table review.review_ratings (
  review_id      uuid not null references review.reviews,
  criterion_code text not null references review.review_criteria,
  score          smallint not null check (score between 1 and 6),
  primary key (review_id, criterion_code)
);

-- Working drafts. Only one open LDC draft (the claim) may exist per proposal,
-- and each assistant has at most one draft per proposal.
create table review.drafts (
  draft_id        uuid primary key default gen_random_uuid(),
  proposal_id     text not null references core.proposals,
  author_user_id  uuid not null references core.users,
  author_role     text not null check (author_role in ('ldc', 'admin', 'assistant_reviewer')),
  answers         jsonb not null default '{}' check (jsonb_typeof(answers) = 'object'),
  status          text not null check (status in ('draft', 'assistant_draft', 'submitted_to_ldc', 'submitted', 'closed')),
  review_id       uuid references review.reviews,
  handed_off_from uuid references review.drafts,
  revision        uuid not null default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint drafts_assistant_status check (
    (author_role = 'assistant_reviewer') = (status in ('assistant_draft', 'submitted_to_ldc')))
);

create unique index drafts_one_open_claim on review.drafts (proposal_id) where status = 'draft';
create unique index drafts_one_assistant_draft on review.drafts (proposal_id, author_user_id)
  where author_role = 'assistant_reviewer';
create index drafts_author_idx on review.drafts (author_user_id);

-- Each reviewer ranks their own reviews within their domain, separately for Set A and Set B.
create table review.rankings (
  review_id        uuid primary key references review.reviews,
  reviewer_user_id uuid not null references core.users,
  domain_id        smallint not null references core.domains,
  set_code         char(1) not null check (set_code in ('A', 'B')),
  rank             integer check (rank >= 1),
  justification    text not null default '' check (length(justification) <= 10000),
  order_mode       text check (order_mode in ('manual', 'auto')),
  ranked_at        timestamptz,
  revision         uuid not null default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  -- Checked at commit, so two proposals can swap ranks inside one transaction.
  constraint rankings_unique_rank unique (reviewer_user_id, domain_id, set_code, rank) deferrable initially deferred
);

create function review.check_ranking_matches_review() returns trigger
language plpgsql as $$
declare
  expected record;
begin
  select r.reviewer_user_id, p.domain_id, p.set_code
    into expected
    from review.reviews r
    join core.proposals p on p.proposal_id = r.proposal_id
   where r.review_id = new.review_id;
  if expected.reviewer_user_id is distinct from new.reviewer_user_id
     or expected.domain_id is distinct from new.domain_id
     or expected.set_code is distinct from new.set_code then
    raise exception 'A ranking must match its review''s reviewer, domain and set.';
  end if;
  return new;
end
$$;

create trigger rankings_match_review before insert or update on review.rankings
  for each row execute function review.check_ranking_matches_review();

-- The proposal's selection decision. An empty decision means pending.
create table review.selections (
  proposal_id text primary key references core.proposals,
  decision    text check (decision in ('selected', 'on_hold', 'not_selected')),
  remarks     text not null default '' check (length(remarks) <= 10000),
  decided_by  uuid references core.users,
  decided_at  timestamptz,
  revision    uuid not null default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Read-only sharing of a final review with LDCs of the same domain.
-- A share is active while revoked_at is empty.
create table review.review_shares (
  review_id        uuid primary key references review.reviews,
  shared_domain_id smallint not null references core.domains,
  shared_by        uuid not null references core.users,
  shared_at        timestamptz not null default now(),
  revoked_at       timestamptz,
  revision         uuid not null default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create trigger drafts_touch before update on review.drafts for each row execute function app.touch_updated_at();
create trigger rankings_touch before update on review.rankings for each row execute function app.touch_updated_at();
create trigger selections_touch before update on review.selections for each row execute function app.touch_updated_at();
create trigger review_shares_touch before update on review.review_shares for each row execute function app.touch_updated_at();
