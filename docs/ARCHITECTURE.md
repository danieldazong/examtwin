# Architecture

Source: PRD sections 6, 7 and 13. Section 13 overrides earlier sections. This describes the target
design. Built so far: the config system and the exam engine (below). Everything else is not built
yet.

## Principles

- One engine, many exams. Exam and field values live in `/exams` and `/fields` configs, validated
  with zod (D6). No exam values in `/src`.
- Offline-first (D4). The phone's SQLite database is the working copy; Supabase is the source of
  truth for accounts, access and premium content.
- The server decides access (D1, D2). The app never writes `entitlements`.
- Layers are strict: screens -> stores/engine -> repositories -> storage.

## Components

| Component              | Location         | Responsibility                                                                                                                   |
| ---------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Screens and navigation | `src/app`        | Expo Router routes only, no business logic                                                                                       |
| Exam engine            | `src/engine`     | Pure TypeScript: build exams, timer (`ends_at - now`), scoring. No UI, no database. Handler per `question_type` and per `format` |
| Data layer             | `src/data`       | Repositories over expo-sqlite (Drizzle) and Supabase, plus the sync outbox. The only layer that touches storage                  |
| State                  | `src/store`      | Zustand: screen and session state only (D11)                                                                                     |
| UI components          | `src/components` | Reusable components that follow `design/`                                                                                        |
| Config loader          | `src/config`     | Loads and zod-validates the active field and exam configs                                                                        |
| Shared utilities       | `src/lib`        | Dates, IDs, logging, errors                                                                                                      |
| Strings                | `src/strings`    | All user-facing text                                                                                                             |
| Exam content           | `exams/<exam>`   | `exam.config.ts` and the free starter bank                                                                                       |
| Field apps             | `fields/<field>` | Branding, store product IDs, list of exams                                                                                       |
| Backend                | `supabase`       | Migrations, RLS policies, edge functions, SQL tests                                                                              |
| Website                | `website`        | Astro on Cloudflare Pages: home, legal, support, delete account, book redemption                                                 |
| Content tooling        | `scripts`        | Import, validate and export the question bank                                                                                    |

External services: Supabase (Postgres, Auth, Storage, Edge Functions), RevenueCat, Sentry, PostHog,
Resend (auth emails via Supabase SMTP), EAS (build, submit, update), GitHub Actions (CI).

## Config system (built in PROMPT 004)

Every exam and field value comes from a config file, checked with zod (D6). `/src` holds only the
schemas and the loader; it never names a real exam or field.

| Part            | Location                            | What it does                                                                                                                                   |
| --------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Exam schema     | `src/config/schemas/examConfig.ts`  | Counts, minutes, options, simulations, free tier, readiness bands, disclaimer, domains and subtopics, plus cross-field rules                   |
| Field schema    | `src/config/schemas/fieldConfig.ts` | App name, exam list, RevenueCat entitlement and product ids, support email                                                                     |
| Question schema | `src/config/schemas/question.ts`    | PRD section 5 format, plus `validateQuestionForExam` (exam, domain, subtopic and option count match the exam)                                  |
| Exam configs    | `exams/<id>/exam.config.ts`         | One per exam, typed with `satisfies ExamConfig`                                                                                                |
| Field configs   | `fields/<id>/field.config.ts`       | One per field app, typed with `satisfies FieldConfig`                                                                                          |
| Registries      | `exams/index.ts`, `fields/index.ts` | Plain objects keyed by id, with static imports (D13). `fields/index.ts` also names the default field                                           |
| Loader          | `src/config/activeField.ts`         | Reads `EXPO_PUBLIC_FIELD_ID`, validates the field and every exam it lists, and returns typed configs or throws one error listing every problem |

Rules:

- Types are inferred from the zod schemas (`z.infer`); they are never written by hand.
- Config objects are strict: an unknown key is an error, so typos and stray values (such as a key
  that does not belong in a config) fail loudly. Configs hold public identifiers only, never secrets.
- The loader looks ids up as own properties only, cuts long ids short in error messages, and reads
  no environment value other than `EXPO_PUBLIC_FIELD_ID`.
- An exam's `blueprintVerified` flag stays `false` until its domains and subtopics are checked
  against the exam body's official outline (D14).
- Path aliases: `@/*` (src), `@exams/*` and `@fields/*`, in `tsconfig.json` and the Jest mapper.
  Metro resolves them through Expo's tsconfig paths support.
- Tests that name real exams or fields live in `test/config/`; the fake exam fixture lives in
  `test/fixtures/`. Nothing in `test/` is imported by the app, so it is not bundled.

Adding a new exam:

1. Create `exams/<id>/exam.config.ts` exporting a config that `satisfies ExamConfig`, with
   `blueprintVerified: false` and the exam's own disclaimer.
2. Add it to `exams/index.ts` under the same id.
3. Add the id to the `examIds` of the field app that carries it.
4. Run `npm run check`. The shipped-config tests validate every registry entry.

Adding a new field app:

1. Create `fields/<id>/field.config.ts` exporting a config that `satisfies FieldConfig`.
2. Add it to `fields/index.ts` under the same id.
3. Build with `EXPO_PUBLIC_FIELD_ID=<id>` (EAS build profiles will set this in a later milestone).

## Exam engine (built in PROMPT 005, completed in PROMPT 006)

`src/engine` is pure TypeScript (PRD section 6). It imports only its own files, the config
schemas and zod: no React, React Native, Expo, SQLite or Supabase. The API is listed in
`src/engine/README.md`.

### Session lifecycle

1. `validateExamForm` checks a fixed simulation against its exam config and question bank: exam
   id, form number, item count, positions 1..N, pretest count, duplicate questions, every question
   valid and for this exam, scored count per domain, and the `isFree` flag. It lists every problem
   and never throws.
2. `startSession` refuses any invalid form. It sets `startedAt = now` and
   `endsAt = now + minutes`, orders items by position and keeps options in stored order. The
   session holds no correct answers, so nothing is revealed during the exam.
3. `selectAnswer`, `clearAnswer` and `toggleFlag` return a new session. They are refused (typed
   error) for an out-of-range position or option, a session that is no longer `in_progress`,
   `now < startedAt` or `now >= endsAt`.
4. `submit` sets `submitted` with `submittedAt = now`, or `expired_submitted` with
   `submittedAt = endsAt` when `now >= endsAt` (auto-submit). A second submit is refused.
5. `abandon` sets `abandoned` with `abandonedAt = now` (PRD F1, "Abandon exam"). It is allowed
   only while `in_progress` and before `endsAt`. At or after `endsAt` it returns `time_expired`,
   so the caller auto-submits instead and the timed-out result is kept.
6. `scoreSession` scores a submitted session. In-progress (`not_submitted`) and abandoned
   (`abandoned`) sessions are refused. `getProgress` works for every status.

```text
in_progress --submit (now < endsAt)--> submitted
in_progress --submit (now >= endsAt)--> expired_submitted   (submittedAt = endsAt)
in_progress --abandon (now < endsAt)--> abandoned           (never scored)
```

### Session persistence and restore (D17)

Sessions are plain JSON data and are never changed in place: no Map, Set, Date, undefined values,
functions or class instances. Answers are an array aligned with the items (`answers[i]` belongs to
`items[i]`), and every session carries `schemaVersion: 1` so later shape changes can be migrated.
Saving is `JSON.stringify(session)`.

`restoreSession({ stored, form, examConfig, questionsById, now })` treats the stored value as
untrusted and never throws. In order, it checks:

1. `now` is valid, and the stored value is plain JSON data (a string is parsed first; nesting is
   limited to 32 levels).
2. The strict stored-session schema (unknown keys, missing fields, wrong types or version fail).
3. The form passes `validateExamForm`; the session's exam and form ids match.
4. `endsAt = startedAt + minutes`, and `submittedAt` and `abandonedAt` fit the status.
5. Every item matches the form (position, question, pretest flag) and the current options.
6. Every answer: option in range, `answeredAt` set exactly when an option is selected, and
   `startedAt <= answeredAt < endsAt` and not after `submittedAt` or `abandonedAt`.

A valid in-progress session with `now >= endsAt` comes back with `mustAutoSubmit: true`; the
caller submits it at once, so it is never dropped. The data layer (M2) will store sessions in
SQLite through a repository and call `restoreSession` on load.

### Time handling (D15)

- Every function that depends on time takes `now` (epoch milliseconds, UTC). The engine never
  reads the clock and never uses randomness; a test scans the source for `Date.now`, `new Date()`
  and `Math.random`.
- Time left is always `endsAt - now` (`remainingMs`, never negative), never a running counter.
- `shouldAutoSubmit` is true for an in-progress session at or after `endsAt`; the app checks it on
  open and on every tick.
- `timeWarning` returns the warning in force: with the default thresholds (10 and 1 minutes), 10
  from 10:00 down to just above 1:00, then 1 from 1:00 to 0.

### Scoring rules (D16)

- Only scored (non-pretest) items count. Unanswered counts as wrong.
- Percentages have one decimal, rounded half up, computed in whole tenths with integer maths, so 60
  of 80 is exactly 75.0.
- Readiness compares whole tenths with the config's bands: at or above `ready` is `ready`, at or
  above `close` is `close`, otherwise `not_ready`. It is an estimate, never a scaled score.
- Domains are reported in config order; subtopics in config order, only those with scored items.
  Domain and subtopic totals add up to the overall totals.
- The report also has time used (`submittedAt - startedAt`), average seconds per answered question
  (null if none) and one review row per item (selected and correct index, result, pretest, flag).
- Stored questions are re-validated before scoring.

## Local data layer (built in PROMPT 007)

The phone's database is SQLite through expo-sqlite, with Drizzle ORM for typed queries and
migrations. Only `src/data` touches it, and lint enforces that (D20).

### Layout

| Path                        | What it is                                                                           |
| --------------------------- | ------------------------------------------------------------------------------------ |
| `src/data/db/schema.ts`     | Drizzle table definitions (the source for migrations)                                |
| `src/data/db/migrations/`   | Generated by drizzle-kit: SQL files, `meta/` snapshots and journal, `migrations.js`  |
| `src/data/db/migrations.ts` | Typed access to the bundled migrations                                               |
| `src/data/db/client.ts`     | `openAppDatabase()`: opens `examtwin.db`, WAL mode, foreign keys on, runs migrations |
| `src/data/db/database.ts`   | `AppDatabase`: Drizzle's synchronous SQLite base type that repositories accept       |
| `src/data/repositories/`    | Content, attempt, user exam, outbox, practice and flashcard repositories             |
| `src/data/services/`        | Exam session, practice (PROMPT 015) and flashcard (PROMPT 016) services; access      |
| `src/data/diagnostics.ts`   | Developer-only database checks; `deviceDiagnostics.ts` runs them on the phone        |
| `src/data/ids.ts`           | `uuidGenerator` (expo-crypto `randomUUID`); tests inject deterministic ids           |

### Tables (migrations 0000_init to 0008_downloads)

Column names are snake_case, times are epoch-millisecond integers, structured fields are TEXT JSON
and booleans are 0/1 integers with CHECK constraints.

| Table               | Key                     | Notes                                                                                     |
| ------------------- | ----------------------- | ----------------------------------------------------------------------------------------- |
| `content_versions`  | `exam_id`               | Installed bank version and tier (`free` or `premium`)                                     |
| `questions`         | `id`                    | One row per question; options in `options_json`; indexes on exam and exam/domain/subtopic |
| `exam_forms`        | `id`                    | Unique (`exam_id`, `number`)                                                              |
| `exam_form_items`   | (`form_id`, `position`) | FK to forms (cascade delete) and questions; unique (`form_id`, `question_id`)             |
| `attempts`          | `id` (UUID)             | `session_json` (engine session, D17) plus summary columns; score in tenths                |
| `user_exams`        | `exam_id`               | Partial unique index: at most one row with `is_current = 1`                               |
| `outbox`            | `id` (UUID)             | Changes for the server (D4); see "Outbox" and "Upload sync" below                         |
| `sync_profile`      | `id` (always 1)         | The revision of the exam choice and date last queued or taken from the server (D61)       |
| `sync_account`      | `id` (always 1)         | Whose data this is, and when it was last downloaded (D73)                                 |
| `sync_downloads`    | `table_name`            | Per server table: the cursor, and the rows and skipped rows of the last run (D72)         |
| `practice_answers`  | `id` (UUID)             | One row per checked practice or Question of the Day answer (D45); only ever added         |
| `flashcards`        | `id`                    | Content flashcards (D51) with their content `position`; index on exam/domain/position     |
| `flashcard_reviews` | `id` (UUID)             | One row per card rating (D52); only ever added; boxes and due dates are derived           |
| `personal_cards`    | `id` (UUID)             | My cards (D54): a link to a question ID only; unique (`exam_id`, `question_id`)           |

Migration 0001 added `dedupe_key`, `next_attempt_at` and `sent_at` to `outbox`, with a partial unique
index on `dedupe_key` where `status = 'pending'`. Migration 0002 added `attempts.current_position`
(nullable integer): the question the exam screen shows, so the app reopens on it (D37).
Migration 0003 added `attempts.result_json` (nullable TEXT): the immutable result summary of a
submitted simulation (D42), validated by `attemptResultSchema` in
`src/data/services/attemptResult.ts`. Migration 0004 added the `practice_answers` table (a new
table only, D45): `exam_id`, `question_id`, `selected_index`, `is_correct` (0/1), `answered_at` (UTC
ms) and `source` (`practice`, `qotd`, `retake` or `domain`, CHECK constraint), with indexes on
(`exam_id`, `answered_at`) and `question_id`.
Migration 0005 added three new tables only: `flashcards` (`exam_id`, `domain`, `subtopic`
(nullable), `front`, `back`, `hint` (nullable), `status` (`draft` or `approved`) and `position`),
`flashcard_reviews` (`exam_id`, `card_id`, `rating` (`again`, `good` or `easy`), `reviewed_at` (UTC
ms) and `source` (`deck` or `my-cards`), with indexes on (`exam_id`, `reviewed_at`) and `card_id`)
and `personal_cards` (`exam_id`, `question_id`, `created_at`).
Migration 0006 only adds: `outbox.revision` and `attempts.revision` (integers, 1 for every existing
row) and the `sync_profile` table (PROMPT 021). Migration 0007 adds `outbox.failed_rounds` and
`outbox.failed_version` (PROMPT 021.1, D69). Migration 0008 adds two new tables only, `sync_account` and
`sync_downloads` (PROMPT 022).

`questions` also stores `reviewed_by`, so a stored question can be re-validated with the
question schema (reviewed and live questions need a reviewer).

### Repositories

Every repository is created with the database as a parameter (`createXRepository({ db, ... })`),
so the same code runs on the phone and in Jest. Time and ids are passed in; repositories never read
the clock or use randomness. Every write is validated first and every read is validated again;
results are typed (`{ ok: true, ... }` or `{ ok: false, error: { code, message, problems? } }`).
Error messages name ids, positions and counts only; database driver messages are never passed on,
because Drizzle includes query parameters (which can hold question text) in them.

- **Content** (`createContentRepository({ db, clock, getExamConfig })`):
  `replaceExamContent(examId, { questions, forms }, bankVersion, tier)` validates every question
  (`questionSchema`, `validateQuestionForExam`) and every form (`validateExamForm`), then in one
  transaction deletes the exam's forms (items cascade) and questions and writes the new bank and
  version. Any problem means nothing is written. `getQuestionsByIds` returns only valid questions
  and reports missing ids and invalid stored rows separately. `getForm`, `getFormById`,
  `listForms` and `getContentVersion` validate what they read.
- **Attempts** (`createAttemptRepository({ db })`): `saveSession(session, { id, now, scorePct? })`
  upserts by id after checking the session shape; a finished attempt cannot be changed and an id
  cannot be reused for another session. `getAttempt` and `getActiveSimulation` load the form and
  questions (validated), restore the session with `restoreSession` and check the summary columns
  match it; the result includes `mustAutoSubmit`. `getSummary` and `getActiveSummary` read the
  summary columns only (no restore). `listAttempts` returns summaries only.
- **User exams** (`createUserExamRepository({ db })`): `setCurrentExam` clears the old current
  exam and sets the new one in one transaction; `getCurrentExam`; `setExamDate` accepts a real
  `YYYY-MM-DD` date or null.
- **Outbox** (`createOutboxRepository({ db })`): see below.

### Outbox and coalescing (D23)

The outbox holds changes waiting to be sent to the server. Nothing here uses the network: see
"Upload sync" for the sender.

- Events are validated with a versioned zod schema before writing and again when read. The first
  event is `attempt.snapshot` version 1: attemptId, examId, formId, status, startedAt, endsAt,
  submittedAt, abandonedAt, scorePct and `answers[{ position, questionId, selectedIndex, flagged,
answeredAt }]`. Ids, positions, indexes and times only: no question text, no personal data.
  PROMPT 015 adds `practice.answer` version 1 (entity `practice_answer`, operation `insert`, no
  dedupe key): answerId, examId, questionId, selectedIndex, isCorrect, answeredAt and source.
  PROMPT 016 adds `flashcard.review` (entity `flashcard_review`, operation `insert`: reviewId,
  examId, cardId, rating, reviewedAt, source), `personal_card.add` (entity `personal_card`,
  operation `insert`: cardId, examId, questionId, createdAt) and `personal_card.remove` (operation
  `delete`: cardId, examId, removedAt), all version 1 with no dedupe key and no card text.
  PROMPT 021 adds `profile.update` version 1 (entity `profile`, operation `update`, dedupe key
  `profile:current`): currentExamId, examDate, revision and changedAt.
  PROMPT 024.2 adds `question_report.add` version 1 (entity `question_report`, operation `insert`, no
  dedupe key, D82): reportId, examId, questionId, reason, comment (or null), contentVersion and createdAt.
  It lives only in the outbox: there is no reports table on the phone. `reportService` saves it, and the
  sync sends it to `question_reports` with a plain insert. A limit answer makes it wait (`postpone`), and a
  duplicate counts as sent.
- `enqueue(event, { dedupeKey, now, id })`: if a PENDING row has the same dedupe key, its payload
  is replaced (coalescing), its revision goes up by one, earlier failures are forgotten and it
  keeps its place in the queue; otherwise a new row is inserted.
  Sent and failed rows are never coalesced into. The partial unique index makes a second pending
  row with the same key impossible.
- `listDue(now, limit)`: pending rows with no retry time or one that is due, oldest first. Rows
  whose stored payload no longer validates are reported separately and never returned as events.
- `listSendable(now, limit)`: the same without simulations in progress, and with each revision.
- `markSent([{ id, revision }], now)` records `sent_at`, but only where the revision is still the one
  that was sent. `markFailed(id, safeErrorCode, now)` counts the attempt and schedules the retry: 30 s,
  1 min, 2 min, 4 min, ... capped at 30 min; after 10 attempts (3 for the sender) the row becomes
  `failed`. Error codes are short machine codes, never driver messages.
- `purgeSent(olderThan)` deletes sent rows sent before the cut-off.

### Exam session service

`createExamSessionService({ db, clock, newId, getExamConfig, accessPolicy? })` in
`src/data/services/examSessionService.ts` is the only place that combines the engine with the
repositories. Screens will call it (M3); they never call the engine and the database separately.

| Operation                                | What it does                                                                                                                                                                                                                                            |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `openSimulation(attemptId)`              | For the question screen: the session, the saved question (or 1) and the question stems only (no correct answers, explanations or unscored marks). Submits an attempt whose time ran out first (`time_expired_submitted`)                                |
| `applyActions(attemptId, actions)`       | Applies select, clear, flag (with the wanted state) and goto in order and saves in ONE transaction: the session and its coalesced snapshot when it changed, and `current_position`. Nothing is written if any action is invalid or a write fails (D37)  |
| `endActiveAndStart(examId, n, activeId)` | Abandons the running simulation and starts N in one transaction, both with snapshots (D35). Refused with `active_changed` if a different attempt runs by then                                                                                           |
| `startSimulation(examId, formNumber)`    | Loads and validates the form and its questions, asks the access policy, refuses `active_exists` if a simulation is in progress, starts the engine session, then saves it and enqueues its snapshot in one transaction                                   |
| `resumeActive(examId)`                   | Returns the in-progress simulation, or null. If time is up it submits it (`expired_submitted`), scores it, saves it with the score and the final snapshot, and returns it marked `autoSubmitted`                                                        |
| `answer`, `clearAnswer`, `toggleFlag`    | Apply the engine change and save at once (write-through), coalescing the pending snapshot. If time is up they submit the attempt instead and return `time_expired_submitted` with the score                                                             |
| `submit(attemptId)`                      | Submit, score, save with the score, the result summary (D42) and the final snapshot, atomically. Submitting twice is refused                                                                                                                            |
| `abandon(attemptId)`                     | Abandons an attempt in progress; after time is up it auto-submits instead                                                                                                                                                                               |
| `getResult(attemptId)`                   | Re-scores the restored session and checks it against the stored score (`score_mismatch` if they differ). A stored score is never trusted alone                                                                                                          |
| `getAttemptResult(attemptId)`            | The stored result summary (D42). For an attempt submitted before migration 0003 it computes the summary once from the session and current questions, checks it against the stored score and saves it. `not_in_progress`/`not_scored` for other attempts |

**Atomic writes (D23).** The attempt and its snapshot are written in one SQLite transaction. The
repositories run inside it (their own transactions become savepoints); any failure rolls back
both writes.

**Clock policy (D24).** Every operation uses `effectiveNow = max(clock(), latest recorded time)`.
The latest recorded time is the largest of startedAt, any answeredAt, submittedAt, abandonedAt
and the attempt's last save time. So a clock set back never times an answer before an earlier one
or before the start, and a clock set forward is honoured, which can only end the exam sooner.

**Access policy (D25).** `AccessPolicy.canStartForm(examId, form)` returns `{ allowed: true }` or
a typed denial. The default `freeFormsOnlyPolicy` allows only forms with `isFree = true`
(`premium_required` otherwise). Premium access replaces it in M8, after a server-side check (D1).

Errors are typed (`invalid_input`, `unknown_exam`, `form_not_found`, `access_denied`,
`active_exists`, `not_found`, `not_in_progress`, `not_scored`, `time_expired_submitted`,
`score_mismatch`, `content_missing`, `invalid_content`, `invalid_stored_data`,
`storage_error`, ...) and never contain question text or driver messages.

### Diagnostics (developer only)

`src/app/dev/diagnostics.tsx` is reachable only when `__DEV__` is true; in a production build the
route redirects to `/`, and the home screen's "Diagnostics" link is hidden. The screen calls
`runDeviceDiagnostics()` from `src/data/deviceDiagnostics.ts` and never touches Drizzle or
expo-sqlite. `runDiagnostics` (`src/data/diagnostics.ts`, tested on sql.js) checks, in order: the
active field and exams load (`loadActiveField`), the database opens, every bundled migration is
applied (by tag), `PRAGMA foreign_keys = 1`, `PRAGMA journal_mode = wal`, every schema table
exists, and a write and read round trip through `userExamRepository.setCurrentExam` with the
active exam, after which the `user_exams` rows are restored exactly. Each check is PASS or FAIL
with a reason code; the text lives in `src/strings/dev.ts`.

Since PROMPT 020.1:

- Diagnostics opens a connection of its own (`openAppDatabaseConnection(name, { shared: false })`) and
  closes it after every run. expo-sqlite otherwise gives every caller that opens the same file the same
  connection, so a statement left unfinished in one place stops saving everywhere.
- Rows are read with `db.all(sql...)`, never with Drizzle's raw `db.get(sql...)`, which leaves its
  statement unfinished. ESLint forbids it in `src`. The query builder's `.get()` is fine.
- In development builds a failed check also shows, and logs, what the database said
  (`src/data/databaseErrorText.ts`): the innermost error only, masked by the logger, at most 200
  characters. Drizzle's outer message is never used: it can hold the query and its values.

Below it, the Backend section (PROMPT 020, `src/screens/dev/BackendDiagnostics.tsx`) shows: configured,
key type safe, session (none, guest or email), the first 8 characters of the user id, the last
successful server contact since the app was opened, and whether the user's own `profiles` row can be
read. It never shows a token, a key or an address.

### Migrations

`drizzle.config.ts` uses `dialect: 'sqlite'` and `driver: 'expo'`, so drizzle-kit also writes
`migrations.js`. Babel (`babel-plugin-inline-import`) inlines the `.sql` files as strings and
Metro resolves the `sql` extension, so migrations are part of the app bundle. On open,
`openAppDatabase` runs Drizzle's `migrate`, which records applied migrations in
`__drizzle_migrations` and skips them next time. How to add a migration: docs/DEPLOYMENT.md.

### Test driver (D19)

Jest cannot load expo-sqlite (native code), so database tests use sql.js (SQLite compiled to
WebAssembly) through `drizzle-orm/sql-js`. Each test gets a fresh in-memory database with WAL and
foreign keys on (the phone's settings), and the same bundled migrations are applied with the same `migrate` function the
phone uses.

The app opens the database only from the developer diagnostics screen; exam screens are wired to
the session service in M3 and M4.

## Theme and component system (built in PROMPT 009)

### Theme (D26)

`src/theme/tokens.ts` holds the design tokens from `design/examtwin_design_system.md` and is the
only file in `src` with raw colour values:

- **Colours** named by meaning: `primary` (navy), `accent` (yellow), `surface` (canvas),
  `surfaceCard` (white), `onSurface`, `onSurfaceVariant`, `outline`, `success`, `error`,
  `streak`, each with its `on...` and `...Container` partners.
- **Type scale**: 14 variants (`displayLg` ... `monoSm`), each with a role (heading, body, mono),
  weight, size, line height and letter spacing.
- **Spacing** (4/8 rhythm, 16 pt page margin), **radii** (8 to 24 and full), **motion** (120,
  220 and 150 ms) and **layout** (44 pt touch target, font scaling capped at 2x, disabled opacity).

`createTheme(colors, { mode, customFonts })` turns them into a `Theme` with ready-to-use text
styles and elevation (soft navy-tinted shadows). `ThemeProvider` (in `src/app/_layout.tsx`)
provides it and `useTheme()` reads it. There is one light theme; a dark theme is another colour
set with the same names, so components do not change.

### Fonts and icons (D27)

The root layout keeps the splash screen up while `useAppFonts()` loads the six bundled font files
(one import per weight, so unused weights stay out of the bundle). On an error, or after 4
seconds, it falls back to system fonts with the same weights and logs a short safe message; the
app never waits on fonts. `src/components/Icon.tsx` maps semantic names (`flag`, `timer`,
`check`, `cross`, `review-grid`, ...) to bundled Material icons. Icons are decorative unless
given a label; icon-only buttons must have one (enforced by types).

### Components

`src/components` holds the shared components (listed in `src/components/README.md`). They are
token-driven, take all text from props or `src/strings`, have accessibility roles and labels,
scale with the system font size and have 44 pt touch targets. Correct and incorrect answers
always pair colour with an icon. Default text for state views lives in
`src/strings/components.ts`.

### Developer gallery

`src/app/dev/components.tsx` shows every component in every state for checking against the
Stitch designs on a phone. Like Diagnostics it redirects to `/` unless `__DEV__` is true, and the
home screen links to it only in development builds.

### Contrast (D28)

`test/theme/contrast.test.ts` checks every intended token pair against WCAG 2.2 minimums. Design
pairs that fail are reported to the owner, not changed (see docs/DEVELOPMENT_STATUS.md).

## App shell (built in PROMPT 010)

### Start-up sequence

`src/app/_layout.tsx` keeps the splash screen up and runs, in order:

1. Fonts (`useAppFonts`, D27): loaded, or system fonts after an error or 4 s.
2. `loadActiveField()`: the field config and its exams, validated with zod.
3. `openAppData()` (src/data): opens the database, applies migrations and builds the repositories
   and the exam session service on that one connection.
4. The service container is built and provided (`ServicesProvider`).
5. The splash screen hides, in every outcome.

The sequence after fonts is `bootstrap()` in `src/bootstrap/bootstrap.ts`; it never throws.
An invalid config shows a fatal screen with a safe message and no retry. A database open or
migration failure shows an error screen with Retry, which runs the sequence again. Error details
and logs appear only in development builds; production shows no stack traces, file paths or driver
messages.

### Service container

`useServices()` (`src/bootstrap`) is the only way screens reach app services: the clock (D29), the
uuid generator (expo-crypto), the field and exam configs (`getExamConfig`), the access policy
(D25), the repositories and the exam session service bound to the opened database, the
diagnostics runner, the account service (PROMPT 020) and, in development builds only,
`resetLocalData` (null in production).
Screens never import `src/data/db` (D20, enforced by lint). Tests build the same container over an
in-memory database (`test/helpers/appServices.ts`).

### Clock (D29)

`src/lib/clock.ts` is the only file in `src` that reads the device time. ESLint forbids
`Date.now()`, `new Date()` without arguments and `Math.random()` everywhere else in `src`
(tests excepted). Local calendar dates (exam date, countdown, "today") use `src/lib/dates.ts`,
which works on the injected clock's time in the user's time zone.

### Navigation map

```
/ (index)                first-run routing: no current exam -> /exam-picker, else -> /home
/exam-picker             S16 exam picker; ?mode=change pre-selects and returns (Settings, Home)
/(tabs)                  bottom tabs
  /home                  S2: header (exam pill, countdown, Settings gear), Continue and readiness
                         cards (D41)
  /exams                 S3: every simulation of the current exam and its state (D34)
  /practice              Topic Practice (PROMPT 015): Quick Drill, free questions left or the
                         limit card, practice by domain (accuracy, Focus)
  /flashcards            Flashcards (PROMPT 016): domain decks and My cards, counts, due today,
                         locked cards with See plans (D53)
  /progress              placeholder
/simulation/[number]     S4 Exam Intro (provisional): config values, rules, Start or Resume
/exam/[attemptId]        question screen and review grid (PROMPT 012); no iOS back swipe, Android
                         back asks "Leave the simulation?"
/results/[attemptId]     results (PROMPT 013): score, readiness, domains, summary, Review, Retake
/subtopics/[attemptId]   subtopic breakdown; ?domain=ID puts the tapped domain first
/review/[attemptId]      read-only answer review: list with filters, then question detail
/practice/topic/[id]     one domain: Practise this domain, its subtopics (Provisional topics); ?size=N
/practice/session        one practice set: ?kind=mixed|domain|subtopic|retake&id=..&size=5|10|20
                         &source=practice|domain|retake; no iOS back swipe, Android back and X ask
/flashcards/study        one study session: ?domain=ID or ?deck=my-cards; no iOS back swipe,
                         Android back and X ask (D52)
/paywall                 S13 placeholder: purchases arrive in M8; no purchase code
/settings                S14 (provisional): exam, date, about, Developer (dev builds only)
/dev/diagnostics         developer only (redirects home in production)
/dev/components          developer only (redirects home in production)
```

Route files in `src/app` stay thin; screen components live in `src/screens`. "Reset local data"
closes and deletes the database, runs start-up again and remounts the navigator, so the app
restarts at first-run routing.

## Development content (D18)

`exams/ptce/dev/` holds 90 AI-drafted PTCE-style questions (`dev-questions.json`) and one full
development simulation, `PTCE-DEV-1` (`dev-form-1.json`). They exist to exercise the engine and,
later, the screens with realistic text lengths. They are `draft` with no reviewer, are never
imported directly by app code (a test scans `src/`), never ship and are replaced by the reviewed
bank in M7. `test/content/devContent.test.ts` guards all of this. Since PROMPT 016 the folder also
holds 90 draft flashcards (`dev-flashcards.json`: 60 Medications brand and generic pairs, 10 in
each other domain), loaded and removed with the questions (D51).

### Loading it onto a development build (PROMPT 011, D33)

```
EXPO_PUBLIC_DEV_CONTENT=1 at bundle time?
  yes -> metro resolves "@dev-content" to exams/dev-content.ts (imports the JSON)
  no  -> metro resolves it to exams/dev-content.stub.ts (exports null; the JSON is not bundled)
        |
src/data/devContent.ts   (the only importer, enforced by ESLint)
  guard: __DEV__ AND bundle is not null, else DevContentError and no writes
  zod: the same question and form schemas as real content; drafts only (D18)
  one transaction: contentRepository.upsertDraftContent (idempotent)
        |
Settings > Developer: "Load development content" / "Remove development content" (asks first)
```

The service is `AppData.devContent`, created only when `isDev` is true (null otherwise). Removing
deletes every draft question, the forms that use them, their attempts and those attempts' outbox
events in one transaction.

### Exams and Intro (PROMPT 011)

`src/screens/simulationCatalog.ts` reads, through the session service and the repositories, what
the device holds for the current exam: `resumeActive` first (an expired simulation is
auto-submitted), then `content.listForms` (installed simulation numbers) and
`attempts.latestScoredByForm` (last scores). `src/screens/simulationRows.ts` turns that and the
access policy's answers into one state per simulation (D34). The Exams tab and the Intro both use
them, and re-read on focus. Start and Resume call `sessions.startSimulation`, which checks access
again and returns a running attempt instead of creating a second one. If another simulation is
running, the Intro offers Resume, End and start, or Cancel (D35).

### Question screen, review grid and results (PROMPT 012)

`src/screens/exam/ExamScreen.tsx` holds one attempt: the question view and the review grid are two
modes of the same screen, so the timer, the waiting changes and the dialogs are shared.

```
open:   sessions.openSimulation(id)
          expired -> submitted -> replace with /results/id ("Time ran out")
          finished -> /results/id;  unknown -> error state with "Back to Exams"
          in progress -> session + saved question + stems
action: select / clear / flag / goto
          engine applies it in memory (applyExamAction, same rules as the service)
          sessions.applyActions(id, waiting + new)   one transaction (D23, D37)
            ok      -> waiting = [], banner off
            failed  -> keep in memory, waiting = compacted batch, small banner
            time up -> submitted by the service -> /results/id
timer:  ExamTimer (display) and TimerWatch (no output) read endsAt - effectiveNow every second
          and on return to the foreground (D36); TimerWatch announces 10/5/1, raises the
          5-minute banner, and at zero submits exactly once -> /results/id
submit: Review -> Submit exam -> "Submit simulation?" with the counts
          save waiting changes -> sessions.submit(id) once (double tap guarded) -> /results/id
leave:  Android back -> "Leave the simulation?" Stay | Leave (saves waiting changes first)
          -> /exams, where the simulation shows "In progress"
```

Only the timer components re-render each second; the question view is memoised. The calculator
(S5, provisional) is a bottom sheet over the screen; its value is kept in memory per attempt.
Since PROMPT 013 `/results/id` is the results screen (below); the placeholder is gone.

### Practice, free daily limit and Question of the Day (PROMPT 015)

```
practiceService (src/data/services/practiceService.ts), in AppData as `practice`:
  eligibility   forms the access policy allows and no refused form; no-form questions only with
                free content; minus the questions of a simulation in progress (D46)
  questionStats practice_answers + stored results of submitted simulations, folded per question
  buildSet      scope (mixed, domain, subtopic, retake of an attempt's wrong and unanswered),
                engine order (src/engine/practice.ts: not seen in 7 days, last wrong, rest;
                seeded), capped by size and today's free questions left
  checkAnswer   correctness from the stored question; answer + outbox in one transaction (D23);
                refused at the limit (D48)
  dailyUsage    checked non-QOTD answers in the local day (LocalCalendar from src/lib/dates.ts,
                device time zone; tests inject a fixed-offset calendar)
  questionOfTheDay / answerQuestionOfTheDay   hash of exam ID and local date over the free pool;
                once a day, source qotd (D49)
screens  src/screens/practice: practiceData.ts (pure), PracticeScreen (tab), PracticeTopicScreen,
         PracticeSessionScreen (question, feedback, limit card, summary, leave dialog), LimitCard
Home     homeData.ts reads the Question of the Day; QuestionOfTheDayCard answers it in place
entry    /subtopics: Practise this domain, Practise weakest subtopic (Weakest rule on subtopics);
         /results: Retake wrong answers (hidden when every question was right)
```

### Flashcards (PROMPT 016)

```
content      flashcards table (migration 0005): validated by flashcardSchema (D51), stored with
             their content position; development cards load with the dev content (D33)
engine       src/engine/leitner.ts (pure): nextBox, deriveProgress (box and due date per card from
             the log, local dates from an injected function), cardState, deckCounts, pickStudyCards
             (due first, oldest due first, then new in deck order, at most 20) (D52)
flashcardService (src/data/services/flashcardService.ts), in AppData as `flashcards`:
  decks          one per domain (config order) and My cards: available, locked, new, learning,
                 mastered, due today; limit from the policy or freeTier.flashcardsPerDomain (D53)
  buildSession   the deck's studyable cards (locked ones never) through pickStudyCards
  rate           review + outbox event in one transaction (D23); refuses locked cards and cards
                 of another deck
  personalCardStatus / addPersonalCard / removePersonalCard   My cards (D54): only questions
                 practice may show (accessible, not in the simulation in progress); one per question
  personalCards  the My cards list (PROMPT 017): the cards the My cards deck counts, oldest first
screens  src/screens/flashcards: flashcardsData.ts (pure), FlashcardsScreen (tab), StudyScreen
         (card, flip, ratings, summary, leave dialog), AddToFlashcards (review and practice)
motion   src/screens/useReduceMotion.ts: no flip animation when Reduce Motion is on
```

### Progress, mastery and the streak (PROMPT 017)

```
engine    src/engine/progress.ts (pure): masteryOf (correct ÷ answered, null below 5, D56),
          lastDays, masteryWindowStart (30 local days), streakDays (D57)
reads     attempts.listScoredSimulations: submitted simulations, score, the stored result's
          Progress fields (checked field by field) and the unscored positions, read inside SQLite
          with json_each so the session JSON is not parsed in JavaScript
          practice.listAnswerFacts: question, correct, time of every practice and QOTD answer
          flashcards.listReviewTimes: review times only; listCardReviews: card, rating and time
          (what Leitner scheduling reads, D52)
progressService (src/data/services/progressService.ts), in AppData as `progress`:
  progress      trend (last 10 scores, oldest first), domain and subtopic mastery (30 local days),
                7-day activity, streak, questions answered, flashcard totals (from decks)
  homeSummary   domain mastery and streak only (Home)
  streak        the streak only
  Every event's local day is worked out once per call from the injected calendar (D29).
  Nothing is stored. Unscored questions never leave the service: only counts do.
screens   src/screens/progress: progressData.ts (pure helpers), ProgressScreen (tab),
          ProgressTopicsScreen (/progress/topics/DOMAIN); charts are plain Views with a text
          alternative. Home: domain mini bars on the readiness card, the streak on the QOTD card.
timing    20 simulations, 2,000 answers and 5,000 reviews: measured by `npm run bench` (PROMPT
          018, outside check and CI); the suite keeps a 1,000 ms guard. Numbers in TESTING.md.
```

### Today's plan, Avg pace and the JSON check (PROMPT 018)

```
Avg pace  engine progress.ts: averagePaceSeconds (last 3 submitted simulations with answers,
          total time ÷ total answered, whole seconds, D58), examPaceSeconds (config minutes ÷
          totalQuestions). attempts.listScoredSimulations now also reads the stored timeUsedMs.
          progress.progress returns pace { averageSeconds, examSeconds }; ProgressScreen shows it.
Today's   engine todayPlan.ts (pure, D59): todayPlan(input) gives the items in order with done
plan      flags; focusDomain, practiceGoal, simulationGapDays, PLAN_* constants.
          facts   progress.simulationDays: today, latest submission day before today, latest
                  attempt submitted today (injected calendar, D29)
                  flashcards.dueToday: cards due at the start of today, how many are left,
                  reviews today (Leitner over reviews before today)
                  practice.dailyUsage: the free limit (null with full access) and answers today
                  progress.homeSummary (mastery) and the simulation catalog (active, installed,
                  allowed, completed)
          screens src/screens/home/todayPlanData.ts (loadTodayPlan, texts, where each item
                  opens), TodayPlanCard.tsx; loadHome adds plan (null hides the card).
          Nothing is stored: Home derives the plan on every focus.
JSON      Diagnostics (src/data/diagnostics.ts): the "json" check runs
check     SELECT value FROM json_each('[1,2,3]') and sqlite_version(); PASS shows "SQLite x.y.z".
bench     npm run bench (bench/progress.bench.ts, jest --runInBand, own --testMatch): median and
          range of the Progress build and the Leitner reads; never part of npm run check or CI.
```

### Results, answer review and Home cards (PROMPT 013)

```
submit / auto-submit -> service builds the result summary (attemptResult.ts)
                        and saves attempt + result_json + snapshot in one transaction (D23, D42)
/results/id   loadResults (src/screens/results/resultsData.ts)
                sessions.getAttemptResult(id): stored summary, or computed once for older attempts
                in progress -> replace with /exam/id;  abandoned -> /exams
                questions gone from the device -> "no longer on this device"; failure -> Retry
              score in tenths, readiness, domains (tap -> /subtopics/id?domain=D), summary,
              Review answers -> /review/id, Retake -> /simulation/N (Intro, so D35 applies)
/review/id    the stored items in exam order plus the current question text (explanations too);
              filters All / Incorrect / Unanswered / Flagged; Previous and Next stay in the filter;
              unscored questions are never identified; nothing can be changed
/exams        completed rows: latest score and readiness, time used, attempt count, Review and
              Retake; in-progress card: minutes left (clock, D29), answered, progress bar.
              Row states stay in the pure simulationRows.ts (D34)
/home         homeData.ts: Continue while a simulation is in progress (opens /exam/id);
              readiness = average of attempts.recentScored(exam, 3) (D41)
```

The in-progress card and the row labels live in `src/screens/simulationCards.tsx`, shared by Exams
and Home.

## Backend data model (PROMPT 019)

The server tables are SQL migrations in `supabase/migrations`. The app adds one `profiles` row after its
first sign-in (PROMPT 020); the upload sync writes everything else (PROMPT 021). `entitlements` and
`deletion_requests` are not used by the app yet.

| Table               | One row is                        | A user may                  | Same id sent again                 |
| ------------------- | --------------------------------- | --------------------------- | ---------------------------------- |
| `profiles`          | the user's field, exam and date   | read, add, change their own | stored if the revision is newer    |
| `attempts`          | one simulation attempt            | read, add, change their own | stored if the revision is newer    |
| `practice_answers`  | one checked practice answer       | read, add their own         | ignored (`on conflict do nothing`) |
| `flashcard_reviews` | one rating of one card            | read, add their own         | ignored                            |
| `personal_cards`    | one question added to My cards    | read, add, change their own | ignored                            |
| `entitlements`      | one right to premium content      | read their own              | not writable (D2)                  |
| `deletion_requests` | one request to delete the account | read, add their own         | ignored                            |

Every row belongs to an `auth.users` row and is deleted with it. Nobody but the server can delete a
row. Removing a personal card sets `deleted_at`, so the removal reaches the other phones.

Rules the sync follows (PROMPT 021):

- Ids are made on the phone (UUIDs), so a repeated send is harmless.
- An update of `attempts` or `profiles` sends a higher `revision`. If no row comes back, the server
  already had that revision or a newer one: read it (D61).
- The app stores an option as an index from 0 and a time as epoch milliseconds. The server stores an
  option letter (0 is `A`) and a timestamp.
- Two phones may add the same question to My cards while offline. Both rows are kept on the server;
  the app shows one.
- A time more than one day ahead of the server is refused. The outbox must not retry that for ever.

These tables replace the first sketch in PRD section 5 for the data that M6 syncs. The PRD's
`attempt_answers` is the `answers` column of `attempts`; `user_exams` is reduced to the current exam
in `profiles`; the other PRD tables come with the features that need them.

## Account and backend client (PROMPT 020)

Only `src/data/backend` talks to Supabase (ESLint, tested):

| File                | Does                                                                     |
| ------------------- | ------------------------------------------------------------------------ |
| `config.ts`         | Reads and checks the two public variables; refuses a server key (D65)    |
| `client.ts`         | Makes the one Supabase client: stored session, 15 s limit per request    |
| `sessionStorage.ts` | Encrypts the session on the phone (D64)                                  |
| `accountService.ts` | Guest sign-in, retry, the first `profiles` row, email codes, diagnostics |
| `authErrors.ts`     | Sorts server errors into the few the screen explains                     |
| `deviceAccount.ts`  | Connects the service to the phone: SecureStore, AsyncStorage, app state  |

`AppBootstrap` starts the service once the app is ready, so signing in never delays a screen (D4):

1. A stored session is read and shown at once, also offline. Without one the app signs in as a guest.
2. If the server has no `profiles` row for the user, one is added (field, exam, date, revision 1).
3. A failure is silent. The next try comes when the app returns to the foreground (30 s, doubling to
   30 min). Tokens are refreshed only while the app is in the foreground.

The state is `off` (no backend in this build), `signed_out`, `guest` or `email`. Screens read it through
`useServices().account`; it never holds a token or a full email address.

Saving progress (Settings > Account) adds the email to the same account: `updateUser({ email })` sends a
6-digit code and `verifyOtp` with type `email_change` confirms it. There are no sign-in links, and the
client does not read sessions from URLs.

## Upload sync (PROMPT 021)

Sends the outbox to the server. Downloading is the next section.

| File                                             | Does                                                                      |
| ------------------------------------------------ | ------------------------------------------------------------------------- |
| `src/data/sync/syncService.ts`                   | When to send, one run at a time, waiting times, D61, the status line      |
| `src/data/sync/syncStore.ts`                     | The sender's side of the phone's database                                 |
| `src/data/sync/serverRows.ts`                    | One strict zod schema per server table, for what is sent and what is read |
| `src/data/sync/saveListeners.ts`                 | Tells the sender that something was saved                                 |
| `src/data/repositories/profileQueue.ts`          | Queues the exam choice and date with their revision                       |
| `src/data/repositories/attemptSyncRepository.ts` | Reads a finished simulation for sending; writes the server's copy         |
| `src/data/backend/serverPort.ts`                 | The few Supabase requests, and sorting their errors                       |

1. Every save writes its change and its outbox event in one transaction (D23).
2. The sender runs when the app starts, when it comes to the foreground, and 5 seconds after the last
   save. It does nothing in the background. A run waits until there is a session and a profile row.
3. A run takes up to 50 due events, oldest first, until none is left. Neighbours of one type share a
   request (at most 5 simulations). A profile change and a card removal are one request each.
4. Each event becomes a server row and is checked by its schema. The mapping is D67.
5. The rows the server took are marked as sent. For a simulation or the profile, a row that does not
   come back was ignored by its revision: the server row is read and D61 applied.
6. Failures follow D68. Failed changes get new rounds of tries, or are sent by "Try again" (D69).

`AppBootstrap` starts the sender after the account. "Reset local data" stops it first. Screens read
`useServices().backup`: `getStatus()` for Settings and `diagnostics()` for Diagnostics, neither of which
holds a payload.

## Download, restore and changing accounts (PROMPT 022)

| File                                          | Does                                                                   |
| --------------------------------------------- | ---------------------------------------------------------------------- |
| `src/data/sync/syncService.ts`                | Decides when to download, after the sending; `restore()` for a sign-in |
| `src/data/sync/download.ts`                   | One download: the profile, then each table page by page                |
| `src/data/sync/downloadStore.ts`              | Whose data it is, saving a page, the merge rules, the cursors          |
| `src/data/sync/accountSwitch.ts`              | Signing in to another account and signing out, step by step            |
| `src/data/repositories/userDataRepository.ts` | The list of user tables, clearing them, moving them to a new guest     |
| `src/data/repositories/storedSession.ts`      | A downloaded simulation: its options come from the installed content   |
| `src/screens/useFocusReload.ts`               | Screens read again when a download changed something                   |

A sync run:

1. Sends what is due (above).
2. If the app came to the foreground, something was sent, or there was never a full download: reads the
   profile, then `attempts`, `practice_answers`, `flashcard_reviews` and `personal_cards`. Pages of 500, by
   `changed_at` and id, from the last cursor less 5 minutes.
3. Saves each page in one transaction, by the rules of D72. No outbox event is written.
4. Stores the cursors only after every table worked. A stopped or failed run starts again at the old ones;
   rows that came already are recognised by their id.
5. Sends once more, in case two phones had made the same card.

Signing in (`accountSwitch.signIn`): stop the sync, note whose data is on the phone, check the code, clear
the user's data for the new account, then `restore()` and start the app again at first-run routing.
Signing out: stop the sync, clear the user's data, end the session, start the app again, which makes a new
guest.

Before anything is sent, every run compares the signed-in user with `sync_account`. If they differ, an
email account clears the old data and a new guest account takes it over (D73).

### Adding a guest's progress to an account (PROMPT 024.1, D81)

| File                                          | Does                                                                       |
| --------------------------------------------- | -------------------------------------------------------------------------- |
| `src/data/sync/accountSwitch.ts`              | `guest_progress`, `addGuestProgress()`, the wait before deleting the guest |
| `src/data/sync/accountCards.ts`               | Every card of the account, page by page, through the checking client       |
| `src/data/sync/downloadStore.ts`              | The merge mark (`markMerge`, `dropMerge`), `completeMerge`, `claim`        |
| `src/data/repositories/userDataRepository.ts` | `mergeIntoAccount`: the one transaction that moves the data                |
| `src/data/backend/accountService.ts`          | `checkedPort`, `keepGuestKey`, `deleteKeptGuest` (with check B)            |
| `src/data/backend/tokenSubject.ts`            | The user id a token names, for check B                                     |
| `src/screens/settings/SignIn.tsx`             | The question and the "Added from this phone" line                          |

1. The code is checked (D79). A guest with study rows gets `guest_progress`; the guest's access token is kept
   in memory.
2. "Add my progress": read the account's cards (all pages), write the mark (`merge_into`, `merge_cards`),
   adopt the session, then `completeMerge` in one transaction. If the app closes after adopting, the sync's
   `claim` finds the mark and does the same.
3. `restore()` sends the rows and downloads the account's. When every merged event is sent,
   `deleteKeptGuest` calls `delete-account` with the guest's token, straight through `fetch`.
4. "Don't add it": `confirmReplace`, as in D79, then `deleteKeptGuest` once the phone's data is replaced.

## Edge Functions and account deletion (PROMPT 023)

| File                                              | Does                                                                |
| ------------------------------------------------- | ------------------------------------------------------------------- |
| `supabase/functions/_shared/caller.ts`            | The admin client from the server's environment; who is calling      |
| `supabase/functions/delete-account/handler.ts`    | Deletes the caller's sign-in user; nothing else                     |
| `supabase/functions/delete-account/index.ts`      | `Deno.serve` around the handler                                     |
| `supabase/functions/tests/delete_account_test.ts` | Deno tests against a fake sign-in server (CI)                       |
| `src/data/backend/accountService.ts`              | `requestDeletion()` stores the request; `deleteAccount()` calls it  |
| `src/data/sync/accountSwitch.ts`                  | `deleteAccount()`: the steps below, in order                        |
| `src/screens/settings/DeleteAccount.tsx`          | The screen: what goes and what stays, type DELETE, the two messages |

Edge Functions run on Supabase's servers, in Deno. They are the only code that holds the server key:
`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are put in their environment by Supabase at run time. The
user comes only from the token in the `Authorization` header, which the sign-in server checks
(`auth.getUser`). Supabase also refuses a request without a valid token before the function runs
(`verify_jwt = true` in `config.toml`).

Deleting an account (D74):

1. Stop the sync and note whose data is on the phone (as in D73).
2. Store a row in `deletion_requests`. If that fails, start the sync again: nothing has changed.
3. Note on the phone that deletion was asked for (`sync_account.deletion_requested_at`).
4. Call `delete-account`. If that fails, start the sync again: the request stays on the server.
5. Clear the phone's user data, end the session, and start the app again as a new guest.

If the account is gone at a later start and the phone had noted step 3, its data is cleared, not sent to the
new guest.

An email account that the server refuses (D77, PROMPT 023.1): `accountService` asks `GET /auth/v1/user` with the
session's own token at start-up and on each return to the foreground. `user_not_found` makes the state
`account_deleted`; `accountSwitch.watch` (started in `AppBootstrap`) then clears the data, ends the session and
starts the app again, with a notice (`AccountNotice`). A refusal that cannot be confirmed makes the state
`session_ended`, stored under `examtwin.account-ended`: no guest, no sync, until Sign in or Start fresh.
The sync asks `accountService.serverPort(true)`: it runs only when its own waiting times allow (D68), so the
account's waiting time is not added on top (PROMPT 023.3). Before clearing, `accountSwitch` checks `DownloadStore.isFromProject`: the data must belong to the deleted
user of the configured project (`sync_account.project`, filled in by the sync once that project has answered,
D78). Otherwise `accountService.keepEndedAccount` makes the state `session_ended` and nothing is cleared.
`DownloadStore.claim` sends data again for a new account only when guest follows guest (`owner_is_guest`). Old sent outbox events are deleted once a day at start-up (D76).

## Data flows

### Free content

1. The free bank (free simulations, practice and flashcards) ships inside the app bundle, so the
   app works on first open with no internet.
2. On launch the app loads it into SQLite through the data layer.
3. The app can check for a newer free-bank version and download it from Supabase Storage.

### Premium content (D1)

1. The user taps locked content; the app calls a server function with the user's session.
2. The server checks `entitlements` for the exam or its field, where `expires_at` is empty or in
   the future.
3. If allowed, the server returns a short-lived signed URL to the premium bank in a private
   Storage bucket. If not, the app shows the paywall.
4. The app downloads the file into its private storage and loads it into SQLite.
5. When access ends (expiry, refund, revocation), the premium bank is deleted from the phone.

### Answer sync (D4)

1. Every answer or flag tap is written to local SQLite at once (target: under 100 ms).
2. The same write adds a row to the local outbox with a client-generated UUID.
3. The sender uploads the outbox on app start, on return to the foreground and 5 seconds after the last
   save (PROMPT 021; this replaces the first idea of every 15 seconds). Offline, rows wait in the queue.
   Then it downloads what other phones sent (PROMPT 022).
4. Answers are append-only. Attempts and the profile use a revision number: the highest wins (D61).
5. After submit the attempt is locked. Any in-progress attempt past `ends_at` is auto-submitted on
   next open.

### Purchases and access (D2)

1. The paywall shows plans from RevenueCat; the store handles the purchase.
2. RevenueCat calls a Supabase webhook. The function verifies the shared secret, validates the
   payload with zod, and writes `entitlements` (with `expires_at`) using the service role key,
   which exists only in edge function secrets.
3. Renewals, cancellations, grace periods, refunds and revocations arrive through the same webhook.
4. Book access is written only by the redemption edge function after the book challenge is checked
   (website only, never in the app).
5. The app reads `entitlements` (read-only) and gates screens with one function, `hasFullAccess`.

### Identity (D3)

Every user gets a Supabase anonymous account on first launch. Signing in later (email one-time
code, Apple, Google) links to the same account, so guest results are kept. Signing in to an account that
exists already replaces the guest's progress on the phone (D70, D73).

A sign-in code is checked before it counts (D79, PROMPT 023.4): `accountService.checkSignInCode` verifies it
with a temporary client (`createCheckingClient`: its own storage key, nothing saved, no refresh) and holds
the session in memory. `accountSwitch.signIn` compares its user ID with the owner of the phone's data. The
same ID, nothing to lose, or a warning already agreed: `adoptSignIn` gives the session to the phone's client
(`auth.setSession`), and for another ID the data is replaced. Otherwise it answers `different_account`, with
the sync paused, and the Sign in screen asks; `confirmReplace` adopts, `cancelReplace` drops the session
(`signOut` with scope local) and the sync goes on.

## Time

All stored timestamps are UTC. Day boundaries (daily question, streaks, free daily limit) use the
user's local midnight.

## Environments (D8)

`examtwin-dev` (free, separate organization) and `examtwin-prod` (Pro). EAS build profiles select
the project. See DEPLOYMENT.md.
