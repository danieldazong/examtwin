-- PROMPT 019: tables for synced user data.
--
-- Access rules (RLS, grants, triggers) are in the next migration. Row Level Security is already
-- switched on here, so no table exists without it: with no policy, every row is hidden.
--
-- The limits match the app's zod rules (src/config/schemas/common.ts and question.ts):
--   slug (exam and field ids):  ^[a-z0-9]+(?:[-_][a-z0-9]+)*$, here also at most 64 characters
--   content id:                 ^[A-Z0-9][A-Z0-9_-]{0,63}$, starting with the exam id (D22)
-- Time limits use now(): a phone clock may run ahead, but by no more than one day.
-- No table holds question text, names or email addresses.

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  field_id text not null,
  current_exam_id text,
  exam_date date,
  revision bigint not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_field_id_check
    check (char_length(field_id) <= 64 and field_id ~ '^[a-z0-9]+(?:[-_][a-z0-9]+)*$'),
  constraint profiles_current_exam_id_check
    check (
      char_length(current_exam_id) <= 64
      and current_exam_id ~ '^[a-z0-9]+(?:[-_][a-z0-9]+)*$'
    ),
  constraint profiles_exam_date_check check (isfinite(exam_date)),
  constraint profiles_revision_check check (revision >= 1),
  constraint profiles_created_at_check check (created_at <= now() + interval '1 day'),
  constraint profiles_updated_at_check check (updated_at <= now() + interval '1 day')
);

create table public.attempts (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  exam_id text not null,
  form_id text not null,
  simulation_number integer not null,
  status text not null,
  started_at timestamptz not null,
  submitted_at timestamptz,
  answers jsonb not null default '[]'::jsonb,
  current_position integer,
  result jsonb,
  revision bigint not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint attempts_exam_id_check
    check (char_length(exam_id) <= 64 and exam_id ~ '^[a-z0-9]+(?:[-_][a-z0-9]+)*$'),
  constraint attempts_form_id_check
    check (
      form_id ~ '^[A-Z0-9][A-Z0-9_-]{0,63}$'
      and starts_with(form_id, upper(exam_id) || '-')
      and char_length(form_id) > char_length(exam_id) + 1
    ),
  constraint attempts_simulation_number_check check (simulation_number >= 1),
  constraint attempts_status_check
    check (status in ('in_progress', 'submitted', 'expired_submitted', 'abandoned')),
  constraint attempts_current_position_check check (current_position >= 1),
  constraint attempts_answers_type_check check (jsonb_typeof(answers) = 'array'),
  constraint attempts_answers_size_check check (octet_length(answers::text) <= 262144),
  constraint attempts_result_type_check check (jsonb_typeof(result) = 'object'),
  constraint attempts_result_size_check check (octet_length(result::text) <= 262144),
  constraint attempts_revision_check check (revision >= 1),
  constraint attempts_started_at_check check (started_at <= now() + interval '1 day'),
  constraint attempts_submitted_at_check check (submitted_at <= now() + interval '1 day'),
  constraint attempts_created_at_check check (created_at <= now() + interval '1 day'),
  constraint attempts_updated_at_check check (updated_at <= now() + interval '1 day')
);

create index attempts_user_started_idx on public.attempts (user_id, started_at);

create table public.practice_answers (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  exam_id text not null,
  question_id text not null,
  selected_option text not null,
  correct boolean not null,
  answered_at timestamptz not null,
  source text not null,
  constraint practice_answers_exam_id_check
    check (char_length(exam_id) <= 64 and exam_id ~ '^[a-z0-9]+(?:[-_][a-z0-9]+)*$'),
  constraint practice_answers_question_id_check
    check (
      question_id ~ '^[A-Z0-9][A-Z0-9_-]{0,63}$'
      and starts_with(question_id, upper(exam_id) || '-')
      and char_length(question_id) > char_length(exam_id) + 1
    ),
  -- The option's letter: the app's option 0 is A, option 1 is B, and so on.
  constraint practice_answers_selected_option_check check (selected_option ~ '^[A-Z]$'),
  constraint practice_answers_answered_at_check check (answered_at <= now() + interval '1 day'),
  constraint practice_answers_source_check
    check (source in ('practice', 'qotd', 'retake', 'domain'))
);

create index practice_answers_user_answered_idx on public.practice_answers (user_id, answered_at);

create table public.flashcard_reviews (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  exam_id text not null,
  card_id text not null,
  rating text not null,
  reviewed_at timestamptz not null,
  source text not null,
  constraint flashcard_reviews_exam_id_check
    check (char_length(exam_id) <= 64 and exam_id ~ '^[a-z0-9]+(?:[-_][a-z0-9]+)*$'),
  constraint flashcard_reviews_rating_check check (rating in ('again', 'good', 'easy')),
  constraint flashcard_reviews_source_check check (source in ('deck', 'my-cards')),
  -- A content card has a content id. A personal card has the UUID of its personal_cards row.
  constraint flashcard_reviews_card_id_check
    check (
      case source
        when 'my-cards' then
          card_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        else
          card_id ~ '^[A-Z0-9][A-Z0-9_-]{0,63}$'
          and starts_with(card_id, upper(exam_id) || '-')
          and char_length(card_id) > char_length(exam_id) + 1
      end
    ),
  constraint flashcard_reviews_reviewed_at_check check (reviewed_at <= now() + interval '1 day')
);

create index flashcard_reviews_user_reviewed_idx
  on public.flashcard_reviews (user_id, reviewed_at);

-- No unique rule on (user_id, exam_id, question_id): two phones may add the same card while
-- offline, and neither upload may fail. The app merges duplicates when it reads (PROMPT 021).
create table public.personal_cards (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  exam_id text not null,
  question_id text not null,
  created_at timestamptz not null,
  deleted_at timestamptz,
  constraint personal_cards_exam_id_check
    check (char_length(exam_id) <= 64 and exam_id ~ '^[a-z0-9]+(?:[-_][a-z0-9]+)*$'),
  constraint personal_cards_question_id_check
    check (
      question_id ~ '^[A-Z0-9][A-Z0-9_-]{0,63}$'
      and starts_with(question_id, upper(exam_id) || '-')
      and char_length(question_id) > char_length(exam_id) + 1
    ),
  constraint personal_cards_created_at_check check (created_at <= now() + interval '1 day'),
  constraint personal_cards_deleted_at_check check (deleted_at <= now() + interval '1 day')
);

create index personal_cards_user_exam_idx on public.personal_cards (user_id, exam_id);

-- Written only by the server, from M8 (D2). expires_at is empty when access never ends.
create table public.entitlements (
  user_id uuid not null references auth.users (id) on delete cascade,
  entitlement_id text not null,
  active boolean not null,
  expires_at timestamptz,
  source text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, entitlement_id),
  constraint entitlements_entitlement_id_check
    check (
      char_length(entitlement_id) <= 64
      and entitlement_id ~ '^[a-z0-9]+(?:[-_][a-z0-9]+)*$'
    ),
  constraint entitlements_source_check check (source in ('subscription', 'book')),
  constraint entitlements_updated_at_check check (updated_at <= now() + interval '1 day')
);

-- A request to delete the account. The server job (PROMPT 022) removes the auth user, and every
-- row of that user goes with it, this one included.
create table public.deletion_requests (
  user_id uuid primary key references auth.users (id) on delete cascade,
  requested_at timestamptz not null default now(),
  status text not null default 'requested',
  constraint deletion_requests_status_check
    check (status in ('requested', 'processing', 'failed')),
  constraint deletion_requests_requested_at_check check (requested_at <= now() + interval '1 day')
);

alter table public.profiles enable row level security;
alter table public.attempts enable row level security;
alter table public.practice_answers enable row level security;
alter table public.flashcard_reviews enable row level security;
alter table public.personal_cards enable row level security;
alter table public.entitlements enable row level security;
alter table public.deletion_requests enable row level security;

-- Supabase may hand new tables to the API roles by default, including TRUNCATE, which Row Level
-- Security does not cover. Take all of it away, for these tables and for any made later. Each
-- migration then grants exactly what is needed.
revoke all on all tables in schema public from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated, service_role;
