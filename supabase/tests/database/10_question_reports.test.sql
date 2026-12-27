-- "Report a problem" (D82): a user may only add reports, at most 20 in 24 hours, and the server says who
-- sent each one and when.
begin;
select plan(46);

insert into auth.users (id, email, is_anonymous) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.com', false),
  ('22222222-2222-4222-8222-222222222222', 'b@example.com', false),
  ('44444444-4444-4444-8444-444444444444', 'd@example.com', false),
  ('55555555-5555-4555-8555-555555555555', 'e@example.com', false);
insert into auth.users (id, is_anonymous) values
  ('33333333-3333-4333-8333-333333333333', true);

-- Rights ---------------------------------------------------------------------------------------

select table_privs_are(
  'public', 'question_reports', 'anon', array[]::text[], 'no account: no rights on question_reports'
);
select table_privs_are(
  'public', 'question_reports', 'authenticated', array[]::text[],
  'signed in: no right on the whole table (no read, change or delete)'
);
select ok(
  has_column_privilege('authenticated', 'public.question_reports', 'id', 'insert')
    and has_column_privilege('authenticated', 'public.question_reports', 'exam_id', 'insert')
    and has_column_privilege('authenticated', 'public.question_reports', 'question_id', 'insert')
    and has_column_privilege('authenticated', 'public.question_reports', 'reason', 'insert')
    and has_column_privilege('authenticated', 'public.question_reports', 'comment', 'insert')
    and has_column_privilege('authenticated', 'public.question_reports', 'content_version', 'insert'),
  'signed in: may fill in the report''s own columns'
);
select ok(
  not has_column_privilege('authenticated', 'public.question_reports', 'user_id', 'insert')
    and not has_column_privilege('authenticated', 'public.question_reports', 'created_at', 'insert')
    and not has_column_privilege('authenticated', 'public.question_reports', 'resolved_at', 'insert'),
  'signed in: may not fill in who sent it, when, or that it is resolved'
);
select ok(
  not has_any_column_privilege('authenticated', 'public.question_reports', 'select')
    and not has_any_column_privilege('authenticated', 'public.question_reports', 'update'),
  'signed in: no column may be read or changed'
);

-- As user A -----------------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated", "is_anonymous": false}';

select lives_ok(
  $$insert into public.question_reports (id, exam_id, question_id, reason, comment, content_version)
    values ('c0000000-0000-4000-8000-000000000001', 'test-exam', 'TEST-EXAM-Q1', 'typo',
      'The second option is misspelt.', '3')$$,
  'A adds a report with a plain insert that returns nothing'
);
select ok(
  exists (select 1 from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()),
  'adding a report takes the per-user lock, so requests sent at once are counted one after another'
);
select lives_ok(
  $$insert into public.question_reports (id, exam_id, question_id, reason)
    values ('c0000000-0000-4000-8000-000000000002', 'test-exam', 'TEST-EXAM-Q2', 'unclear')$$,
  'A adds a report without a comment or version'
);
select throws_ok(
  $$insert into public.question_reports (id, exam_id, question_id, reason)
    values ('c0000000-0000-4000-8000-000000000001', 'test-exam', 'TEST-EXAM-Q1', 'other')$$,
  '23505', null, 'sending the same report again is refused as a duplicate, never doubled'
);
select throws_ok(
  $$select id from public.question_reports$$,
  '42501', null, 'A cannot read reports, not even their own'
);
select throws_ok(
  $$insert into public.question_reports (id, exam_id, question_id, reason)
    values ('c0000000-0000-4000-8000-000000000003', 'test-exam', 'TEST-EXAM-Q1', 'other')
    returning id$$,
  '42501', null, 'A cannot have the stored row returned'
);
select throws_ok(
  $$update public.question_reports set resolved_at = now()$$,
  '42501', null, 'A cannot resolve or change a report'
);
select throws_ok(
  $$delete from public.question_reports$$,
  '42501', null, 'A cannot delete a report'
);
select throws_ok(
  $$insert into public.question_reports (id, user_id, exam_id, question_id, reason)
    values ('c0000000-0000-4000-8000-000000000004', '22222222-2222-4222-8222-222222222222',
      'test-exam', 'TEST-EXAM-Q1', 'other')$$,
  '42501', null, 'A cannot send a report as another user'
);
select throws_ok(
  $$insert into public.question_reports (id, user_id, exam_id, question_id, reason)
    values ('c0000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111',
      'test-exam', 'TEST-EXAM-Q1', 'other')$$,
  '42501', null, 'A cannot fill in user_id at all, not even with their own id'
);
select throws_ok(
  $$insert into public.question_reports (id, exam_id, question_id, reason, created_at)
    values ('c0000000-0000-4000-8000-000000000004', 'test-exam', 'TEST-EXAM-Q1', 'other',
      now() - interval '2 days')$$,
  '42501', null, 'A cannot choose when the report was sent'
);
select throws_ok(
  $$insert into public.question_reports (id, exam_id, question_id, reason, resolved_at)
    values ('c0000000-0000-4000-8000-000000000004', 'test-exam', 'TEST-EXAM-Q1', 'other', now())$$,
  '42501', null, 'A cannot send a report as resolved'
);

-- Field checks.
select throws_ok(
  $$insert into public.question_reports (id, exam_id, question_id, reason)
    values ('c0000000-0000-4000-8000-000000000005', 'test-exam', 'TEST-EXAM-Q1', 'rude')$$,
  '23514', null, 'an unknown reason is refused'
);
select throws_ok(
  $$insert into public.question_reports (id, exam_id, question_id, reason, comment)
    values ('c0000000-0000-4000-8000-000000000005', 'test-exam', 'TEST-EXAM-Q1', 'other', '')$$,
  '23514', null, 'an empty comment is refused (no comment is null)'
);
select throws_ok(
  $$insert into public.question_reports (id, exam_id, question_id, reason, comment)
    values ('c0000000-0000-4000-8000-000000000005', 'test-exam', 'TEST-EXAM-Q1', 'other',
      repeat('x', 501))$$,
  '23514', null, 'a comment of 501 characters is refused'
);
select lives_ok(
  $$insert into public.question_reports (id, exam_id, question_id, reason, comment)
    values ('c0000000-0000-4000-8000-000000000005', 'test-exam', 'TEST-EXAM-Q1', 'other',
      repeat('é', 500))$$,
  'a comment of 500 characters is kept (characters, not bytes)'
);
select throws_ok(
  $$insert into public.question_reports (id, exam_id, question_id, reason)
    values ('c0000000-0000-4000-8000-000000000006', 'test-exam', 'OTHER-EXAM-Q1', 'other')$$,
  '23514', null, 'a question of another exam is refused'
);
select throws_ok(
  $$insert into public.question_reports (id, exam_id, question_id, reason)
    values ('c0000000-0000-4000-8000-000000000006', 'Test Exam', 'TEST-EXAM-Q1', 'other')$$,
  '23514', null, 'an exam id that is not a slug is refused'
);
select throws_ok(
  $$insert into public.question_reports (id, exam_id, question_id, reason, content_version)
    values ('c0000000-0000-4000-8000-000000000006', 'test-exam', 'TEST-EXAM-Q1', 'other',
      'version 3')$$,
  '23514', null, 'a content version that is not a short code is refused'
);

-- The limit: 20 in 24 hours. A has 3 so far.
select lives_ok(
  $$insert into public.question_reports (id, exam_id, question_id, reason)
    select gen_random_uuid(), 'test-exam', 'TEST-EXAM-Q' || n, 'typo' from generate_series(1, 17) n$$,
  'A adds 17 more in one request: 20 in all'
);
select throws_ok(
  $$insert into public.question_reports (id, exam_id, question_id, reason)
    values ('c0000000-0000-4000-8000-000000000021', 'test-exam', 'TEST-EXAM-Q1', 'other')$$,
  'PT400', 'question_report_limit', 'the 21st report in 24 hours is refused with the limit code'
);
select throws_ok(
  $$insert into public.question_reports (id, exam_id, question_id, reason)
    values ('c0000000-0000-4000-8000-000000000001', 'test-exam', 'TEST-EXAM-Q1', 'other')$$,
  '23505', null, 'at the limit, a report sent again is still a duplicate, not refused by the limit'
);

-- B: a request of 25 rows fails as a whole.
set local request.jwt.claims to
  '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated", "is_anonymous": false}';
select throws_ok(
  $$insert into public.question_reports (id, exam_id, question_id, reason)
    select gen_random_uuid(), 'test-exam', 'TEST-EXAM-Q' || n, 'typo' from generate_series(1, 25) n$$,
  'PT400', 'question_report_limit', 'one request of 25 reports is refused by the limit'
);
select lives_ok(
  $$insert into public.question_reports (id, exam_id, question_id, reason)
    values ('c0000000-0000-4000-8000-000000000022', 'test-exam', 'TEST-EXAM-Q1', 'other')$$,
  'B can then still send one: the refused request stored nothing'
);
select throws_ok(
  $$insert into public.question_reports (id, exam_id, question_id, reason)
    values ('c0000000-0000-4000-8000-000000000001', 'test-exam', 'TEST-EXAM-Q1', 'wrong_answer')$$,
  '23505', null, 'B sending the id of A''s report is refused and changes nothing'
);

-- The guest: a guest may report too.
set local request.jwt.claims to
  '{"sub": "33333333-3333-4333-8333-333333333333", "role": "authenticated", "is_anonymous": true}';
select lives_ok(
  $$insert into public.question_reports (id, exam_id, question_id, reason)
    values ('c0000000-0000-4000-8000-000000000033', 'test-exam', 'TEST-EXAM-Q1', 'wrong_answer')$$,
  'a guest adds a report'
);

-- No account.
set local role anon;
set local request.jwt.claims to '{"role": "anon"}';
select throws_ok(
  $$insert into public.question_reports (id, exam_id, question_id, reason)
    values ('c0000000-0000-4000-8000-000000000034', 'test-exam', 'TEST-EXAM-Q1', 'other')$$,
  '42501', null, 'with no account nothing can be sent'
);

-- What the server stored --------------------------------------------------------------------------

set local role postgres;
set local request.jwt.claims to '{"role": "service_role"}';

select is(
  (select user_id from public.question_reports where id = 'c0000000-0000-4000-8000-000000000001'),
  '11111111-1111-4111-8111-111111111111'::uuid,
  'the report belongs to the user who sent it, and B''s resend did not change it'
);
select is(
  (select reason from public.question_reports where id = 'c0000000-0000-4000-8000-000000000001'),
  'typo',
  'the first version of the report is kept'
);
select ok(
  (select created_at = now() and resolved_at is null
     from public.question_reports where id = 'c0000000-0000-4000-8000-000000000001'),
  'the server set the time, and the report is open'
);
select is(
  (select count(*) from public.question_reports
     where user_id = '11111111-1111-4111-8111-111111111111'),
  20::bigint,
  'A has exactly 20 reports'
);
select is(
  (select count(*) from public.question_reports
     where user_id = '22222222-2222-4222-8222-222222222222'),
  1::bigint,
  'B has exactly 1 report'
);

-- The window is 24 hours: D's 20 reports from 25 hours ago do not count, E's from 23 hours ago do.
insert into public.question_reports (id, user_id, exam_id, question_id, reason, created_at)
  select gen_random_uuid(), '44444444-4444-4444-8444-444444444444', 'test-exam', 'TEST-EXAM-Q1',
    'typo', now() - interval '25 hours'
  from generate_series(1, 20);
insert into public.question_reports (id, user_id, exam_id, question_id, reason, created_at)
  select gen_random_uuid(), '55555555-5555-4555-8555-555555555555', 'test-exam', 'TEST-EXAM-Q1',
    'typo', now() - interval '23 hours'
  from generate_series(1, 20);

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "44444444-4444-4444-8444-444444444444", "role": "authenticated", "is_anonymous": false}';
select lives_ok(
  $$insert into public.question_reports (id, exam_id, question_id, reason)
    values ('c0000000-0000-4000-8000-000000000044', 'test-exam', 'TEST-EXAM-Q1', 'other')$$,
  'reports older than 24 hours do not count'
);
set local request.jwt.claims to
  '{"sub": "55555555-5555-4555-8555-555555555555", "role": "authenticated", "is_anonymous": false}';
select throws_ok(
  $$insert into public.question_reports (id, exam_id, question_id, reason)
    values ('c0000000-0000-4000-8000-000000000055', 'test-exam', 'TEST-EXAM-Q1', 'other')$$,
  'PT400', 'question_report_limit', 'reports from 23 hours ago still count'
);

-- The owner resolves reports, and nothing else changes ------------------------------------------

set local role service_role;
set local request.jwt.claims to '{"role": "service_role"}';
select lives_ok(
  $$update public.question_reports set resolved_at = now()
    where id = 'c0000000-0000-4000-8000-000000000001'$$,
  'the server can mark a report resolved'
);
select throws_ok(
  $$update public.question_reports set comment = 'changed'
    where id = 'c0000000-0000-4000-8000-000000000001'$$,
  '42501', null, 'not even the server can change the comment'
);
select throws_ok(
  $$update public.question_reports set user_id = '22222222-2222-4222-8222-222222222222'
    where id = 'c0000000-0000-4000-8000-000000000001'$$,
  '42501', null, 'not even the server can change who sent it'
);
select throws_ok(
  $$update public.question_reports set created_at = now() - interval '2 days'
    where id = 'c0000000-0000-4000-8000-000000000002'$$,
  '42501', null, 'not even the server can change when it was sent'
);
select is(
  (select count(*) from public.question_reports where resolved_at is not null),
  1::bigint,
  'one report is resolved'
);

-- Deleting the user deletes their reports (decision 13).
set local role postgres;
delete from auth.users where id = '11111111-1111-4111-8111-111111111111';
select is(
  (select count(*) from public.question_reports
     where user_id = '11111111-1111-4111-8111-111111111111'),
  0::bigint,
  'deleting a user deletes their reports'
);
select is(
  (select count(*) from public.question_reports
     where user_id = '22222222-2222-4222-8222-222222222222'),
  1::bigint,
  'another user''s reports stay'
);

select * from finish();
rollback;
