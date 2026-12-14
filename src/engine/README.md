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

## API

| Function                                                 | What it does                                                                                  |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `validateExamForm(form, examConfig, questionsById)`      | Checks a fixed simulation against its exam and question bank; lists every problem             |
| `startSession({ form, examConfig, questionsById, now })` | Starts an attempt: `endsAt = now + minutes`, items in position order, options in stored order |
| `selectAnswer(session, position, optionIndex, now)`      | Selects or changes an answer                                                                  |
| `clearAnswer(session, position, now)`                    | Removes an answer (keeps the flag)                                                            |
| `toggleFlag(session, position, now)`                     | Flags or unflags a position                                                                   |
| `submit(session, now)`                                   | `submitted`, or `expired_submitted` with `submittedAt = endsAt` at or after `endsAt`          |
| `getProgress(session)`                                   | Answered, unanswered and flagged counts and positions (review grid)                           |
| `remainingMs`, `isExpired`, `shouldAutoSubmit`           | Timer helpers computed from `endsAt` (never a running counter)                                |
| `timeWarning(remainingMs, thresholds?)`                  | The warning in force (default thresholds 10 and 1 minutes), or null                           |
| `scoreSession(session, examConfig, questionsById)`       | Score, per-domain and per-subtopic results, readiness, time used and review rows              |
| `pctTenths`, `percent`, `readinessFor`                   | Integer-maths percent (one decimal, half up) and readiness bands (D16)                        |

Changes are refused with a typed error when the position or option is out of range, the session is
no longer in progress, or `now >= endsAt`. Scoring an unsubmitted session is refused.

Not here: the random exam generator and option shuffling (v1.1), practice mode (M5), storage and
sync (data layer).
