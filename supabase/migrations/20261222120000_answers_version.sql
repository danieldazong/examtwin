-- PROMPT 022 (D71): attempts.answers may say which form it has.
--
-- Until now it was a plain list, now read as version 1. The app of PROMPT 022 sends
-- {"schemaVersion": 2, "items": [...]}. This replaces one check with a wider one that accepts both, an
-- owner-approved exception to "migrations only add": no stored row changes, and nothing that was
-- accepted is refused now. The size limit (attempts_answers_size_check) stays as it is.

alter table public.attempts
  drop constraint attempts_answers_type_check,
  add constraint attempts_answers_type_check check (
    case jsonb_typeof(answers)
      when 'array' then true
      when 'object' then
        coalesce(jsonb_typeof(answers -> 'items') = 'array', false)
        and coalesce(jsonb_typeof(answers -> 'schemaVersion') = 'number', false)
        -- A whole number of 1 or more, written as one: 2.5, 2.0 and 0 are refused.
        and (answers ->> 'schemaVersion') ~ '^[1-9][0-9]{0,8}$'
      else false
    end
  );
