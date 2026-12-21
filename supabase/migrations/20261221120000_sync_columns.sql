-- PROMPT 021: what the sync needs. This migration only adds.
--
-- attempts.ended_at: when a simulation ended, however it ended. An abandoned one has no submitted_at
-- (D62).
-- changed_at: when the server last stored the row (D66). The server sets it on every insert and
-- update and overwrites whatever the client sends, so a phone can ask for "everything since my last
-- visit" without trusting any phone's clock.

alter table public.attempts
  add column ended_at timestamptz,
  add constraint attempts_ended_at_check check (ended_at >= started_at),
  add constraint attempts_ended_at_future_check check (ended_at <= now() + interval '1 day');

alter table public.profiles add column changed_at timestamptz not null default now();
alter table public.attempts add column changed_at timestamptz not null default now();
alter table public.practice_answers add column changed_at timestamptz not null default now();
alter table public.flashcard_reviews add column changed_at timestamptz not null default now();
alter table public.personal_cards add column changed_at timestamptz not null default now();

create function private.set_changed_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.changed_at := now();
  return new;
end;
$$;

revoke all on all functions in schema private from public;

-- "c_" runs after "a_" (owner) and "b_" (revision): an update ignored by its revision stops there
-- and changes nothing, changed_at included.
create trigger c_set_changed_at before insert or update on public.profiles
  for each row execute function private.set_changed_at();
create trigger c_set_changed_at before insert or update on public.attempts
  for each row execute function private.set_changed_at();
create trigger c_set_changed_at before insert or update on public.practice_answers
  for each row execute function private.set_changed_at();
create trigger c_set_changed_at before insert or update on public.flashcard_reviews
  for each row execute function private.set_changed_at();
create trigger c_set_changed_at before insert or update on public.personal_cards
  for each row execute function private.set_changed_at();

-- profiles needs no index: a user has one row, and its id (the primary key) is the user.
create index attempts_user_changed_idx on public.attempts (user_id, changed_at, id);
create index practice_answers_user_changed_idx
  on public.practice_answers (user_id, changed_at, id);
create index flashcard_reviews_user_changed_idx
  on public.flashcard_reviews (user_id, changed_at, id);
create index personal_cards_user_changed_idx on public.personal_cards (user_id, changed_at, id);
