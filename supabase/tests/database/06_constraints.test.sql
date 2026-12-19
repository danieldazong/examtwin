-- Every check constraint refuses what it should, and the app's own values pass.
begin;
select plan(47);

insert into auth.users (id, email, is_anonymous) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.com', false),
  ('22222222-2222-4222-8222-222222222222', 'b@example.com', false);
insert into auth.users (id, is_anonymous) values
  ('33333333-3333-4333-8333-333333333333', true);

-- These run as the table owner, so only the constraint can refuse. Each test names the
-- constraint it expects, so none can pass for the wrong reason.
select throws_ok(
  $$insert into public.profiles
      (id, field_id)
    values
      ('11111111-1111-4111-8111-111111111111', 'Test Field')$$,
  '23514',
  'new row for relation "profiles" violates check constraint "profiles_field_id_check"',
  'profiles: a field id with capitals and a space is refused'
);
select throws_ok(
  $$insert into public.profiles
      (id, field_id)
    values
      ('11111111-1111-4111-8111-111111111111', repeat('a', 65))$$,
  '23514',
  'new row for relation "profiles" violates check constraint "profiles_field_id_check"',
  'profiles: a field id over 64 characters is refused'
);
select throws_ok(
  $$insert into public.profiles
      (id, field_id, current_exam_id)
    values
      ('11111111-1111-4111-8111-111111111111', 'test-field', 'TEST-EXAM')$$,
  '23514',
  'new row for relation "profiles" violates check constraint "profiles_current_exam_id_check"',
  'profiles: a badly formed exam id is refused'
);
select throws_ok(
  $$insert into public.profiles
      (id, field_id, exam_date)
    values
      ('11111111-1111-4111-8111-111111111111', 'test-field', 'infinity')$$,
  '23514',
  'new row for relation "profiles" violates check constraint "profiles_exam_date_check"',
  'profiles: an exam date that never comes is refused'
);
select throws_ok(
  $$insert into public.profiles
      (id, field_id, revision)
    values
      ('11111111-1111-4111-8111-111111111111', 'test-field', 0)$$,
  '23514',
  'new row for relation "profiles" violates check constraint "profiles_revision_check"',
  'profiles: a revision below 1 is refused'
);
select throws_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at)
    values
      ('a0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-F1', 1, 'finished', now())$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_status_check"',
  'attempts: an unknown status is refused'
);
select throws_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at)
    values
      ('a0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', repeat('a', 65), repeat('A', 60), 1, 'in_progress', now())$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_exam_id_check"',
  'attempts: an exam id over 64 characters is refused'
);
select throws_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at)
    values
      ('a0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'test-exam', 'OTHER-EXAM-F1', 1, 'in_progress', now())$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_form_id_check"',
  'attempts: a form id of another exam is refused'
);
select throws_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at)
    values
      ('a0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-', 1, 'in_progress', now())$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_form_id_check"',
  'attempts: a form id that is only the prefix is refused'
);
select throws_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at)
    values
      ('a0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-F1', 0, 'in_progress', now())$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_simulation_number_check"',
  'attempts: a simulation number below 1 is refused'
);
select throws_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at, current_position)
    values
      ('a0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-F1', 1, 'in_progress', now(), 0)$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_current_position_check"',
  'attempts: a position below 1 is refused'
);
select throws_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at, answers)
    values
      ('a0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-F1', 1, 'in_progress', now(), '{}')$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_answers_type_check"',
  'attempts: answers that are not a list are refused'
);
select throws_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at, answers)
    values
      ('a0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-F1', 1, 'in_progress', now(), jsonb_build_array(repeat('x', 262144)))$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_answers_size_check"',
  'attempts: answers over 256 KB are refused'
);
select throws_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at, result)
    values
      ('a0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-F1', 1, 'in_progress', now(), '[]')$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_result_type_check"',
  'attempts: a result that is not an object is refused'
);
select throws_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at, result)
    values
      ('a0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-F1', 1, 'in_progress', now(), jsonb_build_object('x', repeat('x', 262144)))$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_result_size_check"',
  'attempts: a result over 256 KB is refused'
);
select throws_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at, revision)
    values
      ('a0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-F1', 1, 'in_progress', now(), 0)$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_revision_check"',
  'attempts: a revision below 1 is refused'
);
select throws_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at)
    values
      ('a0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-F1', 1, 'in_progress', now() + interval '25 hours')$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_started_at_check"',
  'attempts: a start more than a day ahead is refused'
);
select throws_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at, submitted_at)
    values
      ('a0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-F1', 1, 'in_progress', now(), now() + interval '25 hours')$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_submitted_at_check"',
  'attempts: a submission more than a day ahead is refused'
);
select throws_ok(
  $$insert into public.practice_answers
      (id, user_id, exam_id, question_id, selected_option, correct, answered_at, source)
    values
      ('a0000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'test--exam', 'TEST--EXAM-Q1', 'B', true, now(), 'practice')$$,
  '23514',
  'new row for relation "practice_answers" violates check constraint "practice_answers_exam_id_check"',
  'practice_answers: a badly formed exam id is refused'
);
select throws_ok(
  $$insert into public.practice_answers
      (id, user_id, exam_id, question_id, selected_option, correct, answered_at, source)
    values
      ('a0000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'test-exam', 'test-exam-q1', 'B', true, now(), 'practice')$$,
  '23514',
  'new row for relation "practice_answers" violates check constraint "practice_answers_question_id_check"',
  'practice_answers: a question id in small letters is refused'
);
select throws_ok(
  $$insert into public.practice_answers
      (id, user_id, exam_id, question_id, selected_option, correct, answered_at, source)
    values
      ('a0000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'test-exam', 'OTHER-EXAM-Q1', 'B', true, now(), 'practice')$$,
  '23514',
  'new row for relation "practice_answers" violates check constraint "practice_answers_question_id_check"',
  'practice_answers: a question id of another exam is refused'
);
select throws_ok(
  $$insert into public.practice_answers
      (id, user_id, exam_id, question_id, selected_option, correct, answered_at, source)
    values
      ('a0000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-' || repeat('Q', 55), 'B', true, now(), 'practice')$$,
  '23514',
  'new row for relation "practice_answers" violates check constraint "practice_answers_question_id_check"',
  'practice_answers: a question id over 64 characters is refused'
);
select throws_ok(
  $$insert into public.practice_answers
      (id, user_id, exam_id, question_id, selected_option, correct, answered_at, source)
    values
      ('a0000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-Q1', 'b', true, now(), 'practice')$$,
  '23514',
  'new row for relation "practice_answers" violates check constraint "practice_answers_selected_option_check"',
  'practice_answers: a small option letter is refused'
);
select throws_ok(
  $$insert into public.practice_answers
      (id, user_id, exam_id, question_id, selected_option, correct, answered_at, source)
    values
      ('a0000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-Q1', 'AB', true, now(), 'practice')$$,
  '23514',
  'new row for relation "practice_answers" violates check constraint "practice_answers_selected_option_check"',
  'practice_answers: two option letters are refused'
);
select throws_ok(
  $$insert into public.practice_answers
      (id, user_id, exam_id, question_id, selected_option, correct, answered_at, source)
    values
      ('a0000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-Q1', 'B', true, now(), 'exam')$$,
  '23514',
  'new row for relation "practice_answers" violates check constraint "practice_answers_source_check"',
  'practice_answers: an unknown source is refused'
);
select throws_ok(
  $$insert into public.practice_answers
      (id, user_id, exam_id, question_id, selected_option, correct, answered_at, source)
    values
      ('a0000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-Q1', 'B', true, now() + interval '25 hours', 'practice')$$,
  '23514',
  'new row for relation "practice_answers" violates check constraint "practice_answers_answered_at_check"',
  'practice_answers: an answer more than a day ahead is refused'
);
select throws_ok(
  $$insert into public.flashcard_reviews
      (id, user_id, exam_id, card_id, rating, reviewed_at, source)
    values
      ('a0000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'test-exam', 'OTHER-EXAM-FC1', 'good', now(), 'deck')$$,
  '23514',
  'new row for relation "flashcard_reviews" violates check constraint "flashcard_reviews_card_id_check"',
  'flashcard_reviews: a card id of another exam is refused'
);
select throws_ok(
  $$insert into public.flashcard_reviews
      (id, user_id, exam_id, card_id, rating, reviewed_at, source)
    values
      ('a0000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'test-exam', 'a0000000-0000-4000-8000-000000000004', 'good', now(), 'deck')$$,
  '23514',
  'new row for relation "flashcard_reviews" violates check constraint "flashcard_reviews_card_id_check"',
  'flashcard_reviews: a UUID is refused as a content card id'
);
select throws_ok(
  $$insert into public.flashcard_reviews
      (id, user_id, exam_id, card_id, rating, reviewed_at, source)
    values
      ('a0000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-FC1', 'good', now(), 'my-cards')$$,
  '23514',
  'new row for relation "flashcard_reviews" violates check constraint "flashcard_reviews_card_id_check"',
  'flashcard_reviews: a content card id is refused as a personal card id'
);
select throws_ok(
  $$insert into public.flashcard_reviews
      (id, user_id, exam_id, card_id, rating, reviewed_at, source)
    values
      ('a0000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'Test', 'a0000000-0000-4000-8000-000000000004', 'good', now(), 'my-cards')$$,
  '23514',
  'new row for relation "flashcard_reviews" violates check constraint "flashcard_reviews_exam_id_check"',
  'flashcard_reviews: a badly formed exam id is refused'
);
select throws_ok(
  $$insert into public.flashcard_reviews
      (id, user_id, exam_id, card_id, rating, reviewed_at, source)
    values
      ('a0000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-FC1', 'hard', now(), 'deck')$$,
  '23514',
  'new row for relation "flashcard_reviews" violates check constraint "flashcard_reviews_rating_check"',
  'flashcard_reviews: an unknown rating is refused'
);
select throws_ok(
  $$insert into public.flashcard_reviews
      (id, user_id, exam_id, card_id, rating, reviewed_at, source)
    values
      ('a0000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-FC1', 'good', now(), 'other')$$,
  '23514',
  'new row for relation "flashcard_reviews" violates check constraint "flashcard_reviews_source_check"',
  'flashcard_reviews: an unknown source is refused'
);
select throws_ok(
  $$insert into public.flashcard_reviews
      (id, user_id, exam_id, card_id, rating, reviewed_at, source)
    values
      ('a0000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-FC1', 'good', now() + interval '25 hours', 'deck')$$,
  '23514',
  'new row for relation "flashcard_reviews" violates check constraint "flashcard_reviews_reviewed_at_check"',
  'flashcard_reviews: a review more than a day ahead is refused'
);
select throws_ok(
  $$insert into public.personal_cards
      (id, user_id, exam_id, question_id, created_at)
    values
      ('a0000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'Test', 'TEST-Q1', now())$$,
  '23514',
  'new row for relation "personal_cards" violates check constraint "personal_cards_exam_id_check"',
  'personal_cards: a badly formed exam id is refused'
);
select throws_ok(
  $$insert into public.personal_cards
      (id, user_id, exam_id, question_id, created_at)
    values
      ('a0000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'test-exam', 'Q1', now())$$,
  '23514',
  'new row for relation "personal_cards" violates check constraint "personal_cards_question_id_check"',
  'personal_cards: a question id without the exam prefix is refused'
);
select throws_ok(
  $$insert into public.personal_cards
      (id, user_id, exam_id, question_id, created_at)
    values
      ('a0000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-Q1', now() + interval '25 hours')$$,
  '23514',
  'new row for relation "personal_cards" violates check constraint "personal_cards_created_at_check"',
  'personal_cards: a card made more than a day ahead is refused'
);
select throws_ok(
  $$insert into public.personal_cards
      (id, user_id, exam_id, question_id, created_at, deleted_at)
    values
      ('a0000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-Q1', now(), now() + interval '25 hours')$$,
  '23514',
  'new row for relation "personal_cards" violates check constraint "personal_cards_deleted_at_check"',
  'personal_cards: a removal more than a day ahead is refused'
);
select throws_ok(
  $$insert into public.entitlements
      (user_id, entitlement_id, active, source)
    values
      ('11111111-1111-4111-8111-111111111111', 'Full Access', true, 'book')$$,
  '23514',
  'new row for relation "entitlements" violates check constraint "entitlements_entitlement_id_check"',
  'entitlements: a badly formed entitlement id is refused'
);
select throws_ok(
  $$insert into public.entitlements
      (user_id, entitlement_id, active, source)
    values
      ('11111111-1111-4111-8111-111111111111', 'test_full', true, 'gift')$$,
  '23514',
  'new row for relation "entitlements" violates check constraint "entitlements_source_check"',
  'entitlements: an unknown source is refused'
);
select throws_ok(
  $$insert into public.entitlements
      (user_id, entitlement_id, active, source, updated_at)
    values
      ('11111111-1111-4111-8111-111111111111', 'test_full', true, 'book', now() + interval '25 hours')$$,
  '23514',
  'new row for relation "entitlements" violates check constraint "entitlements_updated_at_check"',
  'entitlements: an update more than a day ahead is refused'
);
select throws_ok(
  $$insert into public.deletion_requests
      (user_id, status)
    values
      ('11111111-1111-4111-8111-111111111111', 'done')$$,
  '23514',
  'new row for relation "deletion_requests" violates check constraint "deletion_requests_status_check"',
  'deletion_requests: an unknown status is refused'
);
select throws_ok(
  $$insert into public.deletion_requests
      (user_id, requested_at)
    values
      ('11111111-1111-4111-8111-111111111111', now() + interval '25 hours')$$,
  '23514',
  'new row for relation "deletion_requests" violates check constraint "deletion_requests_requested_at_check"',
  'deletion_requests: a request more than a day ahead is refused'
);

-- Accepted: values at the limit, and every value the app uses.
select lives_ok(
  $$insert into public.profiles
      (id, field_id, current_exam_id, exam_date)
    values
      ('11111111-1111-4111-8111-111111111111', repeat('a', 64), null, null)$$,
  'profiles: a 64-character field id, no exam and no date are fine'
);
select lives_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at, answers)
    values
      ('a0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-F1', 1, 'in_progress', now() + interval '23 hours', jsonb_build_array(repeat('x', 262140)))$$,
  'attempts: a clock 23 hours ahead and answers of exactly 256 KB are fine'
);
select lives_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at)
    select gen_random_uuid(), '11111111-1111-4111-8111-111111111111', 'test_exam-2', 'TEST_EXAM-2-F1', 1, s, now()
    from unnest(array['in_progress', 'submitted', 'expired_submitted', 'abandoned']) as s$$,
  'attempts: every status of the app is accepted'
);
select lives_ok(
  $$insert into public.practice_answers
      (id, user_id, exam_id, question_id, selected_option, correct, answered_at, source)
    select gen_random_uuid(), '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-Q1', 'A', true, now(), s
    from unnest(array['practice', 'qotd', 'retake', 'domain']) as s$$,
  'practice_answers: every source of the app is accepted'
);
select lives_ok(
  $$insert into public.flashcard_reviews
      (id, user_id, exam_id, card_id, rating, reviewed_at, source)
    select gen_random_uuid(), '11111111-1111-4111-8111-111111111111', 'test-exam', c.card_id, r, now(), c.source
    from unnest(array['again', 'good', 'easy']) as r
    cross join (
      values ('TEST-EXAM-FC1', 'deck'), ('a0000000-0000-4000-8000-000000000004', 'my-cards')
    ) as c (card_id, source)$$,
  'flashcard_reviews: every rating works for content cards and personal cards'
);

select * from finish();
rollback;
