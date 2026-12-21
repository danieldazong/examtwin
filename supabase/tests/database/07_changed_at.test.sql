-- PROMPT 021 (D62, D66): changed_at belongs to the server, and ended_at follows its rules.
begin;
select plan(46);

insert into auth.users (id, is_anonymous) values
  ('11111111-1111-4111-8111-111111111111', true);
insert into auth.users (id, email, is_anonymous) values
  ('22222222-2222-4222-8222-222222222222', 'b@example.com', false);

-- 1. A signed-in user cannot choose changed_at, on any table.
set local role authenticated;
set local request.jwt.claims to
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated", "is_anonymous": true}';

select lives_ok(
  $$insert into public.profiles
      (id, field_id, changed_at)
    values
      ('11111111-1111-4111-8111-111111111111', 'test-field', '2001-01-01')$$,
  'profiles: a client that sends changed_at is not refused'
);
select is(
  (select changed_at from public.profiles where id = '11111111-1111-4111-8111-111111111111'),
  now(),
  'profiles: the server sets changed_at itself'
);
select lives_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at, changed_at)
    values
      ('a0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-F1', 1, 'in_progress', now(), '2001-01-01')$$,
  'attempts: a client that sends changed_at is not refused'
);
select is(
  (select changed_at from public.attempts where id = 'a0000000-0000-4000-8000-000000000001'),
  now(),
  'attempts: the server sets changed_at itself'
);
select lives_ok(
  $$insert into public.practice_answers
      (id, user_id, exam_id, question_id, selected_option, correct, answered_at, source, changed_at)
    values
      ('a0000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-Q1', 'A', true, now(), 'practice', '2001-01-01')$$,
  'practice_answers: a client that sends changed_at is not refused'
);
select is(
  (select changed_at from public.practice_answers where id = 'a0000000-0000-4000-8000-000000000002'),
  now(),
  'practice_answers: the server sets changed_at itself'
);
select lives_ok(
  $$insert into public.flashcard_reviews
      (id, user_id, exam_id, card_id, rating, reviewed_at, source, changed_at)
    values
      ('a0000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-FC1', 'good', now(), 'deck', '2001-01-01')$$,
  'flashcard_reviews: a client that sends changed_at is not refused'
);
select is(
  (select changed_at from public.flashcard_reviews where id = 'a0000000-0000-4000-8000-000000000003'),
  now(),
  'flashcard_reviews: the server sets changed_at itself'
);
select lives_ok(
  $$insert into public.personal_cards
      (id, user_id, exam_id, question_id, created_at, changed_at)
    values
      ('a0000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-Q1', now(), '2001-01-01')$$,
  'personal_cards: a client that sends changed_at is not refused'
);
select is(
  (select changed_at from public.personal_cards where id = 'a0000000-0000-4000-8000-000000000004'),
  now(),
  'personal_cards: the server sets changed_at itself'
);
select lives_ok(
  $$update public.profiles set exam_date = '2027-03-01', revision = 2, changed_at = '2099-01-01'
    where id = '11111111-1111-4111-8111-111111111111'$$,
  'profiles: an update that sends changed_at is not refused'
);
select is(
  (select changed_at from public.profiles where id = '11111111-1111-4111-8111-111111111111'),
  now(),
  'profiles: an update cannot choose changed_at either'
);
select lives_ok(
  $$update public.attempts set status = 'submitted', revision = 2, changed_at = '2099-01-01'
    where id = 'a0000000-0000-4000-8000-000000000001'$$,
  'attempts: an update that sends changed_at is not refused'
);
select is(
  (select changed_at from public.attempts where id = 'a0000000-0000-4000-8000-000000000001'),
  now(),
  'attempts: an update cannot choose changed_at either'
);
select lives_ok(
  $$update public.personal_cards set deleted_at = now(), changed_at = '2099-01-01'
    where id = 'a0000000-0000-4000-8000-000000000004'$$,
  'personal_cards: an update that sends changed_at is not refused'
);
select is(
  (select changed_at from public.personal_cards where id = 'a0000000-0000-4000-8000-000000000004'),
  now(),
  'personal_cards: an update cannot choose changed_at either'
);

-- 2. An update moves changed_at forward. now() stands still inside a transaction, so the rows are
-- first made an hour old with this trigger switched off.
reset role;
alter table public.profiles disable trigger c_set_changed_at;
alter table public.profiles disable trigger b_apply_revision;
update public.profiles set changed_at = now() - interval '1 hour';
alter table public.profiles enable trigger c_set_changed_at;
alter table public.profiles enable trigger b_apply_revision;
alter table public.attempts disable trigger c_set_changed_at;
alter table public.attempts disable trigger b_apply_revision;
update public.attempts set changed_at = now() - interval '1 hour';
alter table public.attempts enable trigger c_set_changed_at;
alter table public.attempts enable trigger b_apply_revision;
alter table public.practice_answers disable trigger c_set_changed_at;
update public.practice_answers set changed_at = now() - interval '1 hour';
alter table public.practice_answers enable trigger c_set_changed_at;
alter table public.flashcard_reviews disable trigger c_set_changed_at;
update public.flashcard_reviews set changed_at = now() - interval '1 hour';
alter table public.flashcard_reviews enable trigger c_set_changed_at;
alter table public.personal_cards disable trigger c_set_changed_at;
update public.personal_cards set changed_at = now() - interval '1 hour';
alter table public.personal_cards enable trigger c_set_changed_at;
select is(
  (select changed_at from public.profiles),
  now() - interval '1 hour',
  'self-check: the profiles row is an hour old'
);
select is(
  (select changed_at from public.attempts),
  now() - interval '1 hour',
  'self-check: the attempts row is an hour old'
);
select is(
  (select changed_at from public.practice_answers),
  now() - interval '1 hour',
  'self-check: the practice_answers row is an hour old'
);
select is(
  (select changed_at from public.flashcard_reviews),
  now() - interval '1 hour',
  'self-check: the flashcard_reviews row is an hour old'
);
select is(
  (select changed_at from public.personal_cards),
  now() - interval '1 hour',
  'self-check: the personal_cards row is an hour old'
);
-- An update ignored by its revision (D61) is not a change.
select lives_ok(
  $$update public.profiles set revision = 2$$,
  'profiles: a repeated revision is ignored without an error'
);
select is(
  (select changed_at from public.profiles),
  now() - interval '1 hour',
  'profiles: an ignored update does not move changed_at'
);
select lives_ok(
  $$update public.attempts set revision = 2$$,
  'attempts: a repeated revision is ignored without an error'
);
select is(
  (select changed_at from public.attempts),
  now() - interval '1 hour',
  'attempts: an ignored update does not move changed_at'
);
-- The logs are updated here as the owner: no user can.
update public.profiles set exam_date = null, revision = 3;
select is(
  (select changed_at from public.profiles),
  now(),
  'profiles: an update moves changed_at forward'
);
update public.attempts set current_position = 2, revision = 3;
select is(
  (select changed_at from public.attempts),
  now(),
  'attempts: an update moves changed_at forward'
);
update public.practice_answers set correct = false;
select is(
  (select changed_at from public.practice_answers),
  now(),
  'practice_answers: an update moves changed_at forward'
);
update public.flashcard_reviews set rating = 'easy';
select is(
  (select changed_at from public.flashcard_reviews),
  now(),
  'flashcard_reviews: an update moves changed_at forward'
);
update public.personal_cards set deleted_at = null;
select is(
  (select changed_at from public.personal_cards),
  now(),
  'personal_cards: an update moves changed_at forward'
);

-- 3. A repeated send of a log row changes nothing, changed_at included.
alter table public.practice_answers disable trigger c_set_changed_at;
update public.practice_answers set changed_at = now() - interval '1 hour';
alter table public.practice_answers enable trigger c_set_changed_at;
set local role authenticated;
set local request.jwt.claims to
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated", "is_anonymous": true}';
select lives_ok(
  $$insert into public.practice_answers
      (id, user_id, exam_id, question_id, selected_option, correct, answered_at, source)
    values
      ('a0000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-Q1', 'A', true, now(), 'practice')
    on conflict (id) do nothing$$,
  'practice_answers: the same answer may be sent twice'
);
select is(
  (select changed_at from public.practice_answers),
  now() - interval '1 hour',
  'practice_answers: a repeated send does not move changed_at'
);

-- 4. ended_at.
select throws_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at, ended_at)
    values
      ('a0000000-0000-4000-8000-000000000011', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-F1', 1, 'abandoned', now(), now() - interval '1 second')$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_ended_at_check"',
  'attempts: an end before the start is refused'
);
select throws_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at, ended_at)
    values
      ('a0000000-0000-4000-8000-000000000012', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-F1', 1, 'abandoned', now(), now() + interval '25 hours')$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_ended_at_future_check"',
  'attempts: an end more than a day ahead is refused'
);
select lives_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at, ended_at)
    values
      ('a0000000-0000-4000-8000-000000000013', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-F1', 1, 'abandoned', now(), now())$$,
  'attempts: an end at the moment of the start is fine'
);
select lives_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at, ended_at)
    values
      ('a0000000-0000-4000-8000-000000000014', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-F1', 1, 'submitted', now() - interval '1 hour', null)$$,
  'attempts: an attempt without an end is fine'
);

-- 5. Another user still sees and changes nothing.
set local request.jwt.claims to
  '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated", "is_anonymous": false}';
select is_empty(
  $$select changed_at from public.profiles$$,
  'profiles: another user sees no row, changed_at included'
);
select is_empty(
  $$select changed_at from public.attempts$$,
  'attempts: another user sees no row, changed_at included'
);
select is_empty(
  $$select changed_at from public.practice_answers$$,
  'practice_answers: another user sees no row, changed_at included'
);
select is_empty(
  $$select changed_at from public.flashcard_reviews$$,
  'flashcard_reviews: another user sees no row, changed_at included'
);
select is_empty(
  $$select changed_at from public.personal_cards$$,
  'personal_cards: another user sees no row, changed_at included'
);
select is_empty(
  $$update public.attempts set ended_at = now(), revision = 9 returning id$$,
  'attempts: another user cannot set ended_at'
);

-- 6. The indexes a phone will ask with.
reset role;
select has_index(
  'public', 'attempts', 'attempts_user_changed_idx', array['user_id', 'changed_at', 'id'],
  'attempts: indexed by user, changed_at and id'
);
select has_index(
  'public', 'practice_answers', 'practice_answers_user_changed_idx', array['user_id', 'changed_at', 'id'],
  'practice_answers: indexed by user, changed_at and id'
);
select has_index(
  'public', 'flashcard_reviews', 'flashcard_reviews_user_changed_idx', array['user_id', 'changed_at', 'id'],
  'flashcard_reviews: indexed by user, changed_at and id'
);
select has_index(
  'public', 'personal_cards', 'personal_cards_user_changed_idx', array['user_id', 'changed_at', 'id'],
  'personal_cards: indexed by user, changed_at and id'
);

select * from finish();
rollback;
