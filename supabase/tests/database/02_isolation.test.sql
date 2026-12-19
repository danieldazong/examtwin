-- User A cannot read, add, change or delete user B's rows, in any table.
begin;
select plan(47);

insert into auth.users (id, email, is_anonymous) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.com', false),
  ('22222222-2222-4222-8222-222222222222', 'b@example.com', false);
insert into auth.users (id, is_anonymous) values
  ('33333333-3333-4333-8333-333333333333', true);

-- Both users have one row in every table (added by the table owner, which bypasses RLS).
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
insert into public.profiles (id, field_id, current_exam_id, exam_date, revision)
  values ('22222222-2222-4222-8222-222222222222', 'test-field', 'test-exam', '2027-03-01', 1);
insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at, revision)
  values ('b0000000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'test-exam', 'TEST-EXAM-F1', 1, 'in_progress', now(), 1);
insert into public.practice_answers
      (id, user_id, exam_id, question_id, selected_option, correct, answered_at, source)
  values ('b0000000-0000-4000-8000-000000000002', '22222222-2222-4222-8222-222222222222', 'test-exam', 'TEST-EXAM-Q1', 'B', true, now(), 'practice');
insert into public.flashcard_reviews
      (id, user_id, exam_id, card_id, rating, reviewed_at, source)
  values ('b0000000-0000-4000-8000-000000000003', '22222222-2222-4222-8222-222222222222', 'test-exam', 'TEST-EXAM-FC1', 'good', now(), 'deck');
insert into public.personal_cards (id, user_id, exam_id, question_id, created_at)
  values ('b0000000-0000-4000-8000-000000000004', '22222222-2222-4222-8222-222222222222', 'test-exam', 'TEST-EXAM-Q1', now());
insert into public.entitlements (user_id, entitlement_id, active, source)
  values ('22222222-2222-4222-8222-222222222222', 'test_full', true, 'subscription');
insert into public.deletion_requests (user_id) values ('22222222-2222-4222-8222-222222222222');

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated", "is_anonymous": false}';

select is(
  (select array_agg(id) from public.profiles),
  array['11111111-1111-4111-8111-111111111111'::uuid],
  'profiles: A sees only A''s row'
);
select is(
  (select array_agg(user_id) from public.attempts),
  array['11111111-1111-4111-8111-111111111111'::uuid],
  'attempts: A sees only A''s row'
);
select is(
  (select array_agg(user_id) from public.practice_answers),
  array['11111111-1111-4111-8111-111111111111'::uuid],
  'practice_answers: A sees only A''s row'
);
select is(
  (select array_agg(user_id) from public.flashcard_reviews),
  array['11111111-1111-4111-8111-111111111111'::uuid],
  'flashcard_reviews: A sees only A''s row'
);
select is(
  (select array_agg(user_id) from public.personal_cards),
  array['11111111-1111-4111-8111-111111111111'::uuid],
  'personal_cards: A sees only A''s row'
);
select is(
  (select array_agg(user_id) from public.entitlements),
  array['11111111-1111-4111-8111-111111111111'::uuid],
  'entitlements: A sees only A''s row'
);
select is(
  (select array_agg(user_id) from public.deletion_requests),
  array['11111111-1111-4111-8111-111111111111'::uuid],
  'deletion_requests: A sees only A''s row'
);

-- Adding rows in the name of a third user, who has none: only the access rules can refuse.
select throws_ok(
  $$insert into public.profiles (id, field_id, current_exam_id, exam_date, revision)
    values ('33333333-3333-4333-8333-333333333333', 'test-field', 'test-exam', '2027-03-01', 1)$$,
  '42501', null, 'profiles: A cannot add a row for another user'
);
select throws_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at, revision)
    values ('c0000000-0000-4000-8000-000000000001', '33333333-3333-4333-8333-333333333333', 'test-exam', 'TEST-EXAM-F1', 1, 'in_progress', now(), 1)$$,
  '42501', null, 'attempts: A cannot add a row for another user'
);
select throws_ok(
  $$insert into public.practice_answers
      (id, user_id, exam_id, question_id, selected_option, correct, answered_at, source)
    values ('c0000000-0000-4000-8000-000000000002', '33333333-3333-4333-8333-333333333333', 'test-exam', 'TEST-EXAM-Q1', 'B', true, now(), 'practice')$$,
  '42501', null, 'practice_answers: A cannot add a row for another user'
);
select throws_ok(
  $$insert into public.flashcard_reviews
      (id, user_id, exam_id, card_id, rating, reviewed_at, source)
    values ('c0000000-0000-4000-8000-000000000003', '33333333-3333-4333-8333-333333333333', 'test-exam', 'TEST-EXAM-FC1', 'good', now(), 'deck')$$,
  '42501', null, 'flashcard_reviews: A cannot add a row for another user'
);
select throws_ok(
  $$insert into public.personal_cards (id, user_id, exam_id, question_id, created_at)
    values ('c0000000-0000-4000-8000-000000000004', '33333333-3333-4333-8333-333333333333', 'test-exam', 'TEST-EXAM-Q1', now())$$,
  '42501', null, 'personal_cards: A cannot add a row for another user'
);
select throws_ok(
  $$insert into public.entitlements (user_id, entitlement_id, active, source)
    values ('33333333-3333-4333-8333-333333333333', 'test_full', true, 'subscription')$$,
  '42501', null, 'entitlements: A cannot add a row for another user'
);
select throws_ok(
  $$insert into public.deletion_requests (user_id) values ('33333333-3333-4333-8333-333333333333')$$,
  '42501', null, 'deletion_requests: A cannot add a row for another user'
);

-- Changing B's rows. Where users may update, B's row is simply not found.
select is_empty(
  $$update public.profiles set field_id = 'stolen', revision = 99
    where id = '22222222-2222-4222-8222-222222222222' returning id$$,
  'profiles: A cannot change B''s row'
);
select is_empty(
  $$update public.attempts set status = 'abandoned', revision = 99
    where user_id = '22222222-2222-4222-8222-222222222222' returning id$$,
  'attempts: A cannot change B''s row'
);
select is_empty(
  $$update public.personal_cards set deleted_at = now()
    where user_id = '22222222-2222-4222-8222-222222222222' returning id$$,
  'personal_cards: A cannot change B''s row'
);
select throws_ok(
  $$update public.practice_answers set correct = false
    where user_id = '22222222-2222-4222-8222-222222222222'$$,
  '42501', null, 'practice_answers: A cannot change B''s row'
);
select throws_ok(
  $$update public.flashcard_reviews set rating = 'again'
    where user_id = '22222222-2222-4222-8222-222222222222'$$,
  '42501', null, 'flashcard_reviews: A cannot change B''s row'
);
select throws_ok(
  $$update public.entitlements set active = false
    where user_id = '22222222-2222-4222-8222-222222222222'$$,
  '42501', null, 'entitlements: A cannot change B''s row'
);
select throws_ok(
  $$update public.deletion_requests set status = 'failed'
    where user_id = '22222222-2222-4222-8222-222222222222'$$,
  '42501', null, 'deletion_requests: A cannot change B''s row'
);

-- Overwriting B's attempt by sending its id again.
select throws_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at, revision)
    values ('b0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-F1', 1, 'in_progress', now(), 1)
    on conflict (id) do update set status = 'abandoned', revision = 99$$,
  '42501', null, 'attempts: A cannot overwrite B''s row with an upsert'
);

-- Deleting is not allowed on any table, for B's rows or A's own.
select throws_ok(
  $$delete from public.profiles where id = '22222222-2222-4222-8222-222222222222'$$,
  '42501', null, 'profiles: A cannot delete B''s row'
);
select throws_ok(
  $$delete from public.attempts where user_id = '22222222-2222-4222-8222-222222222222'$$,
  '42501', null, 'attempts: A cannot delete B''s row'
);
select throws_ok(
  $$delete from public.practice_answers where user_id = '22222222-2222-4222-8222-222222222222'$$,
  '42501', null, 'practice_answers: A cannot delete B''s row'
);
select throws_ok(
  $$delete from public.flashcard_reviews where user_id = '22222222-2222-4222-8222-222222222222'$$,
  '42501', null, 'flashcard_reviews: A cannot delete B''s row'
);
select throws_ok(
  $$delete from public.personal_cards where user_id = '22222222-2222-4222-8222-222222222222'$$,
  '42501', null, 'personal_cards: A cannot delete B''s row'
);
select throws_ok(
  $$delete from public.entitlements where user_id = '22222222-2222-4222-8222-222222222222'$$,
  '42501', null, 'entitlements: A cannot delete B''s row'
);
select throws_ok(
  $$delete from public.deletion_requests where user_id = '22222222-2222-4222-8222-222222222222'$$,
  '42501', null, 'deletion_requests: A cannot delete B''s row'
);
select throws_ok(
  $$delete from public.profiles where id = '11111111-1111-4111-8111-111111111111'$$,
  '42501', null, 'profiles: A cannot delete A''s own row either'
);
select throws_ok(
  $$delete from public.attempts where user_id = '11111111-1111-4111-8111-111111111111'$$,
  '42501', null, 'attempts: A cannot delete A''s own row either'
);
select throws_ok(
  $$delete from public.practice_answers where user_id = '11111111-1111-4111-8111-111111111111'$$,
  '42501', null, 'practice_answers: A cannot delete A''s own row either'
);
select throws_ok(
  $$delete from public.flashcard_reviews where user_id = '11111111-1111-4111-8111-111111111111'$$,
  '42501', null, 'flashcard_reviews: A cannot delete A''s own row either'
);
select throws_ok(
  $$delete from public.personal_cards where user_id = '11111111-1111-4111-8111-111111111111'$$,
  '42501', null, 'personal_cards: A cannot delete A''s own row either'
);
select throws_ok(
  $$delete from public.entitlements where user_id = '11111111-1111-4111-8111-111111111111'$$,
  '42501', null, 'entitlements: A cannot delete A''s own row either'
);
select throws_ok(
  $$delete from public.deletion_requests where user_id = '11111111-1111-4111-8111-111111111111'$$,
  '42501', null, 'deletion_requests: A cannot delete A''s own row either'
);

-- No account at all.
set local role anon;
set local request.jwt.claims to '{"role": "anon"}';
select throws_ok(
  $$select * from public.profiles$$,
  '42501', null, 'profiles: a request with no account cannot read'
);
select throws_ok(
  $$select * from public.attempts$$,
  '42501', null, 'attempts: a request with no account cannot read'
);
select throws_ok(
  $$select * from public.practice_answers$$,
  '42501', null, 'practice_answers: a request with no account cannot read'
);
select throws_ok(
  $$select * from public.flashcard_reviews$$,
  '42501', null, 'flashcard_reviews: a request with no account cannot read'
);
select throws_ok(
  $$select * from public.personal_cards$$,
  '42501', null, 'personal_cards: a request with no account cannot read'
);
select throws_ok(
  $$select * from public.entitlements$$,
  '42501', null, 'entitlements: a request with no account cannot read'
);
select throws_ok(
  $$select * from public.deletion_requests$$,
  '42501', null, 'deletion_requests: a request with no account cannot read'
);

-- Signed in, but with no user id in the token: rows stay hidden.
set local role authenticated;
set local request.jwt.claims to '{"role": "authenticated"}';
select is_empty(
  $$select id from public.attempts$$,
  'attempts: a token without a user id sees nothing'
);

-- B's rows are exactly as they were.
reset role;
reset request.jwt.claims;
select is(
  (select field_id || ':' || revision from public.profiles where id = '22222222-2222-4222-8222-222222222222'),
  'test-field:1',
  'profiles: B''s row is unchanged'
);
select is(
  (select status || ':' || revision from public.attempts where user_id = '22222222-2222-4222-8222-222222222222'),
  'in_progress:1',
  'attempts: B''s row is unchanged'
);
select is(
  (select deleted_at from public.personal_cards where user_id = '22222222-2222-4222-8222-222222222222'),
  null::timestamptz,
  'personal_cards: B''s row is unchanged'
);

select * from finish();
rollback;
