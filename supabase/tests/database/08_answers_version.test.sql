-- PROMPT 022 (D71): attempts.answers takes the plain list and the object with a version, nothing else.
begin;
select plan(21);

insert into auth.users (id, is_anonymous) values
  ('11111111-1111-4111-8111-111111111111', true);

-- Adds one finished attempt with these answers. It runs as the table owner, so only a constraint can
-- refuse it, and each test names the constraint it expects.
create function pg_temp.add_attempt(new_id uuid, new_answers jsonb) returns void
language sql as $$
  insert into public.attempts
    (id, user_id, exam_id, form_id, simulation_number, status, started_at, answers)
  values
    (new_id, '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-F1', 1, 'submitted', now(), new_answers);
$$;

select lives_ok(
  $$select pg_temp.add_attempt('a0000000-0000-4000-8000-000000000001',
    '[{"position": 1, "questionId": "TEST-EXAM-Q1", "selectedIndex": 0, "flagged": false, "answeredAt": 1}]')$$,
  'version 1: a plain list, as PROMPT 021 sent it, is still accepted'
);
select lives_ok(
  $$select pg_temp.add_attempt('a0000000-0000-4000-8000-000000000002', '[]')$$,
  'version 1: an empty list, the default, is still accepted'
);
select lives_ok(
  $$select pg_temp.add_attempt('a0000000-0000-4000-8000-000000000003',
    '{"schemaVersion": 2, "items": [{"position": 1, "questionId": "TEST-EXAM-Q1", "selectedIndex": 0, "flagged": false, "answeredAt": 1}]}')$$,
  'version 2: the object with its version and items is accepted'
);
select lives_ok(
  $$select pg_temp.add_attempt('a0000000-0000-4000-8000-000000000004', '{"schemaVersion": 2, "items": []}')$$,
  'version 2: an empty items list is accepted'
);
select lives_ok(
  $$select pg_temp.add_attempt('a0000000-0000-4000-8000-000000000005', '{"schemaVersion": 3, "items": [], "more": true}')$$,
  'a later version with an items list is accepted: the app decides what it can read'
);

select throws_ok(
  $$select pg_temp.add_attempt('a0000000-0000-4000-8000-000000000006', '{"schemaVersion": 2}')$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_answers_type_check"',
  'an object without an items list is refused'
);
select throws_ok(
  $$select pg_temp.add_attempt('a0000000-0000-4000-8000-000000000006', '{"schemaVersion": 2, "items": {"position": 1}}')$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_answers_type_check"',
  'items that are not a list are refused'
);
select throws_ok(
  $$select pg_temp.add_attempt('a0000000-0000-4000-8000-000000000006', '{"schemaVersion": 2, "items": null}')$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_answers_type_check"',
  'items that are null are refused'
);
select throws_ok(
  $$select pg_temp.add_attempt('a0000000-0000-4000-8000-000000000006', '{"items": []}')$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_answers_type_check"',
  'an object without a version is refused'
);
select throws_ok(
  $$select pg_temp.add_attempt('a0000000-0000-4000-8000-000000000006', '{"schemaVersion": null, "items": []}')$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_answers_type_check"',
  'a version that is null is refused'
);
select throws_ok(
  $$select pg_temp.add_attempt('a0000000-0000-4000-8000-000000000006', '{"schemaVersion": "2", "items": []}')$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_answers_type_check"',
  'a version written as text is refused'
);
select throws_ok(
  $$select pg_temp.add_attempt('a0000000-0000-4000-8000-000000000006', '{"schemaVersion": 2.5, "items": []}')$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_answers_type_check"',
  'a version that is not a whole number is refused'
);
select throws_ok(
  $$select pg_temp.add_attempt('a0000000-0000-4000-8000-000000000006', '{"schemaVersion": 0, "items": []}')$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_answers_type_check"',
  'version 0 is refused'
);
select throws_ok(
  $$select pg_temp.add_attempt('a0000000-0000-4000-8000-000000000006', '{"schemaVersion": -2, "items": []}')$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_answers_type_check"',
  'a version below 0 is refused'
);
select throws_ok(
  $$select pg_temp.add_attempt('a0000000-0000-4000-8000-000000000006', '"text"')$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_answers_type_check"',
  'text is refused'
);
select throws_ok(
  $$select pg_temp.add_attempt('a0000000-0000-4000-8000-000000000006', '5')$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_answers_type_check"',
  'a number is refused'
);
select throws_ok(
  $$select pg_temp.add_attempt('a0000000-0000-4000-8000-000000000006', 'null')$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_answers_type_check"',
  'a JSON null is refused'
);
select throws_ok(
  $$select pg_temp.add_attempt('a0000000-0000-4000-8000-000000000006',
    jsonb_build_object('schemaVersion', 2, 'items', jsonb_build_array(repeat('x', 262144))))$$,
  '23514',
  'new row for relation "attempts" violates check constraint "attempts_answers_size_check"',
  'a version 2 object over 256 KB is refused'
);

-- A phone that sent a plain list may send the same attempt again in the new form.
set local role authenticated;
set local request.jwt.claims to
  '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated", "is_anonymous": true}';
select lives_ok(
  $$insert into public.attempts
      (id, user_id, exam_id, form_id, simulation_number, status, started_at, answers)
    values
      ('a0000000-0000-4000-8000-000000000007', '11111111-1111-4111-8111-111111111111', 'test-exam', 'TEST-EXAM-F1', 1, 'submitted', now(), '{"schemaVersion": 2, "items": []}')$$,
  'a signed-in user can send a version 2 object'
);
select lives_ok(
  $$update public.attempts
    set answers = '{"schemaVersion": 2, "items": []}', revision = 2
    where id = 'a0000000-0000-4000-8000-000000000001'$$,
  'a stored plain list can be replaced by a version 2 object'
);
select is(
  (select answers from public.attempts where id = 'a0000000-0000-4000-8000-000000000001'),
  '{"schemaVersion": 2, "items": []}'::jsonb,
  'the version 2 object is stored as it was sent'
);

select * from finish();
rollback;
