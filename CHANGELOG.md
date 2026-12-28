# Changelog

All notable changes to this project are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/), and versions follow semver.

## [Unreleased]

M5 Study features is complete (PROMPT 018 merged at 328787a; the owner's M5 phone check passed on
2026-12-18).

### Changed (PROMPT 026.1)

- Topics have short names on every screen (at most 40 characters); the longer wording is kept for writers.
- Practice: "Practice by Domain" and "Current accuracy" wrap instead of overlapping on a narrow screen with
  large text.

### Changed (PROMPT 026)

- The PTCE has PTCB's 24 outline topics (Content Outline v1.4), each with its outline area, and is marked
  verified: the "Provisional topics" labels are gone for the PTCE.
- A topic with no questions yet says "No questions yet" and cannot be opened.
- Development content: questions and flashcards moved to the new topics; two questions replaced under new ids
  (the old ones are kept, retired, for old answers); the HIPAA flashcard removed.
- Results, Progress and practice read answers saved under the old topics; nothing is lost.
- Settings > Developer refuses to load development content that would change the simulation in progress.

### Fixed (PROMPT 025, 025.1)

- Settings > Account says "your progress is backed up" only after a send succeeded with nothing waiting or
  failed. Otherwise it shows "Signed in as {email}", with the backup line below.

M6 Backend and accounts is complete (PROMPT 024.2 merged at d78303b; the owner closed M6 on 2026-12-28).

### Added (PROMPT 024.2)

- "Report a problem" under a question's explanation in answer review, practice and the Question of the Day:
  a reason, an optional comment, and Send report. Reports are backed up like any other change, at most 20 in
  24 hours. New server table `question_reports` (migration `20261228120000_question_reports.sql`).

### Fixed (PROMPT 024.2)

- Progress: "Not enough data" is centred above "Avg pace per question", like the other two values.

### Added (PROMPT 024.1)

- Signing in to an existing account as a guest asks "Add this phone's progress to your account?". "Add my
  progress" keeps the account's progress and adds the guest's, without duplicates; "Don't add it" replaces it,
  as before. The old guest account is then deleted from the server. App database migration 0012.

### Changed (PROMPT 023.5)

- CI: the dependency audit is its own job, "Dependency audit" (five jobs now). Two domutils advisories in
  code the app never loads are accepted until 2027-03-31 (D80); any other high or critical finding fails.

### Fixed (PROMPT 023.4)

- Signing in with an email that now belongs to a different account never removes this phone's progress
  without asking. It says "This is a different account" first; Cancel keeps everything.

### Fixed (PROMPT 023.3)

- After the app was opened without a connection, backing up goes on by itself once the connection is back:
  at once when the app comes back to the foreground, and by its usual retry while it stays open.
- Signing in again after the server ended a session never warns about replacing progress for the same
  account, also for data from before the last update.

### Changed (PROMPT 023.2)

- A deleted account's progress is removed from the phone only if it came from the project the app is set
  up for. Otherwise the phone keeps it and shows the account as signed out.
- App database migration 0011: one column in `sync_account`. Nothing existing is changed.
- The Start fresh failure says "Couldn't start fresh. Nothing on this phone was changed. Please try again."
- A development script for the owner checks what the sign-in server says about a deleted user.

### Changed (PROMPT 023.1)

- An email account deleted elsewhere is removed from the phone, with a notice, and never sent again.
- When the server refuses an email account's session, the phone keeps its progress and asks the user to sign
  in again or start fresh as a guest. No guest is made by itself.
- App database migration 0010: one column in `sync_account`. Nothing existing is changed.
- The Progress performance guard in the tests allows 3,000 ms.

### Added (PROMPT 023)

- Settings > Account: "Delete account" (or "Delete my data" for a guest). It deletes the account and all its
  progress on the server and on this phone, after the user types DELETE.
- The first Edge Function, `delete-account`, with its Deno tests in a new CI job.
- App database migration 0009: two columns in `sync_account`. Nothing existing is changed.

### Changed (PROMPT 023)

- "Save your progress with email" says the same for every address, so it never tells whether an email has an
  account.
- Backed-up outbox events are deleted from the phone after 30 days.

### Added (PROMPT 022)

- Settings > Account: "Sign in to an existing account" with a 6-digit code. It restores the account's
  progress, after a warning if this phone has guest progress.
- Settings > Account: "Sign out", with a warning when changes are not backed up yet.
- Two phones on one account stay in step: the app also downloads what changed.
- Diagnostics: a Download section.
- App database migration 0008: two new tables. Nothing existing is changed.

### Changed (PROMPT 022)

- The answers of a finished simulation are sent with a version number. Server migration
  `20261222120000_answers_version.sql` accepts both forms.
- The message for an email that already has an account now points to signing in.

### Changed (PROMPT 021.1)

- Changes the server refused are tried again: a day later, after an app update, or with "Try again" in
  Settings. App database migration 0007 (only adds).
- New text for guests, and backup times in the phone's own format (new dependency: expo-localization).
- Diagnostics: why the backup is paused, and each failed change with its rounds and next retry.

### Added (PROMPT 021)

- Progress is uploaded in the background: practice answers, the Question of the Day, flashcard reviews, My
  cards, finished simulations, and the exam choice and date. Guests upload too. Offline changes wait.
- Settings > Account: a line that says how the backup stands.
- Diagnostics: an Outbox section (counts, last send, types and codes of failed events).
- Server: `changed_at` on every user table and `attempts.ended_at` (new migration).
- App database migration 0006: revision numbers for the sync. Nothing existing is changed.

### Fixed (PROMPT 020.1)

- Opening Diagnostics (development builds) no longer stops the app from saving until it is restarted.
- Failed saves are never silent: new messages for exam changes lost when time runs out and for the online
  profile; the messages in practice, flashcards and My cards can no longer be scrolled out of sight.
- Starting a simulation shows its error message when the database throws an error, instead of a spinning
  button.

### Added (PROMPT 020.1)

- Diagnostics shows the database's own error under a failed check, in development builds only.

### Added (PROMPT 020)

- Guest sign-in in the background, with quiet retries. The app still works fully offline and without a
  backend.
- Settings > Account: "Save your progress with email", with a 6-digit code.
- The sign-in session is encrypted on the phone, and the app refuses a Supabase server key.
- Diagnostics: a Backend section.
- A logger that hides tokens, keys, codes and email addresses.

### Changed (PROMPT 020)

- `.env.example`: `EXPO_PUBLIC_SUPABASE_ANON_KEY` is now `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
- The sign-in email has the approved wording.

### Added (PROMPT 019)

- Server tables for synced data (profiles, attempts, practice answers, flashcard reviews, personal
  cards, entitlements, deletion requests) with Row Level Security, limits and guards. The app does
  not use them yet.
- Database tests (pgTAP) and a CI job that runs them.
- Supabase settings: anonymous sign-ins and 6-digit email codes.

### Changed (PROMPT 019)

- Home shows Today's plan first, or the Continue card while a simulation is in progress. The plan's
  Question of the Day line is now a link to that card (D60).

### Added (PROMPT 018)

- Today's plan on Home (F13, D59, provisional): up to 4 items derived each time Home opens
  (finish or take a simulation, practise in the focus domain, review due flashcards), ticked
  automatically with "x of y done"; a line to the unanswered Question of the Day; "Set your exam
  date" when there is none, and a note when it has passed.
- Avg pace on Progress (D58, provisional): seconds per question over the last 3 submitted
  simulations next to the exam pace, with "Slower than exam pace" in words.
- Diagnostics: a JSON functions check (`json_each`) with the SQLite version.
- The exam picker's hint "We'll set a daily study goal for you." returns.
- `npm run bench`: medians and ranges of the Progress build and the Leitner reads, outside
  `npm run check` and CI.

### Changed (PROMPT 018)

- The Progress and Leitner timing assertions in the test suite are loose 1,000 ms guards; precise
  timing moved to `npm run bench`.

### Added

- Progress tab (PROMPT 017): readiness (D41) with a trend of up to 10 simulation scores, Questions
  done and days to the exam; domain mastery over the last 30 days (D56, provisional) with value
  labels, the weakest domain in words and each domain's provisional topics; the last 7 days of
  questions and card reviews; the study streak (D57, provisional); flashcard totals. Every chart
  has a text alternative and every section an empty-state hint.
- Home (PROMPT 017): four domain mini bars on the readiness card ("Not enough data" under 5
  answers) and "N-day streak" on the Question of the Day card.
- My cards list with Remove (asks first), and Remove card in a My cards study session (PROMPT 017).

### Changed (PROMPT 017)

- Settings > Developer says "Loaded 90 questions, 1 form and 90 flashcards".
- Leitner scheduling reads only each review's card, rating and time (checked field by field), to
  keep the Progress build fast.
- Jest runs at most 4 workers (`maxWorkers: 4`): with 7, the 8 GB development PC ran out of
  memory and tests timed out.

- Flashcards tab (PROMPT 016): a deck per domain and My cards, with new, learning, mastered and
  due-today counts in text; locked cards counted with See plans (free limit
  `freeTier.flashcardsPerDomain` per domain deck, D53).
- Flashcard study sessions: up to 20 cards (due first, oldest due first, then new), Show answer or
  tap to flip (no animation with Reduce Motion), Again, Good or Easy, progress, a summary; leaving
  asks first and is not resumed.
- Flashcard schema (D51), 90 draft development cards, migration 0005 (`flashcards`,
  `flashcard_reviews`, `personal_cards`), Leitner scheduling derived from the review log (D52,
  provisional) and the `flashcard.review`, `personal_card.add` and `personal_card.remove` outbox
  events.
- Add to flashcards in answer review and practice feedback (My cards, D54), with Already in My
  cards and Remove.
- The Practice empty state names the simulation in progress and opens it (PROMPT 016, step 1).

### Changed (PROMPT 016)

- `AccessPolicy` has an optional `flashcardsPerDomain`; the development content loader also loads
  and removes draft flashcards. Icons `touch`, `card-add`, `card-added` and `done-all` added.
- Merge process: one owner phone check per milestone instead of per prompt (CLAUDE.md).

- Practice tab (PROMPT 015): Quick Drill with 5, 10 or 20 questions, free questions left today,
  practice by domain with accuracy and a Focus domain, and a domain screen with its subtopics
  (Provisional topics).
- Practice sets: Check answer, Correct or Incorrect with an icon and text, labelled answers, the
  explanation, Next, a summary with Practise again and Done; leaving asks first (D47).
- Practice answer log (migration 0004 `practice_answers`, D45) with its `practice.answer` outbox
  event; per-question stats from practice and simulations; a seeded priority order (D46).
- Free daily limit of `freeTier.dailyPracticeQuestions` per exam per local day, with a limit card
  and See plans (D48).
- Question of the Day card on Home, answered in place once a day (D49).
- Practise this domain and Practise weakest subtopic on the subtopic screen; Retake wrong answers
  on Results.

### Changed (PROMPT 015)

- The attemptResult tests are faster (one `applyActions` call instead of 90 answers).
- `AccessPolicy` has an optional `dailyPracticeLimit`; icon `lightbulb` added.

- The screen stays on during a simulation, and only then (D44, `expo-keep-awake`, PROMPT 014).
- Full-journey test from first launch to a second simulation, across an app restart (closes M4).
- Back to Exams on the Intro of a simulation that is not on the device (PROMPT 014).

### Changed (PROMPT 014)

- The exam picker has no step counter; choosing an exam on first launch opens Home.
- The exam footer measures what fits on the device instead of fixed widths.
- Text that mixes words and numbers uses the body font with tabular figures, not monospace.
- Go Premium card button says "See plans"; "Not downloaded" is said once; one divider per row in
  Settings > Developer; the tab pill has 4 pt vertical padding.
- "Weakest" marks a domain only when exactly one has the lowest score.
- Home shows "Take Simulation 1" only when Simulation 1 can be started or resumed.

- Results screen (PROMPT 013): score from the scored questions, readiness, a note that it is not
  the official score, domain results with a subtopic breakdown, answered/unanswered/flagged/time,
  Review answers, Retake simulation and Back to Exams.
- Read-only answer review (`/review/[attemptId]`, PROMPT 013): every question in exam order with
  All, Incorrect, Unanswered and Flagged filters, your answer, the correct answer and the
  explanation.
- An immutable result summary saved with each submitted simulation (D42, migration 0003
  `attempts.result_json`), computed once for attempts submitted earlier.
- Exams: completed simulations show their latest score, readiness, time used and attempt count
  with Review and Retake; the in-progress card shows minutes left and answered progress.
- Home: a Continue card while a simulation is in progress and a readiness card from the last
  three submitted simulations (D41, provisional).
- Exam config key `examBodyShort`, icon `trending-up`, `ProgressBar` prop `valueColor`.

- Migration data-safety test (0001 to latest with real data) and a font-metric text width helper
  for layout budget tests (PROMPT 012.2).
- Close (X) button on the question screen and the VoiceOver escape gesture open the Leave dialog
  (D38, PROMPT 012.1).
- Leaving with an unsaved change offers Retry, Leave anyway and Stay (D39, PROMPT 012.1).
  `Button` variant `destructive`.

- Question screen (`/exam/[attemptId]`, PROMPT 012): question number, timer, Flag toggle, stem,
  options, Clear answer, Previous, Calculator, Review and Next; Android back asks "Leave the
  simulation?"; no iOS back swipe. Every action saved at once with the current question (D37); a
  failed save stays in memory with a banner and is retried with the next action.
- Exam timer (D36): computed from the clock, h:mm:ss or mm:ss, warnings with an icon at 10 and 5
  minutes, a 5-minute banner, announcements at 10/5/1, auto-submit exactly once at zero.
- Review grid (PROMPT 012): answered, unanswered (dashed), flagged and current states, counts,
  filters, and Submit with a counted confirmation. Results placeholder (`/results/[attemptId]`).
- One simulation at a time (D35): Resume, End and start, or Cancel on the Intro.
- Four-function calculator (S5, provisional): pure engine module and a bottom sheet.
- Migration 0002: `attempts.current_position`. Session service `openSimulation`,
  `applyActions` and `endActiveAndStart`. Colour token `scrim`; icons `unanswered` and
  `backspace`. Decisions D35 to D37 and S5.

### Changed

- One project-wide Jest test timeout (`testTimeout: 20000`) replaces per-file overrides.

- The exam footer is sized as the design sizes it and fits from 320 pt: tab labels hide below
  390 pt, the Previous and Next chevrons below 360 pt (D40, PROMPT 012.2). It no longer runs past
  the right edge.
- The 5-minute banner shows once per attempt while the app runs, not once per opening of the
  question screen (PROMPT 012.1).
- The question screen header has tighter gaps so the X, title, timer and flag fit small phones.

### Removed

- The results placeholder screen (replaced by the results screen, PROMPT 013).

- The exam placeholder screen (replaced by the question screen, PROMPT 012).

- Development content on a development build (PROMPT 011, D33): the `@dev-content` alias resolved
  by Metro only with `EXPO_PUBLIC_DEV_CONTENT=1` (a `null` stub otherwise), an ESLint boundary, a
  `__DEV__` runtime guard, zod-validated draft-only loading in one transaction, and Load and Remove
  in Settings > Developer.
- Exams tab (S3, PROMPT 011, D34): every simulation from `simulationsCount` with one state each
  (in progress, completed with score and readiness, available, not downloaded, locked), a Go
  Premium card, and loading, empty and error states. `AccessPolicy.canAccessSimulation`.
- Exam Intro (`/simulation/[number]`, S4 provisional), the exam placeholder (`/exam/[attemptId]`)
  and the paywall placeholder (`/paywall`, no purchase code) (PROMPT 011).
- Decisions D33, D34 and S4; PRD F13 "Today's plan" (M5) (PROMPT 011).

- Icon safeguards (PROMPT 010.1): lint lets only `src/components/Icon.tsx` import an icon
  library; a test checks every icon name against the real MaterialIcons glyph map; a test checks
  each tab draws our `Icon` with its semantic name and fits its tab icon box.

- App shell (PROMPT 010): start-up sequence with fatal-config and database-error screens, the
  service container (`useServices()`), first-run routing to the exam picker, five tabs, the Home
  header (exam pill, countdown, Settings gear), the exam picker (S16) with an optional exam date,
  and provisional Settings (S14) with a developer-only section and Reset local data.
- Single clock source enforced by lint, and local calendar date helpers (D29) (PROMPT 010).
- Config: exam `fullName` and field `brandIcon` (PROMPT 010).
- Dependency: `@react-native-community/datetimepicker` 9.2.1, for the optional exam date
  (PROMPT 010).
- Decisions D29 to D32 (PROMPT 010).

- Console guard: any unexpected `console.error` or `console.warn` fails the test; tests opt in
  with `allowConsole()` (PROMPT 009.1).
- `scripts/repeat-tests.mjs` runs the whole suite many times and reports every failure, to find
  flaky tests (PROMPT 009.1).
- `ProgressBar` `valueLabel` shows the value as visible text (PROMPT 009.1).

- Design system foundation (PROMPT 009, M3): semantic colour tokens, type scale, spacing, radii,
  elevation and motion from the Stitch design system; one light theme with `ThemeProvider` and
  `useTheme()` (D26).
- Bundled fonts (Red Hat Text 600/700, Instrument Sans 400/600, Spline Sans Mono 500/600) loaded
  behind the splash screen with a system-font fallback, and Material icons behind semantic names
  (D27) (PROMPT 009).
- Core components with all UI states: Text, Icon, Screen, Card, Button, IconButton, Badge,
  ProgressBar, ProgressRing, Divider, ListRow, OptionButton, and loading, empty, error, offline and
  downloading states (PROMPT 009).
- Developer-only component gallery at `/dev/components` (PROMPT 009).
- Automated WCAG contrast checks (D28) and a test that rejects raw colours in components and
  screens (PROMPT 009).
- Dependencies (PROMPT 009): `expo-font` ~58.0.12, `expo-splash-screen` ~58.0.15,
  `expo-asset` ~58.0.21, `@expo/vector-icons` ^15.0.2, `react-native-svg` 15.16.0,
  `@expo-google-fonts/red-hat-text` ^0.4.1, `@expo-google-fonts/instrument-sans` ^0.4.2,
  `@expo-google-fonts/spline-sans-mono` ^0.4.2.
- Decisions D26 to D28 (PROMPT 009).

- Exam session service (PROMPT 008, M2): start, resume (auto-submit when time is up), answer,
  clear, flag, submit, abandon and getResult against the local database, with write-through
  saves, atomic attempt plus outbox writes (D23), the effectiveNow clock policy (D24) and the
  default-deny access policy that only starts free forms (D25).
- Outbox repository (PROMPT 008): versioned `attempt.snapshot` events validated on write and
  read, coalescing by dedupe key, `listDue`, `markSent`, `markFailed` with backoff (30 s doubling,
  30 min cap, `failed` after 10 attempts) and `purgeSent`. No sending yet (M6).
- Migration `0001_outbox_dedupe` (PROMPT 008): outbox `dedupe_key`, `next_attempt_at` and
  `sent_at`, and a partial unique index on pending dedupe keys. Upgrade test with existing data.
- Developer-only Diagnostics screen (PROMPT 008) at `/dev/diagnostics`, linked from the home
  screen in development builds only; it checks config, database, migrations, PRAGMAs, tables and
  a round trip. First text in `src/strings` (`dev.ts`).
- Decisions D22 to D25 (PROMPT 008).
- Local database foundation (PROMPT 007, M2): expo-sqlite with Drizzle ORM, the first migration
  (`content_versions`, `questions`, `exam_forms`, `exam_form_items`, `attempts`, `user_exams`,
  `outbox`), `openAppDatabase` (WAL, foreign keys, bundled migrations), and the content, attempt
  and user exam repositories with validated reads and writes.
- Database tests on sql.js with the real migrations (D19) and a lint rule that keeps storage
  imports inside `src/data` (D20) (PROMPT 007).
- Dependencies (PROMPT 007): `expo-sqlite` ~58.0.19, `expo-crypto` ~58.0.9, `drizzle-orm` ^0.45.4;
  dev: `drizzle-kit` ^0.31.11, `sql.js` ^1.17.0, `@types/sql.js` ^1.16.1,
  `babel-plugin-inline-import` ^3.0.0.
- `npm run db:generate`, `babel.config.js`, `metro.config.js` and `drizzle.config.ts` (PROMPT 007).
- Engine completion (PROMPT 006, M1): `abandon` and the `abandoned` status (never scored),
  `restoreSession` with a strict stored-session schema and a plain-JSON check (typed errors, never
  throws, `mustAutoSubmit` when time ran out), and `schemaVersion` and `abandonedAt` on sessions.
- Question rules (PROMPT 006): content id pattern for question ids, form ids and form question ids,
  and length limits on question text fields.
- Development content (PROMPT 006): 90 AI-drafted, unreviewed PTCE questions and the `PTCE-DEV-1`
  form in `exams/ptce/dev/`, with guard tests in `test/content`.
- Decisions D17 (sessions are plain JSON, validated on restore) and D18 (dev content is draft-only
  and guarded by tests) (PROMPT 006).
- Exam engine (PROMPT 005, M1): exam form schema and `validateExamForm`, immutable exam session
  (start, select, change, clear, flag, submit, auto-submit at `endsAt`, progress), timer helpers
  with 10 and 1 minute warnings, and scoring (integer-maths percent, per-domain and per-subtopic
  results, readiness bands, review rows). Engine suites run against PTCE and the fake exam.
- Decisions D15 (engine takes time as an input) and D16 (integer-maths scoring) (PROMPT 005).
- Config and question schemas (PROMPT 004, M1): zod schemas for exam, field and question configs
  with cross-field rules, `validateQuestionForExam`, the PTCE exam config (provisional subtopics,
  `blueprintVerified: false`), the Pharmacy field config, static registries and the
  `loadActiveField` loader (`EXPO_PUBLIC_FIELD_ID`). Path aliases `@exams/*` and `@fields/*`.
- Dependencies: `zod` ^4.6.7 (runtime) and `@jest/globals` ^30.5.2 (dev) (PROMPT 004).
- Decisions D13 (static config registry) and D14 (blueprintVerified gate) (PROMPT 004).
- CI work from PROMPT 003 and 003.1 merged to `main` by fast-forward; decision A10 (branch
  protection: no paid GitHub plan for now) recorded in docs/DECISIONS.md (PROMPT 003.2).
- GitHub Actions CI (PROMPT 003): `npm ci`, `npm run check` and a runtime dependency audit that
  fails only on high or critical findings, on every push and on pull requests to `main`. Read-only
  token, named steps, job timeouts, and a newer push cancels older runs on the same branch.
- gitleaks secret scan (PROMPT 003): scans the new commits on push and pull request runs, and the
  full history on a weekly run (Mondays 04:00 UTC, from `main` only) and on manual runs.
- Dependabot for GitHub Actions only, weekly, with the `chore:` prefix (PROMPT 003).
- `.gitattributes` enforcing LF line endings (PROMPT 003).
- Branch-per-prompt workflow and a session-start checklist in CLAUDE.md; "Branching and CI" in
  README.md (PROMPT 003).
- Project initialization (PROMPT 001, milestone M0): Expo SDK 58 app with TypeScript (strict,
  `noUncheckedIndexedAccess`), Expo Router in `src/app`, and a placeholder "ExamTwin" screen.
- App config for ExamTwin Pharmacy (`com.examtwin.pharmacy`, portrait only, phone only).
- Tooling: ESLint (Expo config), Prettier, Jest with `jest-expo` and React Native Testing Library,
  and the `npm run check` script.
- Documentation set: README, CLAUDE.md, `.env.example` and the files in `docs/`.
- `.gitignore` covering env files, signing keys and certificates.

### Changed

- The placeholder home screen is gone; its developer links moved to Settings > Developer, and
  Diagnostics runs through the service container (PROMPT 010).
- Device diagnostics open and close their own connection per run (PROMPT 010).
- A9 approved: light mode only in v1; the PRD now lists dark mode for v1.1 (PROMPT 010).

- Owner contrast decisions (D28, PROMPT 009.1): the yellow (`accent`) `ProgressBar` needs a
  visible `valueLabel` and the accent `ProgressRing` visible centre content (type errors
  otherwise); the unselected radio icon uses `onSurfaceVariant`; hairline borders are accepted as
  decorative. The contrast test keeps an explicit list of accepted exceptions.
- D26 to D28 approved (PROMPT 009.1).
- CLAUDE.md: every commit must pass `npm run check` on its own (PROMPT 009.1).

- `app.json` `userInterfaceStyle` is `light` (no dark theme yet) (PROMPT 009).
- The Diagnostics screen uses theme colour tokens (PROMPT 009).

- Question ids and exam form ids must start with the exam id in uppercase and "-" (D22). The
  development questions were renamed (`MED-D001` is now `PTCE-MED-D001`) (PROMPT 008).
- Test databases use WAL like the phone (PROMPT 008).
- Duplicate options are compared after trimming and collapsing inner whitespace, keeping letter
  case, so Tall Man pairs are valid (PROMPT 007).
- FED-D010's stem asks which count method the DEA permits (PROMPT 006 review).
- Session answers are an array aligned with items instead of an object keyed by position; changes,
  submit and abandon timed before `startedAt` are refused with `invalid_time` (PROMPT 006).
- Removed global Jest types from `tsconfig.json`; tests import from `@jest/globals` (PROMPT 004).
- Prettier `endOfLine` set to `lf` (PROMPT 003).
- `ci:` added to the allowed commit prefixes in CLAUDE.md (PROMPT 003).

### Fixed

- The exam selection and its date are saved in one transaction (PROMPT 011).
- Field `brandIcon` accepts only names from the app's icon map (PROMPT 011).
- The Home countdown recomputes when the app returns to the foreground (PROMPT 011).
- `startSimulation` returns a running simulation instead of refusing, and auto-submits an expired
  one before starting a new one (PROMPT 011).
- The exam date field uses the DateTimePicker 9 API: no `onChange` deprecation warning
  (PROMPT 011).

- Tab bar icons drew as slivers ("1", "ı", "⁞") on a phone: the yellow pill around each icon was
  wider than React Navigation's tab icon box, so the glyph was squeezed. The pill now has a fixed
  size and the icon box matches it (`tabBarIconStyle`) (PROMPT 010.1).

- Flaky diagnostics tests: React Native components are preloaded at test-file load, so the
  one-time lazy loading no longer counts against the first test's timeout (PROMPT 009.1).

- `npm run check` failed on Windows checkouts (`core.autocrlf=true`) because files had CRLF line
  endings; `.gitattributes` now forces LF (PROMPT 003).
- `tsconfig.json` is now stored in the form Expo expects when typed routes are off, so `expo lint`
  and `expo start` no longer rewrite it (PROMPT 003).
