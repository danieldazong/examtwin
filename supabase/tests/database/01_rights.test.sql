-- Which role has which rights, table by table: grants, RLS switched on, no delete policies.
begin;
select plan(22);

select tables_are(
  'public',
  array[
    'attempts',
    'deletion_requests',
    'entitlements',
    'flashcard_reviews',
    'personal_cards',
    'practice_answers',
    'profiles',
    'question_reports'
  ],
  'public holds exactly the known tables: a new one must be added to these tests'
);
select is_empty(
  $$select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
      and not c.relrowsecurity$$,
  'Row Level Security is on for every table in public'
);
select is_empty(
  $$select policyname from pg_policies
    where schemaname = 'public' and (cmd in ('DELETE', 'ALL') or roles <> '{authenticated}')$$,
  'no policy allows a delete, and every policy is for signed-in users only'
);
select ok(
  not has_schema_privilege('authenticated', 'private', 'usage')
    and not has_schema_privilege('anon', 'private', 'usage'),
  'the API roles cannot use the private schema'
);

-- No account: nothing at all.
select table_privs_are(
  'public', 'profiles', 'anon', array[]::text[], 'no account: no rights on profiles'
);
select table_privs_are(
  'public', 'attempts', 'anon', array[]::text[], 'no account: no rights on attempts'
);
select table_privs_are(
  'public', 'practice_answers', 'anon', array[]::text[], 'no account: no rights on practice_answers'
);
select table_privs_are(
  'public', 'flashcard_reviews', 'anon', array[]::text[], 'no account: no rights on flashcard_reviews'
);
select table_privs_are(
  'public', 'personal_cards', 'anon', array[]::text[], 'no account: no rights on personal_cards'
);
select table_privs_are(
  'public', 'entitlements', 'anon', array[]::text[], 'no account: no rights on entitlements'
);
select table_privs_are(
  'public', 'deletion_requests', 'anon', array[]::text[], 'no account: no rights on deletion_requests'
);
select table_privs_are(
  'public', 'question_reports', 'anon', array[]::text[], 'no account: no rights on question_reports'
);

-- Signed in: exactly these rights, so no DELETE and no TRUNCATE (which RLS does not cover).
select table_privs_are(
  'public', 'profiles', 'authenticated', array['SELECT', 'INSERT', 'UPDATE'],
  'signed in: select, insert, update on profiles'
);
select table_privs_are(
  'public', 'attempts', 'authenticated', array['SELECT', 'INSERT', 'UPDATE'],
  'signed in: select, insert, update on attempts'
);
select table_privs_are(
  'public', 'practice_answers', 'authenticated', array['SELECT', 'INSERT'],
  'signed in: select, insert on practice_answers'
);
select table_privs_are(
  'public', 'flashcard_reviews', 'authenticated', array['SELECT', 'INSERT'],
  'signed in: select, insert on flashcard_reviews'
);
select table_privs_are(
  'public', 'personal_cards', 'authenticated', array['SELECT', 'INSERT', 'UPDATE'],
  'signed in: select, insert, update on personal_cards'
);
select table_privs_are(
  'public', 'entitlements', 'authenticated', array['SELECT'],
  'signed in: select on entitlements'
);
select table_privs_are(
  'public', 'deletion_requests', 'authenticated', array['SELECT'],
  'signed in: select on deletion_requests'
);
select ok(
  has_column_privilege('authenticated', 'public.deletion_requests', 'user_id', 'insert')
    and not has_column_privilege('authenticated', 'public.deletion_requests', 'status', 'insert')
    and not has_column_privilege(
      'authenticated', 'public.deletion_requests', 'requested_at', 'insert'
    ),
  'signed in: may fill in only user_id of a deletion request'
);
-- Reports (D82): no table right at all; the columns it may fill in are in 10_question_reports.
select table_privs_are(
  'public', 'question_reports', 'authenticated', array[]::text[],
  'signed in: no read, change or delete on question_reports'
);

-- A table made later (by the role that runs migrations) starts closed.
set local role postgres;
create table public.later_table (id int);
select ok(
  not has_table_privilege('anon', 'public.later_table', 'select')
    and not has_table_privilege('authenticated', 'public.later_table', 'select'),
  'a new table gives the API roles nothing until a migration grants it'
);

select * from finish();
rollback;
