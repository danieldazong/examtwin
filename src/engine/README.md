# src/engine

Pure TypeScript exam engine (PRD section 6). No UI, no storage, no clock, no randomness. Import
everything from `@/engine`. Every exam value comes from the exam config and the form; nothing is
exam-specific here.

## Rules

- Imports only its own files, `@/config/schemas/*` and zod (checked by `__tests__/purity.test.ts`).
- Time is always an argument, `now`, in epoch milliseconds (UTC). The engine never reads the clock
  (D15) and never uses `Math.random`.
- Functions never throw for bad input and never change their inputs. They return
  `{ ok: true, ... }` or `{ ok: false, error | errors }` and new objects.
- Inputs are re-validated with the zod schemas (stored data is not trusted).
- Error messages name positions, ids and counts only, never question text.
- Sessions are plain JSON data (D17): no Map, Set, Date, undefined, functions or class instances.

## API

| Function                                                           | What it does                                                                                                                              |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `validateExamForm(form, examConfig, questionsById)`                | Checks a fixed simulation against its exam and question bank (form and question ids must carry the exam prefix, D22); lists every problem |
| `startSession({ form, examConfig, questionsById, now })`           | Starts an attempt: `endsAt = now + minutes`, items in position order, options in stored order                                             |
| `selectAnswer(session, position, optionIndex, now)`                | Selects or changes an answer                                                                                                              |
| `clearAnswer(session, position, now)`                              | Removes an answer (keeps the flag)                                                                                                        |
| `toggleFlag(session, position, now)`                               | Flags or unflags a position                                                                                                               |
| `submit(session, now)`                                             | `submitted`, or `expired_submitted` with `submittedAt = endsAt` at or after `endsAt`                                                      |
| `abandon(session, now)`                                            | `abandoned` with `abandonedAt = now`; refused with `time_expired` at or after `endsAt`                                                    |
| `getProgress(session)`                                             | Answered, unanswered and flagged counts and positions (review grid); works for every status                                               |
| `remainingMs`, `isExpired`, `shouldAutoSubmit`                     | Timer helpers computed from `endsAt` (never a running counter)                                                                            |
| `timeWarning(remainingMs, thresholds?)`                            | The warning in force (default thresholds 10 and 1 minutes), or null                                                                       |
| `scoreSession(session, examConfig, questionsById)`                 | Score, per-domain and per-subtopic results, readiness, time used and review rows                                                          |
| `pctTenths`, `percent`, `readinessFor`                             | Integer-maths percent (one decimal, half up) and readiness bands (D16)                                                                    |
| `restoreSession({ stored, form, examConfig, questionsById, now })` | Restores a saved session after checking everything; says `mustAutoSubmit` if time ran out                                                 |
| `storedSessionSchema`, `isPlainJson`                               | Strict zod shape of a stored session; the plain-JSON check restoreSession runs before the shape                                           |

Changes are refused with a typed error when the position or option is out of range, the session is
no longer in progress, `now` is before `startedAt` (`invalid_time`) or `now >= endsAt`
(`time_expired`). Scoring an unsubmitted session (`not_submitted`) or an abandoned one
(`abandoned`) is refused.

## Session shape

```ts
{
  schemaVersion: 1,
  examId, formId,             // the exam and form it belongs to
  startedAt, endsAt,          // epoch ms; endsAt = startedAt + minutes
  status,                     // 'in_progress' | 'submitted' | 'expired_submitted' | 'abandoned'
  items: [{ position, questionId, isPretest, options }],   // ordered by position
  answers: [{ selectedIndex, flagged, answeredAt }],        // answers[i] belongs to items[i]
  submittedAt, abandonedAt,   // epoch ms or null
}
```

## Save and restore

Save with `JSON.stringify(session)`. To load, pass the stored string (or the parsed value) to
`restoreSession` with the form, the exam config, the questions and `now`. It never throws and
rejects, with a typed error code:

| Code                  | When                                                                                                        |
| --------------------- | ----------------------------------------------------------------------------------------------------------- |
| `invalid_time`        | `now` is not a whole, non-negative number of milliseconds                                                   |
| `invalid_json`        | Not JSON data: broken JSON text, undefined, NaN, Infinity, Date, Map, Set, class instance                   |
| `invalid_shape`       | Fails the strict stored-session schema (unknown keys, missing fields, wrong types or version)               |
| `invalid_form`        | The form passed in fails `validateExamForm`                                                                 |
| `exam_mismatch`       | The session is for another exam                                                                             |
| `form_mismatch`       | The session is for another form                                                                             |
| `invalid_timestamps`  | `endsAt` is not `startedAt + minutes`, a status time does not fit, or an `answeredAt` is outside the window |
| `item_mismatch`       | Items differ from the form (position, question, pretest flag) or options differ from the bank               |
| `answer_mismatch`     | Answer count differs from item count, or `answeredAt` set without an answer (or the reverse)                |
| `option_out_of_range` | A selected option does not exist                                                                            |

Timestamp rules: `startedAt <= answeredAt < endsAt`, and an answer is never later than
`submittedAt` or `abandonedAt`. `submitted`: `startedAt <= submittedAt < endsAt`.
`expired_submitted`: `submittedAt = endsAt`. `abandoned`: `startedAt <= abandonedAt < endsAt`.

If a restored session is still `in_progress` and `now >= endsAt`, the result is
`{ ok: true, session, mustAutoSubmit: true }`: call `submit(session, now)` at once. It is never
dropped silently.

Not here: the random exam generator and option shuffling (v1.1), practice mode (M5), storage and
sync (data layer, M2).
