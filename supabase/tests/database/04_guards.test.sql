-- The owner of a row never changes, and only a newer revision is stored (D61).
begin;
select plan(24);

insert into auth.users (id, email, is_anonymous) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.com', false),
  ('22222222-2222-4222-8222-222222222222', 'b@example.com', false);
insert into auth.users (id, is_anonymous) values
  ('33333333-3333-4333-8333-333333333333', true);
insert into public.profiles (id, field_id, current_exam_id, exam_date, revision)
  values ('11111111-1111-4111-8111-111111111111', 'test-field', 'test-exam', '2027-03-01', 1);
insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at, revision)
  values ('a0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-F1', 1, 'in_progress', now(), 1);
insert into public.practice_answers
      (id, user_id, exam_id, question_id, selected_option, correct, answered_at, source)
  values ('a0000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-Q1', 'B', true, now(), 'practice');
insert into public.flashcard_reviews
      (id, user_id, exam_id, card_id, rating, reviewed_at, source)
  values ('a0000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-FC1', 'good', now(), 'deck');
insert into public.personal_cards (id, user_id, exam_id, question_id, created_at)
  values ('a0000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-Q1', now());
insert into public.entitlements (user_id, entitlement_id, active, source)
  values ('11111111-1111-4111-8111-111111111111', 'test_full', true, 'subscription');
insert into public.deletion_requests (user_id) values ('11111111-1111-4111-8111-111111111111');

-- The owner of a row never changes. As a user:
set local role authenticated;
set local request.jwt.claims to
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated", "is_anonymous": false}';
select throws_ok(
  $$update public.profiles set id = '33333333-3333-4333-8333-333333333333', revision = 9$$,
  '42501', null, 'profiles: the owner cannot be changed'
);
select throws_ok(
  $$update public.attempts set user_id = '22222222-2222-4222-8222-222222222222', revision = 9$$,
  '42501', null, 'attempts: user_id cannot be changed'
);
select throws_ok(
  $$update public.attempts set user_id = '22222222-2222-4222-8222-222222222222', revision = 1$$,
  '42501', null, 'attempts: user_id cannot be changed, also with an old revision'
);
select throws_ok(
  $$update public.attempts set id = 'd0000000-0000-4000-8000-000000000001', revision = 9$$,
  '42501', null, 'attempts: the id cannot be changed'
);
select throws_ok(
  $$update public.personal_cards set user_id = '22222222-2222-4222-8222-222222222222'$$,
  '42501', null, 'personal_cards: user_id cannot be changed'
);

-- As the server, which RLS does not bind: the trigger still refuses.
set local role service_role;
select throws_ok(
  $$update public.profiles set id = '33333333-3333-4333-8333-333333333333', revision = 9$$,
  '42501', null, 'profiles: not even the server can change the owner'
);
select throws_ok(
  $$update public.attempts set user_id = '22222222-2222-4222-8222-222222222222', revision = 9$$,
  '42501', null, 'attempts: not even the server can change user_id'
);
select throws_ok(
  $$update public.personal_cards set user_id = '22222222-2222-4222-8222-222222222222'$$,
  '42501', null, 'personal_cards: not even the server can change user_id'
);

-- D61: only a newer revision counts. An older or equal one is ignored without an error.
set local role authenticated;
set local request.jwt.claims to
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated", "is_anonymous": false}';
select lives_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at, revision)
    values ('a0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-F1', 1, 'submitted', now(), 5)
    on conflict (id) do update set status = excluded.status, revision = excluded.revision$$,
  'attempts: an upsert with a newer revision works'
);
select is(
  (select status || ':' || revision from public.attempts where id = 'a0000000-0000-4000-8000-000000000001'),
  'submitted:5',
  'attempts: the newer revision is stored'
);
select lives_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at, revision)
    values ('a0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-F1', 1, 'in_progress', now(), 5)
    on conflict (id) do update set status = excluded.status, revision = excluded.revision$$,
  'attempts: sending an equal revision is not an error'
);
select is(
  (select status || ':' || revision from public.attempts where id = 'a0000000-0000-4000-8000-000000000001'),
  'submitted:5',
  'attempts: an equal revision changes nothing'
);
select lives_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at, revision)
    values ('a0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-F1', 1, 'in_progress', now(), 4)
    on conflict (id) do update set status = excluded.status, revision = excluded.revision$$,
  'attempts: sending an older revision is not an error'
);
select is(
  (select status || ':' || revision from public.attempts where id = 'a0000000-0000-4000-8000-000000000001'),
  'submitted:5',
  'attempts: an older revision changes nothing'
);
select is_empty(
  $$update public.attempts set status = 'abandoned', revision = 5 returning id$$,
  'attempts: an ignored update returns no row, which is how the app can tell'
);
select is_empty(
  $$update public.attempts set status = 'abandoned' returning id$$,
  'attempts: an update that forgets the revision is ignored'
);
select is_empty(
  $$update public.profiles set field_id = 'equal-field', revision = 1 returning id$$,
  'profiles: an equal revision is ignored'
);
select isnt_empty(
  $$update public.profiles set field_id = 'new-field', revision = 2 returning id$$,
  'profiles: a newer revision is accepted'
);
select is_empty(
  $$update public.profiles set field_id = 'old-field', revision = 1 returning id$$,
  'profiles: an older revision is ignored'
);
select is(
  (select field_id || ':' || revision from public.profiles),
  'new-field:2',
  'profiles: the newest revision is stored'
);

-- The server sets created_at and updated_at; what the client sends is not used.
select isnt_empty(
  $$update public.attempts
    set created_at = '2001-01-01', updated_at = '2001-01-01', revision = 6 returning id$$,
  'attempts: an update that sends its own times works'
);
select is(
  (select created_at = now() and updated_at = now() from public.attempts),
  true,
  'attempts: created_at and updated_at are the server''s'
);

select lives_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at, created_at, updated_at)
    values ('a0000000-0000-4000-8000-000000000009', '11111111-1111-4111-8111-111111111111',
      'test-exam', 'TEST-EXAM-F2', 2, 'in_progress', now(), '2099-01-01', '2099-01-01')$$,
  'attempts: an insert that sends its own times works'
);
select is(
  (select created_at = now() and updated_at = now() from public.attempts
    where id = 'a0000000-0000-4000-8000-000000000009'),
  true,
  'attempts: on insert too, the times are the server''s'
);

select * from finish();
rollback;
