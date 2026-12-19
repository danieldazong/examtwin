-- Logs are add-only, and sending the same thing twice is harmless.
begin;
select plan(23);

insert into auth.users (id, email, is_anonymous) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.com', false),
  ('22222222-2222-4222-8222-222222222222', 'b@example.com', false);
insert into auth.users (id, is_anonymous) values
  ('33333333-3333-4333-8333-333333333333', true);

set local role authenticated;
set local request.jwt.claims to
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated", "is_anonymous": false}';

-- practice_answers: the app sends every row with "on conflict do nothing".
select lives_ok(
  $$insert into public.practice_answers
      (id, user_id, exam_id, question_id, selected_option, correct, answered_at, source)
    values ('a0000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-Q1', 'B', true, now(), 'practice')
    on conflict (id) do nothing$$,
  'practice_answers: a row is added'
);
select lives_ok(
  $$insert into public.practice_answers
      (id, user_id, exam_id, question_id, selected_option, correct, answered_at, source)
    values ('a0000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-Q1', 'C', false, now(), 'practice')
    on conflict (id) do nothing$$,
  'practice_answers: sending the same id again is not an error'
);
select is(
  (select count(*) from public.practice_answers),
  1::bigint,
  'practice_answers: there is still one row'
);
select is(
  (select selected_option from public.practice_answers),
  'B',
  'practice_answers: the first version is kept'
);
select throws_ok(
  $$insert into public.practice_answers
      (id, user_id, exam_id, question_id, selected_option, correct, answered_at, source)
    values ('a0000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-Q1', 'B', true, now(), 'practice')$$,
  '23505', null, 'practice_answers: without the conflict rule the same id is refused, never doubled'
);
select throws_ok(
  $$update public.practice_answers set correct = false$$,
  '42501', null, 'practice_answers: a user cannot change their own log row'
);
select throws_ok(
  $$insert into public.practice_answers
      (id, user_id, exam_id, question_id, selected_option, correct, answered_at, source)
    values ('a0000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-Q1', 'B', true, now(), 'practice')
    on conflict (id) do update set correct = false$$,
  '42501', null, 'practice_answers: an upsert that would change a row is refused'
);
select throws_ok(
  $$delete from public.practice_answers$$,
  '42501', null, 'practice_answers: a user cannot delete their own log row'
);

-- flashcard_reviews: the app sends every row with "on conflict do nothing".
select lives_ok(
  $$insert into public.flashcard_reviews
      (id, user_id, exam_id, card_id, rating, reviewed_at, source)
    values ('a0000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-FC1', 'good', now(), 'deck')
    on conflict (id) do nothing$$,
  'flashcard_reviews: a row is added'
);
select lives_ok(
  $$insert into public.flashcard_reviews
      (id, user_id, exam_id, card_id, rating, reviewed_at, source)
    values ('a0000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-FC1', 'easy', now(), 'deck')
    on conflict (id) do nothing$$,
  'flashcard_reviews: sending the same id again is not an error'
);
select is(
  (select count(*) from public.flashcard_reviews),
  1::bigint,
  'flashcard_reviews: there is still one row'
);
select is(
  (select rating from public.flashcard_reviews),
  'good',
  'flashcard_reviews: the first version is kept'
);
select throws_ok(
  $$insert into public.flashcard_reviews
      (id, user_id, exam_id, card_id, rating, reviewed_at, source)
    values ('a0000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-FC1', 'good', now(), 'deck')$$,
  '23505', null, 'flashcard_reviews: without the conflict rule the same id is refused, never doubled'
);
select throws_ok(
  $$update public.flashcard_reviews set rating = 'again'$$,
  '42501', null, 'flashcard_reviews: a user cannot change their own log row'
);
select throws_ok(
  $$insert into public.flashcard_reviews
      (id, user_id, exam_id, card_id, rating, reviewed_at, source)
    values ('a0000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-FC1', 'good', now(), 'deck')
    on conflict (id) do update set rating = 'again'$$,
  '42501', null, 'flashcard_reviews: an upsert that would change a row is refused'
);
select throws_ok(
  $$delete from public.flashcard_reviews$$,
  '42501', null, 'flashcard_reviews: a user cannot delete their own log row'
);

-- personal_cards: an add sent twice, and an add that arrives again after the removal.
select lives_ok(
  $$insert into public.personal_cards (id, user_id, exam_id, question_id, created_at)
    values ('a0000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-Q1', now())
    on conflict (id) do nothing$$,
  'personal_cards: a card is added'
);
select lives_ok(
  $$insert into public.personal_cards (id, user_id, exam_id, question_id, created_at)
    values ('a0000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-Q1', now())
    on conflict (id) do nothing$$,
  'personal_cards: sending the same add again is not an error'
);
select isnt_empty(
  $$update public.personal_cards set deleted_at = now()
    where id = 'a0000000-0000-4000-8000-000000000004' returning id$$,
  'personal_cards: the card is removed'
);
select lives_ok(
  $$insert into public.personal_cards (id, user_id, exam_id, question_id, created_at)
    values ('a0000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-Q1', now())
    on conflict (id) do nothing$$,
  'personal_cards: a late repeat of the add is not an error'
);
select is(
  (select count(*) from public.personal_cards where deleted_at is not null),
  1::bigint,
  'personal_cards: the card stays removed'
);
select lives_ok(
  $$insert into public.personal_cards (id, user_id, exam_id, question_id, created_at)
    values ('d0000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-Q1', now())$$,
  'personal_cards: the same question can be added again as a new card'
);
select lives_ok(
  $$insert into public.personal_cards (id, user_id, exam_id, question_id, created_at)
    values ('e0000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-Q1', now())$$,
  'personal_cards: two phones may add the same question'
);

select * from finish();
rollback;
