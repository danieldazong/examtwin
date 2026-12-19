-- What a user can do with their own rows, as an anonymous account. Then entitlements,
-- deletion requests and deleting an account.
begin;
select plan(30);

insert into auth.users (id, email, is_anonymous) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.com', false),
  ('22222222-2222-4222-8222-222222222222', 'b@example.com', false);
insert into auth.users (id, is_anonymous) values
  ('33333333-3333-4333-8333-333333333333', true);
insert into public.entitlements (user_id, entitlement_id, active, source)
    values ('33333333-3333-4333-8333-333333333333', 'test_full', true, 'subscription');
insert into public.entitlements (user_id, entitlement_id, active, source)
    values ('22222222-2222-4222-8222-222222222222', 'test_full', true, 'subscription');

-- An anonymous account (first launch, no email) can do everything the app needs.
set local role authenticated;
set local request.jwt.claims to
  '{"sub": "33333333-3333-4333-8333-333333333333", "role": "authenticated", "is_anonymous": true}';
select lives_ok(
  $$insert into public.profiles (id, field_id, current_exam_id, exam_date, revision)
    values ('33333333-3333-4333-8333-333333333333', 'test-field', 'test-exam', '2027-03-01', 1)$$,
  'anonymous account: adds its own row to profiles'
);
select lives_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at, revision)
    values ('c0000000-0000-4000-8000-000000000001', '33333333-3333-4333-8333-333333333333', 'test-exam', 'TEST-EXAM-F1', 1, 'in_progress', now(), 1)$$,
  'anonymous account: adds its own row to attempts'
);
select lives_ok(
  $$insert into public.practice_answers
      (id, user_id, exam_id, question_id, selected_option, correct, answered_at, source)
    values ('c0000000-0000-4000-8000-000000000002', '33333333-3333-4333-8333-333333333333', 'test-exam', 'TEST-EXAM-Q1', 'B', true, now(), 'practice')$$,
  'anonymous account: adds its own row to practice_answers'
);
select lives_ok(
  $$insert into public.flashcard_reviews
      (id, user_id, exam_id, card_id, rating, reviewed_at, source)
    values ('c0000000-0000-4000-8000-000000000003', '33333333-3333-4333-8333-333333333333', 'test-exam', 'TEST-EXAM-FC1', 'good', now(), 'deck')$$,
  'anonymous account: adds its own row to flashcard_reviews'
);
select lives_ok(
  $$insert into public.personal_cards (id, user_id, exam_id, question_id, created_at)
    values ('c0000000-0000-4000-8000-000000000004', '33333333-3333-4333-8333-333333333333', 'test-exam', 'TEST-EXAM-Q1', now())$$,
  'anonymous account: adds its own row to personal_cards'
);
select is(
  (select count(*) from public.profiles),
  1::bigint,
  'anonymous account: reads its own row in profiles'
);
select is(
  (select count(*) from public.attempts),
  1::bigint,
  'anonymous account: reads its own row in attempts'
);
select is(
  (select count(*) from public.practice_answers),
  1::bigint,
  'anonymous account: reads its own row in practice_answers'
);
select is(
  (select count(*) from public.flashcard_reviews),
  1::bigint,
  'anonymous account: reads its own row in flashcard_reviews'
);
select is(
  (select count(*) from public.personal_cards),
  1::bigint,
  'anonymous account: reads its own row in personal_cards'
);
select isnt_empty(
  $$update public.profiles set exam_date = '2027-04-01', revision = 2 returning id$$,
  'anonymous account: changes its own profile'
);
select isnt_empty(
  $$update public.attempts set current_position = 5, revision = 2 returning id$$,
  'anonymous account: changes its own attempt'
);
select isnt_empty(
  $$update public.personal_cards set deleted_at = now() returning id$$,
  'anonymous account: removes its own personal card (soft delete)'
);

-- Entitlements: read only (D2).
select is(
  (select array_agg(user_id) from public.entitlements),
  array['33333333-3333-4333-8333-333333333333'::uuid],
  'entitlements: a user reads only their own'
);
select throws_ok(
  $$insert into public.entitlements (user_id, entitlement_id, active, source)
    values ('33333333-3333-4333-8333-333333333333', 'other_full', true, 'book')$$,
  '42501', null, 'entitlements: a user cannot give themselves access'
);
select throws_ok(
  $$insert into public.entitlements (user_id, entitlement_id, active, source)
    values ('33333333-3333-4333-8333-333333333333', 'test_full', true, 'book')
    on conflict (user_id, entitlement_id) do update set expires_at = null$$,
  '42501', null, 'entitlements: a user cannot upsert their own row'
);
select throws_ok(
  $$update public.entitlements set expires_at = null, active = true$$,
  '42501', null, 'entitlements: a user cannot change their own row'
);
select throws_ok(
  $$delete from public.entitlements$$,
  '42501', null, 'entitlements: a user cannot delete their own row'
);
select throws_ok(
  $$truncate public.entitlements$$,
  '42501', null, 'entitlements: a user cannot empty the table'
);

-- Deletion requests: one, their own, and the user says only who is asking.
select throws_ok(
  $$insert into public.deletion_requests (user_id) values ('22222222-2222-4222-8222-222222222222')$$,
  '42501', null, 'deletion_requests: a user cannot ask for another account to be deleted'
);
select throws_ok(
  $$insert into public.deletion_requests (user_id, status)
    values ('33333333-3333-4333-8333-333333333333', 'processing')$$,
  '42501', null, 'deletion_requests: a user cannot set the status'
);
select throws_ok(
  $$insert into public.deletion_requests (user_id, requested_at)
    values ('33333333-3333-4333-8333-333333333333', now() - interval '29 days')$$,
  '42501', null, 'deletion_requests: a user cannot set the time'
);
select lives_ok(
  $$insert into public.deletion_requests (user_id) values ('33333333-3333-4333-8333-333333333333')$$,
  'deletion_requests: a user can ask for their own account to be deleted'
);
select lives_ok(
  $$insert into public.deletion_requests (user_id) values ('33333333-3333-4333-8333-333333333333')
    on conflict (user_id) do nothing$$,
  'deletion_requests: asking twice is harmless'
);
select is(
  (select array_agg(status) from public.deletion_requests),
  array['requested'],
  'deletion_requests: there is one request, and its owner can read it'
);
select throws_ok(
  $$update public.deletion_requests set status = 'failed'$$,
  '42501', null, 'deletion_requests: a user cannot change their request'
);

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated", "is_anonymous": false}';
select is_empty(
  $$select user_id from public.deletion_requests$$,
  'deletion_requests: another user does not see it'
);

-- The server role can write entitlements.
set local role service_role;
select isnt_empty(
  $$update public.entitlements set active = false
    where user_id = '33333333-3333-4333-8333-333333333333' returning user_id$$,
  'entitlements: the server can change a row'
);

-- Deleting the account removes every row of that user and nobody else's.
reset role;
reset request.jwt.claims;
delete from auth.users where id = '33333333-3333-4333-8333-333333333333';
select is(
  (select (select count(*) from public.profiles where id = '33333333-3333-4333-8333-333333333333')
    + (select count(*) from public.attempts where user_id = '33333333-3333-4333-8333-333333333333')
    + (select count(*) from public.practice_answers where user_id = '33333333-3333-4333-8333-333333333333')
    + (select count(*) from public.flashcard_reviews where user_id = '33333333-3333-4333-8333-333333333333')
    + (select count(*) from public.personal_cards where user_id = '33333333-3333-4333-8333-333333333333')
    + (select count(*) from public.entitlements where user_id = '33333333-3333-4333-8333-333333333333')
    + (select count(*) from public.deletion_requests where user_id = '33333333-3333-4333-8333-333333333333')),
  0::bigint,
  'deleting the auth user deletes all of their rows'
);
select is(
  (select count(*) from public.entitlements),
  1::bigint,
  'another user''s rows stay'
);

select * from finish();
rollback;
