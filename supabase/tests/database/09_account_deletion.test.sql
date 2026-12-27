-- Deleting an account (D74): every table of user data hangs on the sign-in user, so deleting that user
-- removes all of it. A table made later without that link fails the first test.
begin;
select plan(7);

-- Every link from a table of the API to the sign-in user that deletes the row with the user.
create temporary table user_links as
  select t.oid::regclass as name, a.attname as user_column
  from pg_class t
  left join pg_constraint c on c.conrelid = t.oid and c.contype = 'f' and c.confdeltype = 'c'
    and c.confrelid = 'auth.users'::regclass and array_length(c.conkey, 1) = 1
  left join pg_attribute a on a.attrelid = t.oid and a.attnum = c.conkey[1]
  where t.relnamespace = 'public'::regnamespace and t.relkind in ('r', 'p');

select is_empty(
  $$select name from user_links where user_column is null$$,
  'every table is linked to the sign-in user with ON DELETE CASCADE'
);

create function pg_temp.tables_with_rows_of(person uuid) returns bigint language plpgsql as $$
declare
  link record;
  found_rows boolean;
  tables bigint := 0;
begin
  for link in select * from user_links loop
    execute format('select exists (select 1 from %s where %I = $1)', link.name, link.user_column)
      into found_rows using person;
    if found_rows then tables := tables + 1; end if;
  end loop;
  return tables;
end $$;

-- One account with an email and one guest, each with a row in every table.
insert into auth.users (id, email, is_anonymous) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.com', false),
  ('33333333-3333-4333-8333-333333333333', null, true);
insert into public.profiles (id, field_id, current_exam_id, exam_date, revision)
  select id, 'test-field', 'test-exam', '2027-03-01', 1 from auth.users;
insert into public.attempts
    (id, user_id, exam_id, form_id, simulation_number, status, started_at, revision)
  select gen_random_uuid(), id, 'test-exam', 'TEST-EXAM-F1', 1, 'in_progress', now(), 1 from auth.users;
insert into public.practice_answers
    (id, user_id, exam_id, question_id, selected_option, correct, answered_at, source)
  select gen_random_uuid(), id, 'test-exam', 'TEST-EXAM-Q1', 'B', true, now(), 'practice' from auth.users;
insert into public.flashcard_reviews (id, user_id, exam_id, card_id, rating, reviewed_at, source)
  select gen_random_uuid(), id, 'test-exam', 'TEST-EXAM-FC1', 'good', now(), 'deck' from auth.users;
insert into public.personal_cards (id, user_id, exam_id, question_id, created_at)
  select gen_random_uuid(), id, 'test-exam', 'TEST-EXAM-Q1', now() from auth.users;
insert into public.entitlements (user_id, entitlement_id, active, source)
  select id, 'test_full', true, 'subscription' from auth.users;
insert into public.deletion_requests (user_id) select id from auth.users;
insert into public.question_reports (id, user_id, exam_id, question_id, reason)
  select gen_random_uuid(), id, 'test-exam', 'TEST-EXAM-Q1', 'typo' from auth.users;

select is(
  pg_temp.tables_with_rows_of('11111111-1111-4111-8111-111111111111'),
  (select count(*) from user_links),
  'the account with an email has a row in every table'
);
select is(
  pg_temp.tables_with_rows_of('33333333-3333-4333-8333-333333333333'),
  (select count(*) from user_links),
  'the guest has a row in every table'
);

delete from auth.users where id = '33333333-3333-4333-8333-333333333333';
select is(
  pg_temp.tables_with_rows_of('33333333-3333-4333-8333-333333333333'),
  0::bigint,
  'deleting the guest removes its rows from every table, the deletion request included'
);
select is(
  pg_temp.tables_with_rows_of('11111111-1111-4111-8111-111111111111'),
  (select count(*) from user_links),
  'the other account keeps its row in every table'
);

delete from auth.users where id = '11111111-1111-4111-8111-111111111111';
select is(
  pg_temp.tables_with_rows_of('11111111-1111-4111-8111-111111111111'),
  0::bigint,
  'deleting the account with an email removes its rows from every table'
);
select throws_ok(
  $$insert into public.deletion_requests (user_id) values ('11111111-1111-4111-8111-111111111111')$$,
  '23503', null, 'a request for an account that is gone is refused with the code the app knows'
);

select * from finish();
rollback;
