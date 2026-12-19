-- PROMPT 019: who may do what (grants and Row Level Security), and the guards on updates.
--
-- "authenticated" is every signed-in user, anonymous accounts included (D3). "anon" is a request
-- with no account: it gets nothing. "service_role" is the server only (docs/SECURITY.md).
-- Nobody but the server can delete anything: there is no delete grant and no delete policy.

-- Grants -------------------------------------------------------------------------------------

grant select, insert, update on public.profiles to authenticated;
grant select, insert, update on public.attempts to authenticated;
grant select, insert, update on public.personal_cards to authenticated;

-- Logs: rows are added and read, never changed.
grant select, insert on public.practice_answers to authenticated;
grant select, insert on public.flashcard_reviews to authenticated;

-- D2: read only.
grant select on public.entitlements to authenticated;

-- The user may only say who is asking. The time and the status come from the server.
grant select, insert (user_id) on public.deletion_requests to authenticated;

grant select, insert, update, delete on all tables in schema public to service_role;

-- Policies -----------------------------------------------------------------------------------
-- (select auth.uid()) rather than auth.uid(): Postgres then works it out once, not once per row.

create policy "Read own profile" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "Add own profile" on public.profiles
  for insert to authenticated with check (id = (select auth.uid()));
create policy "Change own profile" on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "Read own attempts" on public.attempts
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Add own attempts" on public.attempts
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Change own attempts" on public.attempts
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "Read own practice answers" on public.practice_answers
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Add own practice answers" on public.practice_answers
  for insert to authenticated with check (user_id = (select auth.uid()));

create policy "Read own flashcard reviews" on public.flashcard_reviews
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Add own flashcard reviews" on public.flashcard_reviews
  for insert to authenticated with check (user_id = (select auth.uid()));

create policy "Read own personal cards" on public.personal_cards
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Add own personal cards" on public.personal_cards
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Change own personal cards" on public.personal_cards
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "Read own entitlements" on public.entitlements
  for select to authenticated using (user_id = (select auth.uid()));

create policy "Read own deletion request" on public.deletion_requests
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Add own deletion request" on public.deletion_requests
  for insert to authenticated with check (user_id = (select auth.uid()));

-- Guards -------------------------------------------------------------------------------------
-- These functions live in a schema the API does not expose. Triggers on one table run in the
-- order of their names, so "a_" (owner) always runs before "b_" (revision).

create schema private;
revoke all on schema private from public;

-- The owner and the id of a row never change, whoever asks. Policies already stop a user from
-- giving a row away; this also covers the server, which policies do not bind.
create function private.keep_owner() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.user_id is distinct from old.user_id or new.id is distinct from old.id then
    raise exception 'user_id and id cannot be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- A profile's id is also its owner.
create function private.keep_profile_owner() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.id is distinct from old.id then
    raise exception 'id cannot be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- D61: an update counts only if its revision is higher than the stored one. An older or equal one
-- is ignored: no error, and no row changed or returned. The server sets both times itself.
create function private.apply_revision() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
  else
    if new.revision <= old.revision then
      return null;
    end if;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

revoke all on all functions in schema private from public;

create trigger a_keep_owner before update on public.profiles
  for each row execute function private.keep_profile_owner();
create trigger b_apply_revision before insert or update on public.profiles
  for each row execute function private.apply_revision();

create trigger a_keep_owner before update on public.attempts
  for each row execute function private.keep_owner();
create trigger b_apply_revision before insert or update on public.attempts
  for each row execute function private.apply_revision();

create trigger a_keep_owner before update on public.personal_cards
  for each row execute function private.keep_owner();
