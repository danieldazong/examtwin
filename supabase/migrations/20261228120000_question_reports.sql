-- PROMPT 024.2 (D82): "Report a problem" with a question (PRD F7).
--
-- A signed-in user may add a report and nothing else: no read, no change, no delete. The app sends a
-- plain insert that returns no row, so it needs no read right; a report it sent before is refused as a
-- duplicate (23505), which the app takes as already stored. Deleting the user deletes their reports.
-- At most 20 reports in 24 hours per user, counted here, whatever the app says.

create table public.question_reports (
  -- Made by the app, so that a report sent twice is stored once.
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  exam_id text not null,
  question_id text not null,
  reason text not null,
  comment text,
  -- The version of the question the user saw.
  content_version text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  constraint question_reports_exam_id_check
    check (char_length(exam_id) <= 64 and exam_id ~ '^[a-z0-9]+(?:[-_][a-z0-9]+)*$'),
  constraint question_reports_question_id_check
    check (
      question_id ~ '^[A-Z0-9][A-Z0-9_-]{0,63}$'
      and starts_with(question_id, upper(exam_id) || '-')
      and char_length(question_id) > char_length(exam_id) + 1
    ),
  constraint question_reports_reason_check
    check (reason in ('wrong_answer', 'unclear', 'typo', 'other')),
  constraint question_reports_comment_check
    check (comment is null or char_length(comment) between 1 and 500),
  constraint question_reports_content_version_check
    check (content_version is null or content_version ~ '^[A-Za-z0-9._-]{1,64}$'),
  constraint question_reports_created_at_check check (created_at <= now() + interval '1 day'),
  constraint question_reports_resolved_check check (resolved_at is null or resolved_at >= created_at)
);

create index question_reports_user_created_idx on public.question_reports (user_id, created_at);
create index question_reports_open_idx on public.question_reports (question_id)
  where resolved_at is null;

alter table public.question_reports enable row level security;

-- Only these columns: who sent it and when come from the server.
grant insert (id, exam_id, question_id, reason, comment, content_version)
  on public.question_reports to authenticated;
grant select, insert, update, delete on public.question_reports to service_role;

create policy "Add own reports" on public.question_reports
  for insert to authenticated with check (user_id = (select auth.uid()));

-- The limit (D82). For a user's request (one with a user id) the server sets who and when, then counts
-- that user's reports of the last 24 hours. security definer: it counts rows the user may not read. A
-- request with no user id is the owner or the server: it is left as it is.
create function private.check_question_report() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  recent integer;
begin
  if caller is null then
    return new;
  end if;
  new.user_id := caller;
  new.created_at := now();
  new.resolved_at := null;
  -- The same report sent again: the primary key refuses it (23505), and it is not counted.
  if exists (
    select 1 from public.question_reports where id = new.id and user_id = caller
  ) then
    return new;
  end if;
  -- One request of this user at a time, so requests sent together cannot pass the limit together.
  perform pg_advisory_xact_lock(hashtextextended('question_reports:' || caller::text, 0));
  select count(*) into recent from public.question_reports
    where user_id = caller and created_at > now() - interval '24 hours';
  if recent >= 20 then
    -- PT400: PostgREST answers HTTP 400. The app knows this exact message.
    raise exception 'question_report_limit' using errcode = 'PT400';
  end if;
  return new;
end;
$$;

-- Only the owner resolves a report, by setting resolved_at. Nothing else of a report changes.
create function private.keep_question_report() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.id, new.user_id, new.exam_id, new.question_id, new.reason, new.comment,
      new.content_version, new.created_at)
     is distinct from
     (old.id, old.user_id, old.exam_id, old.question_id, old.reason, old.comment,
      old.content_version, old.created_at) then
    raise exception 'only resolved_at can be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on all functions in schema private from public;

create trigger a_check_report before insert on public.question_reports
  for each row execute function private.check_question_report();
create trigger a_keep_report before update on public.question_reports
  for each row execute function private.keep_question_report();
