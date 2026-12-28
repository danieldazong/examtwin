# Testing

Strategy from decision D9.

## Layers

| Layer      | Tool                           | Covers                                                     |
| ---------- | ------------------------------ | ---------------------------------------------------------- |
| Unit       | Jest (`jest-expo` preset)      | Exam engine (PRD 6.5 cases), data layer, config validation |
| Component  | React Native Testing Library   | Key screens and states (loading, empty, error, offline)    |
| End to end | Maestro                        | Take an exam, resume after closing, review answers         |
| Security   | pgTAP in `supabase/tests` (CI) | RLS policies, entitlements are not writable by the app     |
| CI         | GitHub Actions (later in M0)   | Type check, lint and tests on every push                   |

## Rules

- Write tests with every change. Never delete, skip or weaken a test to make new code pass.
- Test unhappy paths: invalid input, unauthorized access, offline, duplicate requests, time
  running out.
- Test files live next to the code in `__tests__` folders (for example `src/lib/__tests__`).
- Import Jest functions explicitly: `import { describe, expect, it } from '@jest/globals';`.
  There are no global Jest types, so app code cannot use them by mistake.
- Tests that name real exams or fields (PTCE, Pharmacy) live in `test/config/`, so `/src` never
  names a real exam. Shared test data lives in `test/fixtures/` (for example the fake exam), which
  the app never imports.

## Running

```bash
npm run check      # typecheck, lint, format:check and test, in sequence
npm run typecheck  # tsc --noEmit
npm run lint       # expo lint (ESLint, Expo config, Prettier rules)
npm run format     # prettier --write .
npm run format:check
npm test           # Jest
npm run bench      # timing of the measured paths (PROMPT 018); not part of check or CI
```

Run `npm run check` before reporting any task as done. The `design/` and `website/` folders are
excluded from ESLint and Prettier (and `website/` from the app's TypeScript project).

## Continuous integration (GitHub Actions)

`.github/workflows/ci.yml` runs on every push to any branch, on pull requests to `main`, every
Monday at 04:00 UTC, and on demand (**Actions** tab → **CI** → **Run workflow**). A newer push
cancels an older run on the same branch. It uses Node from `.nvmrc` (26) and read-only
permissions. Five jobs, all required for a merge; green CI counts only when the reviewer has seen a
screenshot of the run for that exact commit (CLAUDE.md).

| Job                              | What it runs                                                          | Fails when                                                                                                                                                                                                               |
| -------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Typecheck, lint, format, test    | `npm ci`, `npm run check`                                             | A type, lint, format or test error                                                                                                                                                                                       |
| Secret scan (gitleaks)           | Official `gitleaks/gitleaks-action` with the full history checked out | gitleaks finds a secret-like string in the commits it scans (see below)                                                                                                                                                  |
| Database (migrations, RLS tests) | `npm ci`, `supabase start`, `supabase db lint`, `supabase test db`    | A migration does not apply, a database function has a warning, or a pgTAP test fails                                                                                                                                     |
| Edge Functions (Deno tests)      | `deno check`, `deno test` on `supabase/functions`                     | A type error or a failing function test                                                                                                                                                                                  |
| Dependency audit                 | `node scripts/audit-check.cjs` (`npm audit --omit=dev --json`)        | A high or critical finding in runtime dependencies other than the two domutils advisories of D80, the exception's expiry (after 2027-03-31), or an audit that errors or cannot be read. Moderate findings do not fail it |

### What gitleaks scans

- **Push and pull request runs:** only the new commits (the pushed range, or the pull request's
  commits). The job checks out the full history, but the action limits the scan to those commits.
- **Weekly and manual runs:** the whole git history of the branch.
- GitHub runs scheduled workflows only from the default branch (`main`), so the weekly full scan
  starts once this workflow is merged to `main`. Before that, run a full scan by hand with
  **Run workflow** on the branch.

### Reading a failure

1. Open the repository's **Actions** tab, click the failed run, then the red job.
2. Expand the red step. Each step is named:
   - **Install dependencies** (`npm ci`): `package.json` and `package-lock.json` are out of sync,
     or a package needs a different Node version. Run `npm install` locally, check the diff and
     commit the lockfile. Do not change package versions without approval.
   - **Run checks** (`npm run check`): the log shows which script failed (`typecheck`, `lint`,
     `format:check` or `test`). Reproduce locally with `npm run check`. Fix formatting with
     `npm run format`.
   - **Audit runtime dependencies**: a high or critical advisory in an app (runtime) dependency.
     Never run `npm audit fix --force`. Upgrade the Expo SDK as a set (see below) or report it to
     the owner.
   - **Scan for secrets**: gitleaks found something that looks like a secret. The job summary lists
     the rule, file, line and commit (the value is redacted). Treat it as a real leak: rotate the
     secret first, then ask the owner before changing any history. Add a `.gitleaks.toml`
     allowlist entry only for a proven false positive, with a comment explaining it.
   - **Check out** or **Set up Node**: usually a GitHub outage or a `.nvmrc` problem. Re-run the job
     once; if it fails again, report it.
3. After fixing, push again. The new run replaces the old one.

### Dependency updates

Dependabot is enabled for GitHub Actions only (weekly, `chore:` commit prefix). npm updates are
deliberately not automated: Expo SDK packages must be upgraded together with
`npx expo install --fix`, never one by one.

## Engine test strategy

- Every engine suite runs against both the PTCE config and the fake exam fixture
  (`describe.each`), so nothing depends on PTCE numbers by accident.
- Questions and forms are synthetic and generated by `test/helpers/examBuilders.ts` for any exam
  config. The stems carry a marker so tests can prove question text never reaches error messages.
- Time is a fixed epoch value in tests; boundaries are tested at `endsAt - 1`, `endsAt` and after.
- Inputs are deep-frozen (and question maps refuse changes) to prove the engine never mutates them.
- `src/engine/__tests__/purity.test.ts` scans the engine source for `Date.now`, `new Date()` with
  no arguments, `Math.random` and any import other than its own files, `@/config/schemas/*` and
  zod. A self-check proves the scanner catches forbidden code. It reads files through
  `jest.requireActual`, so app code never gets Node types.

### Abandon, persistence and restore (PROMPT 006)

- Abandon is tested in progress, 1 ms before `endsAt`, at and after `endsAt` (`time_expired`),
  after submit, after auto-submit and twice; scoring an abandoned session is refused.
- Persistence round trips (`JSON.stringify`, `JSON.parse`, `restoreSession`) must give an equal
  session for every status, for both the PTCE config and the fake exam.
- Restore is attacked with a wrong exam, a wrong form, a tampered `endsAt`, `answeredAt` outside
  the window, unknown positions, swapped questions, changed options, option indexes out of range,
  extra keys at every level, broken JSON text, undefined, NaN, Infinity, Date, Map, Set, class
  instances, 10,000-deep nesting and a getter that throws. None may throw.

### Question rules

- Ids (`^[A-Z0-9][A-Z0-9_-]{0,63}# Testing

Strategy from decision D9.

## Layers

| Layer      | Tool                           | Covers                                                     |
| ---------- | ------------------------------ | ---------------------------------------------------------- |
| Unit       | Jest (`jest-expo` preset)      | Exam engine (PRD 6.5 cases), data layer, config validation |
| Component  | React Native Testing Library   | Key screens and states (loading, empty, error, offline)    |
| End to end | Maestro                        | Take an exam, resume after closing, review answers         |
| Security   | pgTAP in `supabase/tests` (CI) | RLS policies, entitlements are not writable by the app     |
| CI         | GitHub Actions (later in M0)   | Type check, lint and tests on every push                   |

## Rules

- Write tests with every change. Never delete, skip or weaken a test to make new code pass.
- Test unhappy paths: invalid input, unauthorized access, offline, duplicate requests, time
  running out.
- Test files live next to the code in `__tests__` folders (for example `src/lib/__tests__`).
- Import Jest functions explicitly: `import { describe, expect, it } from '@jest/globals';`.
  There are no global Jest types, so app code cannot use them by mistake.
- Tests that name real exams or fields (PTCE, Pharmacy) live in `test/config/`, so `/src` never
  names a real exam. Shared test data lives in `test/fixtures/` (for example the fake exam), which
  the app never imports.

## Running

```bash
npm run check      # typecheck, lint, format:check and test, in sequence
npm run typecheck  # tsc --noEmit
npm run lint       # expo lint (ESLint, Expo config, Prettier rules)
npm run format     # prettier --write .
npm run format:check
npm test           # Jest
npm run bench      # timing of the measured paths (PROMPT 018); not part of check or CI
```

Run `npm run check` before reporting any task as done. The `design/` and `website/` folders are
excluded from ESLint and Prettier (and `website/` from the app's TypeScript project).

## Continuous integration (GitHub Actions)

`.github/workflows/ci.yml` runs on every push to any branch, on pull requests to `main`, every
Monday at 04:00 UTC, and on demand (**Actions** tab → **CI** → **Run workflow**). A newer push
cancels an older run on the same branch. It uses Node from `.nvmrc` (26) and read-only
permissions. Five jobs, all required for a merge; green CI counts only when the reviewer has seen a
screenshot of the run for that exact commit (CLAUDE.md).

| Job                              | What it runs                                                          | Fails when                                                                                                                                                                                                               |
| -------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Typecheck, lint, format, test    | `npm ci`, `npm run check`                                             | A type, lint, format or test error                                                                                                                                                                                       |
| Secret scan (gitleaks)           | Official `gitleaks/gitleaks-action` with the full history checked out | gitleaks finds a secret-like string in the commits it scans (see below)                                                                                                                                                  |
| Database (migrations, RLS tests) | `npm ci`, `supabase start`, `supabase db lint`, `supabase test db`    | A migration does not apply, a database function has a warning, or a pgTAP test fails                                                                                                                                     |
| Edge Functions (Deno tests)      | `deno check`, `deno test` on `supabase/functions`                     | A type error or a failing function test                                                                                                                                                                                  |
| Dependency audit                 | `node scripts/audit-check.cjs` (`npm audit --omit=dev --json`)        | A high or critical finding in runtime dependencies other than the two domutils advisories of D80, the exception's expiry (after 2027-03-31), or an audit that errors or cannot be read. Moderate findings do not fail it |

### What gitleaks scans

- **Push and pull request runs:** only the new commits (the pushed range, or the pull request's
  commits). The job checks out the full history, but the action limits the scan to those commits.
- **Weekly and manual runs:** the whole git history of the branch.
- GitHub runs scheduled workflows only from the default branch (`main`), so the weekly full scan
  starts once this workflow is merged to `main`. Before that, run a full scan by hand with
  **Run workflow** on the branch.

### Reading a failure

1. Open the repository's **Actions** tab, click the failed run, then the red job.
2. Expand the red step. Each step is named:
   - **Install dependencies** (`npm ci`): `package.json` and `package-lock.json` are out of sync,
     or a package needs a different Node version. Run `npm install` locally, check the diff and
     commit the lockfile. Do not change package versions without approval.
   - **Run checks** (`npm run check`): the log shows which script failed (`typecheck`, `lint`,
     `format:check` or `test`). Reproduce locally with `npm run check`. Fix formatting with
     `npm run format`.
   - **Audit runtime dependencies**: a high or critical advisory in an app (runtime) dependency.
     Never run `npm audit fix --force`. Upgrade the Expo SDK as a set (see below) or report it to
     the owner.
   - **Scan for secrets**: gitleaks found something that looks like a secret. The job summary lists
     the rule, file, line and commit (the value is redacted). Treat it as a real leak: rotate the
     secret first, then ask the owner before changing any history. Add a `.gitleaks.toml`
     allowlist entry only for a proven false positive, with a comment explaining it.
   - **Check out** or **Set up Node**: usually a GitHub outage or a `.nvmrc` problem. Re-run the job
     once; if it fails again, report it.
3. After fixing, push again. The new run replaces the old one.

### Dependency updates

Dependabot is enabled for GitHub Actions only (weekly, `chore:` commit prefix). npm updates are
deliberately not automated: Expo SDK packages must be upgraded together with
`npx expo install --fix`, never one by one.

## Engine test strategy

- Every engine suite runs against both the PTCE config and the fake exam fixture
  (`describe.each`), so nothing depends on PTCE numbers by accident.
- Questions and forms are synthetic and generated by `test/helpers/examBuilders.ts` for any exam
  config. The stems carry a marker so tests can prove question text never reaches error messages.
- Time is a fixed epoch value in tests; boundaries are tested at `endsAt - 1`, `endsAt` and after.
- Inputs are deep-frozen (and question maps refuse changes) to prove the engine never mutates them.
- `src/engine/__tests__/purity.test.ts` scans the engine source for `Date.now`, `new Date()` with
  no arguments, `Math.random` and any import other than its own files, `@/config/schemas/*` and
  zod. A self-check proves the scanner catches forbidden code. It reads files through
  `jest.requireActual`, so app code never gets Node types.

) are tested with lowercase, spaces, a leading dash or
underscore, 65 characters and other bad values, for questions, form ids and form question ids.

- Each length limit is tested at its boundary: exactly the limit passes, the limit + 1 fails, and
  the message never contains the text.

### Development content guard

`test/content/devContent.test.ts` checks the dev questions and form in `exams/ptce/dev/`: schema,
fit to the PTCE config, draft status with no reviewer, unique ids and stems, every subtopic
covered, the form valid against the config, a full engine run (start, answer all, submit, score)
with domain and subtopic totals adding up and pretest items excluded, and that no file in `src/`
references the dev content.

## Database tests (PROMPT 007)

- Database tests live in `test/data`. `test/data/testDb.ts` creates a fresh in-memory sql.js
  database per test, turns on WAL and foreign keys (as the phone does) and applies the real migrations from
  `src/data/db/migrations` with the app's own `migrate` function (D19). Nothing is shared
  between tests.
- `rows(raw, sql, params)` reads the raw database to check exact stored values. Tests also corrupt
  rows on purpose with raw SQL (bad JSON, out-of-range values, changed status columns) to prove
  every read is validated, and create SQLite triggers that `RAISE(ABORT)` part-way through a
  write to prove transactions roll back.
- Content tests import the fake exam's synthetic bank and the PTCE development content
  (`exams/ptce/dev`); attempt tests run for both. Times are fixed values and ids come from a
  deterministic UUID generator.
- The migration suite checks the tables, indexes, primary keys, unique constraints, foreign keys,
  check constraints and defaults that the migration creates.
- The storage boundary (D20) is enforced by lint, not by a test.

## Session service, outbox and diagnostics tests (PROMPT 008)

- **Exam-prefixed ids (D22):** `src/config/__tests__/question.test.ts` and
  `test/engine/forms.test.ts` reject unprefixed and wrongly prefixed question and form ids and
  accept correct ones; `test/content/devContent.test.ts` checks the `PTCE-MED-D001` pattern.
- **Migration upgrade:** `test/data/migrationUpgrade.test.ts` builds a database with only
  migration 0000 (`createTestDatabaseAt(1)`), writes content, attempts, a current exam and outbox
  rows, applies every migration and checks every row is intact, the new columns are null, the
  pending dedupe rule works and the repositories still read the old data.
- **Outbox:** `test/data/outboxRepository.test.ts` covers validation (unknown type, other version,
  extra fields such as question text), coalescing, never coalescing into sent or failed rows,
  `listDue` order and retry times, the exact backoff schedule and cap, `failed` after 10
  attempts, tampered payloads and `purgeSent`.
- **Session service:** `test/data/examSessionService.test.ts` runs for the fake exam and the PTCE
  development content with a controllable clock. It covers start (free form, premium denied by
  default, injected policies, `active_exists`), atomic save plus enqueue (an SQLite trigger makes
  the outbox write fail and the test proves the attempt was not saved either), write-through
  (a fresh repository read after every change), resume and auto-submit once, answer after
  expiry, submit (score equals the engine's), abandon, the clock set back and far forward, and
  `getResult` with a tampered score or session.
- **Diagnostics:** `test/data/diagnostics.test.ts` runs `runDiagnostics` on sql.js: all PASS on a
  healthy database, FAIL with a reason for a missing table, missing migration, foreign keys off,
  wrong journal mode, invalid config and a database that cannot open, and the `user_exams` rows
  restored exactly. `test/app/diagnostics.test.tsx` (React Native Testing Library) proves the
  route redirects to `/` and runs nothing when `__DEV__` is false, shows PASS and FAIL rows, and
  that the home screen's Diagnostics link is hidden outside development.
- **On the phone:** only the owner's device check proves expo-sqlite itself (see
  docs/DEVELOPMENT_STATUS.md). Jest cannot load the native module.

## Console guard and flaky tests (PROMPT 009.1)

- **Console guard:** `test/setup/consoleGuard.ts` runs for every test file (`setupFilesAfterEnv`).
  Any `console.error` or `console.warn` during a test fails that test. A test that expects a
  message opts in explicitly with `allowConsole('warn', /pattern/)`, and can read the messages with
  `consoleCalls('warn')`. Never allow a broad pattern such as `/.*/`; fix the cause instead.
  Messages logged outside a test (at file load, in `beforeAll`) are not caught.
- **Preloading React Native:** test files that render components import
  `test/helpers/preloadReactNative.ts` (`renderWithTheme` does it for you). React Native loads its
  components lazily; without the preload, the first render in a file paid that one-time cost
  (about 1 s, much more on a busy machine) inside the first test's 5 s timeout. That was the cause
  of the flaky diagnostics failure found in PROMPT 009.1.
- **Repeat runs:** `node scripts/repeat-tests.mjs --runs 20` runs the whole suite 20 times (add
  `--in-band` for one process, `--out <folder>` to keep the JSON results). It prints every failing
  test with its message and exits 1 if any run failed. Use it whenever a test failed once and passed
  again: never re-run until green, never add retries or raise timeouts to hide a failure.
- **A timed-out test can fail the next one:** its unfinished async work keeps running and RNTL's
  global `screen` points at the most recent render. When two tests in one file fail together, look
  at the first one.

## Design system tests (PROMPT 009)

- **Contrast (D28):** `test/theme/contrast.test.ts` lists every intended token pair with its use
  and checks WCAG ratios: 4.5:1 for text, 3:1 for large text, icons and graphics. Only the pairs in
  `ACCEPTED_EXCEPTIONS` (approved by the owner, each with a reason, D28) may fall below. Any other
  failing pair fails the test, and so does an exception that starts to pass but is still listed.
- **No raw colours:** `test/theme/noRawColors.test.ts` fails on any hex, `rgb()` or `hsl()` value in
  `src/components` or `src/app`. Raw colours live only in `src/theme/tokens.ts`.
- **Theme and fonts:** `test/theme/theme.test.tsx` checks every text variant uses a bundled face,
  only the used faces are bundled, the system-font fallback, tabular figures for numbers,
  `useTheme` outside a provider, and `useAppFonts` (loaded, error with a safe log, timeout).
- **Components:** `test/components/components.test.tsx` renders every component inside
  `Themed` (`test/components/renderWithTheme.tsx`) and checks roles, labels, every state, 44 pt
  targets, that disabled and loading buttons cannot be pressed, and that correct and incorrect
  options draw their icons. RNTL 14's `render`, `rerender` and `fireEvent` are async: always
  `await` them.
- **Prop types:** `test/components/types.test.tsx` holds `@ts-expect-error` lines (an
  `IconButton` or pressable `Card` without a label, unknown icon names, raw colours). They are
  proven by `npm run typecheck`: if one ever compiles, tsc fails.
- **Gallery:** `test/app/gallery.test.tsx` proves `/dev/components` redirects home when
  `__DEV__` is false and shows every section in development.
- **On the phone:** only the owner's gallery check proves fonts, icons and SVG render on a device.

## App shell tests (PROMPT 010)

- **Start-up:** `test/bootstrap/bootstrap.test.tsx` runs `bootstrap()` and `AppBootstrap` with fake
  dependencies: success, fatal config (no retry, details in development only), database failure and
  Retry, splash hidden in every outcome, Reset only in development builds.
- **Routes:** `test/app/renderApp.tsx` renders the real route files with expo-router's
  `renderRouter` under the real start-up sequence, over an in-memory database
  (`test/helpers/appServices.ts`: a fake field with two exams and a clock the test moves). Used by
  `routingAndPicker.test.tsx` and `tabsHomeSettings.test.tsx`.
- **Native date picker:** mocked in those files as a View that keeps its props;
  `test/app/datePickerMock.ts` "chooses" or dismisses a date.
- **Dates and midnight:** build instants with `new Date(y, m - 1, d, h, min, s)` (local time) so
  tests hold in any time zone. Inside `waitFor`, use synchronous queries (`getBy...`), never
  `findBy...`: nested async queries overlap `act()` and the console guard fails the test.
- **Lint rules:** the clock rule (D29) and the storage boundary (D20) were proven with temporary
  violations (PROMPT 010 report, section 14).

## Icon tests (PROMPT 010.1)

The tab bar icons once drew as slivers on a phone while every Jest test passed. Jest renders an
icon as its glyph character but never loads the font or lays out real pixels, so a squeezed or
missing icon looks fine in a test. These checks close the gaps:

- **Icon names against the real glyph map:** `test/components/iconGlyphs.test.ts` reads the glyph
  map from the bundled `MaterialIcons` component itself (`getRawGlyphMap()`, nothing mocked) and
  fails if any name in the `Icon` map has no glyph. A misspelt name, or a name from another family
  (Ionicons, MaterialCommunityIcons, SF Symbols), is reported. The TypeScript `satisfies` check in
  `Icon.tsx` catches most of this at compile time; the test also catches a widened type or a
  library upgrade that renames a glyph.
- **Tab icons:** `test/app/tabIcons.test.tsx` renders the real tab layout and checks each tab draws
  our `Icon` with its semantic name, in the MaterialIcons font, with the focused (`primary` in an
  `accentContainer` pill) and unfocused (`onSurfaceVariant`) colours, and that the box React
  Navigation draws the icon in is at least as large as the pill. Without `tabBarIconStyle` that box
  is 31 pt wide against a 46 pt pill, and the test fails.
- **One icon source:** lint (`no-restricted-imports`) lets only `src/components/Icon.tsx` import
  `@expo/vector-icons`, `react-native-vector-icons` or `expo-symbols`. Tests may import the glyph
  map. Proven with temporary violations (PROMPT 010.1 report, section 6).
- **On the phone:** only a device check proves icons look right. Jest cannot.

## Development content, Exams and Intro tests (PROMPT 011)

- **Development content:** `test/data/devContentLoader.test.ts` covers the guard (stub, non-dev
  build), a valid load (90 + 1 drafts), idempotence, invalid content (nothing written), live
  questions refused, storage failure rolled back, and Remove (attempts and outbox events too).
- **Alias and boundary:** `test/config/metroDevContent.test.ts` runs `metro.config.js` in a child
  Node process: `EXPO_PUBLIC_DEV_CONTENT=1` resolves the real module; unset, empty, `0`, `true`
  and ` 1` resolve the stub; other modules go to the default resolver.
  `test/lint/devContentBoundary.test.ts` runs ESLint (also in a child process: its API needs
  dynamic import, which Jest's VM refuses) on fixture paths and proves only
  `src/data/devContent.ts` may import `@dev-content`.
- **Screens:** `test/app/exams.test.tsx` and `test/app/examIntro.test.tsx` run the real routes
  with the shipped PTCE config; `preloadDevContent` in `test/helpers/appServices.ts` loads the
  development content through the real service before start-up (the Settings path has its own
  tests). The row-state function is unit-tested in `src/screens/__tests__/simulationRows.test.ts`.
- **Real date picker:** `test/app/examDateField.test.tsx` renders the real
  `@react-native-community/datetimepicker` and fails on its `onChange` deprecation warning.

## Question screen, timer, review grid and calculator tests (PROMPT 012)

- **Service:** `test/data/examActions.test.ts` covers `openSimulation` (stems only, saved
  question, expired attempts submitted, unknown ids) and `applyActions` (one transaction, coalesced
  snapshot, navigation writes no event, idempotent flags, invalid batches write nothing, a failed
  save then a retry, time up). One-simulation choices: `test/data/examSessionService.test.ts` and
  `test/app/oneSimulation.test.tsx`. Migration 0002: `test/data/migrationUpgrade.test.ts`.
- **Timer:** `test/exam/timerText.test.ts` (formats, levels, announcement marks) and
  `test/exam/examTimer.test.tsx` (clock-driven countdown, warning style and icon, foreground
  return, announcements only at 10/5/1, banner once, expiry exactly once over repeated ticks and
  after the background). `test/exam/pendingActions.test.ts` covers the retry batch.
- **Screens:** `test/app/examScreen.test.tsx` (layout, answering, flag, navigation, Leave dialog,
  only the timer re-rendering each second, warnings and announcements on the screen, auto-submit
  once, restore, save failure and retry, unknown ids), `test/app/reviewGrid.test.tsx` (90 cells,
  states and labels, 44 pt cells, the dashed second cue for unanswered with a contrast check,
  counts, filters, opening a question, submit confirmation, double tap, outbox, results and Exams
  completed with the score, submit failure), `test/app/calculatorModal.test.tsx`.
- **How:** these files use Jest's fake timers (`jest.useFakeTimers()`), so the 1-second timer only
  moves when a test calls `tick()` (`test/app/examHelpers.ts`) after moving the test clock. Jest
  runs as iOS, where `BackHandler` does nothing, so `captureHardwareBack()` captures the screen's
  listeners and `pressBack()` simulates Android's back button.
- **Leaving (PROMPT 012.1):** `test/app/examLeave.test.tsx` covers the X button, the escape gesture
  (`fireEvent(..., 'accessibilityEscape')`), the unsaved-exit dialog (Retry failing and working,
  Leave anyway, Stay) from each of the X, Android back and the escape gesture, the 5-minute banner
  once per attempt, and the header width budget (estimated text widths: Jest has no layout).
- **Timeouts:** since PROMPT 013 there is one project-wide limit, `testTimeout: 20000` (20 s) in
  the `jest` block of `package.json`, and no file sets its own. Until then the five exam UI files
  set `jest.setTimeout(30_000)` each (PROMPT 012 and 012.1). Reason for one limit: the 5 s default
  was exceeded only under a full parallel run, never by a test alone (timings below), and one
  documented limit is easier to reason about than per-file overrides that new files forget.
  20 s is about ten times the slowest test measured alone. Measured in PROMPT 012.1: each file was run alone with `npx jest <file> --runInBand` and the per-test durations read from
  `--json`. Slowest test per file (seconds), one or two runs on the development PC:

  | File                       | Tests | Slowest test alone          | Whole file alone |
  | -------------------------- | ----- | --------------------------- | ---------------- |
  | `examScreen.test.tsx`      | 18    | 1.43, 1.97 (its first test) | 31, 34           |
  | `reviewGrid.test.tsx`      | 11    | 1.29, 1.81 (its first test) | 20, 31           |
  | `calculatorModal.test.tsx` | 3     | 1.13, 1.79 (its first test) | 14, 22           |
  | `examLeave.test.tsx`       | 23    | 1.39 (its first test)       | 33               |
  | `examIntro.test.tsx`       | 11    | 1.03 (its first test)       | 23               |

  Every test is well under 5 s alone; the slowest is always a file's first test, which pays for
  loading the app's modules. Most of a file's time is module loading and transforming, not tests.
  The 5 s default was exceeded only under a full parallel `npm run check`, where all files compete
  for the CPU: by `examScreen`'s first test (PROMPT 012), and by two `examIntro` tests (0.64 s and
  0.37 s alone) in the first run after source edits, when Jest also re-transforms the changed
  files. Two repeat runs of the whole suite then passed (74 s, 82 s). No assertion was loosened. If a
  test ever takes more than 5 s alone, find the cause instead of raising the limit.

- **Footer fit (PROMPT 012.2):** `test/app/examFooter.test.tsx` is a CALCULATION, not a measured
  layout: it renders the footer at 320, 375 and 393 pt, reads each control's padding, border, gap
  and minimum size from the rendered styles, measures the text with `test/helpers/textWidth.ts`
  (advance widths read from the bundled TTF files; kerning ignored, so text counts 3% wider), and
  checks the row fits with equal left and right padding and 44 pt targets. Results: 292.0 of 320,
  344.0 of 375, 389.7 of 393. With the narrow-width rules turned off it fails at 320 and 375 pt.
- **Migration data safety (PROMPT 012.2):** `test/data/migrationDataSafety.test.ts` builds a
  database on migration 0001 with real data (development content through the real loader, a
  submitted and an in-progress attempt with answers and flags from the real session service,
  their outbox entries, the current exam), upgrades it to the latest migration, and checks every
  row (with its rowid) and value in every old column, that each table keeps its storage page
  (`rootpage`) and schema text (attempts: only `current_position` added), that
  `current_position` is null, and that the old attempt reopens with its answers and flags. A
  self-check proves a table rebuilt with its data copied back is detected.
- **Not covered by Jest:** the iOS back swipe being off (`gestureEnabled: false`) and real
  screen-reader speech; check them on a phone.

## Results, answer review, Exams and Home tests (PROMPT 013)

- **Stored result:** `test/data/attemptResult.test.ts` (18) covers building the summary (scored
  questions only, domains and subtopics, time used capped, time ran out, no unscored marks), the
  schema's checks, the result stored at submit and when time ran out, that it never changes after a
  content edit or a later save, refused and unreadable results (`summary_mismatch`), lazy
  computation for older attempts (once, then stored; `content_missing`, `score_mismatch`), no
  result for abandoned or in-progress attempts, and `recentScored`.
- **Migration 0003:** `test/data/migrationDataSafety.test.ts` now also upgrades a phone on 0002 with
  real data to the latest migration; old columns, rows and storage pages are unchanged, only
  `result_json` is added (null), and the old attempt's result is computed lazily.
- **Screens:** `test/app/results.test.tsx` (17: score and note, readiness for each band, time ran
  out, provisional topics, domains and subtopics, summary, buttons, close and Android back,
  loading, error and Retry, the stored result still shown after the content is removed, in
  progress, abandoned, unknown id), `test/app/answerReview.test.tsx` (12: list
  order and labels, each filter, detail with answers and explanation fallback, Previous and Next
  within a filter, Android back, unscored never identified, read-only),
  `test/app/examsCompleted.test.tsx` (5: completed details, Review, Retake through the Intro with
  D35, in-progress detail) and `test/app/home.test.tsx` (9: none, Continue, expired, averages of
  1, 2 and the last 3 with an abandoned attempt ignored, rounding, loading and error).
- **Seeding:** `test/app/resultsFlow.ts` seeds a submitted or in-progress PTCE simulation through
  the real session service (`seedSimulation(service, clock, { correct, unanswered, flags, minutes })`),
  batching the answers in one `applyActions` call so a seed stays well under a second.
- **Timing:** run alone, each app test takes about 2.5 to 3.8 s (first test of a file included),
  under the 20 s project limit.

## Full journey, keep-awake and polish tests (PROMPT 014)

- **Full journey (closes M4, in place of Maestro, which moved to M10):**
  `test/app/fullJourney.test.tsx` drives the app like a user on a fresh in-memory database with a
  fake clock: first launch, the picker with no step counter, Home's empty readiness, loading the
  development content through Settings > Developer, Exams, the Intro, answering 10 questions (6 right, one of them unscored, and 4 wrong) with 2 flags, Leave, an app restart (unmount, then a new
  app over the same database: `renderApp({ database })`), Home's Continue card, the exam on the
  same question, the grid's counts, submit, the exact results (score, "x of 80", readiness, every
  domain's counts), a domain's subtopics, each answer review filter, Retake, and Home's readiness
  from 2 simulations with the exact integer average. Expected values are computed from the PTCE
  config and the development content. Run time (development PC): 9.4 s and 8.8 s alone (31 s
  for the file, mostly module loading), 10.8 s inside a full run. No step dominates: the 10
  answers take about 2 s, loading the content and the first launch about 1.3 s each.
- **Phone checks of keep-awake or screen sleep** must run in production mode
  (`npx.cmd expo start --no-dev --minify`): Expo's development mode keeps every screen awake.
- **Keep-awake (D44):** `__mocks__/expo-keep-awake.ts` records every call, registered for every test
  by `test/setup/keepAwakeMock.ts`; `test/helpers/keepAwake.ts` reads it.
  `test/app/keepAwake.test.tsx` covers on during the exam and the grid, released after Leave,
  submit, time up and unmount, and never on for Home, Exams, Intro, results, review, subtopics or
  Settings. `test/lint/keepAwakeBoundary.test.ts` proves only `useExamKeepAwake.ts` may import it.
- **Polish:** `test/app/polish014.test.tsx` (See plans, "Not downloaded" once with the config's
  details line, one divider per row in Settings > Developer, the tab pill's 4 pt padding, the
  Weakest rule with ties, a single lowest and all equal, Back to Exams on the Intro, Home's button
  only when Simulation 1 can start), `test/app/fonts014.test.tsx` (body font with tabular figures,
  never monospace, in each place listed in the font decision) and `test/app/routingAndPicker.test.tsx`
  (no step counter).
- **Footer (adapted):** `test/app/examFooter.test.tsx` now sends the layout events a phone would
  (the row's width and each word's width from the bundled fonts) and checks the measured result:
  it agrees with the first render at 320, 375 and 393 pt (no flicker), shows everything when it
  fits, and with large text drops the labels then the chevrons at any width. The PROMPT 012.2 width
  budget checks are kept.
- **Changed because the spec changed:** `examFooter.test.tsx` (thresholds became the first-render
  estimate; tests renamed and measured). No other existing test was changed; none removed.

### Bundle proof: development content is absent without the variable

Run from the repository root (Windows PowerShell shown; use `npx` elsewhere), from a clean Metro
cache, into a folder outside the repository:

```
# Without the variable (what every non-development build gets)
Remove-Item Env:EXPO_PUBLIC_DEV_CONTENT -ErrorAction SilentlyContinue
npx.cmd expo export --platform android --no-bytecode --clear --output-dir <temp>\export-off

# With the variable
$env:EXPO_PUBLIC_DEV_CONTENT = '1'
npx.cmd expo export --platform android --no-bytecode --clear --output-dir <temp>\export-on
Remove-Item Env:EXPO_PUBLIC_DEV_CONTENT
```

Then count matches of a development question id (`PTCE-MED-D001`) and a stem fragment in each
output's JavaScript bundles. Expected: zero in `export-off`, at least one in `export-on`. Delete
both folders afterwards; never commit an export (`dist/` is git-ignored; the proof writes outside
the repository anyway). `--no-bytecode` keeps the bundle as searchable text.

Since PROMPT 016 also count a development flashcard id (`PTCE-FC-MED-D001`) and flashcard text
that is in no question (for example "What is the generic name of Zyrtec?").

Last run (PROMPT 016, 2026-12-18, Android, one bundle each), after this PROMPT's flashcard commits:

| Searched for                                  | Without the variable | With it |
| --------------------------------------------- | -------------------- | ------- |
| `PTCE-FC-MED-D001` (flashcard id)             | 0                    | 1       |
| `PTCE-FC-FED-D010` (flashcard id)             | 0                    | 1       |
| "What is the generic name of Zyrtec?" (front) | 0                    | 1       |
| "Look-alike, sound-alike: drug names" (back)  | 0                    | 1       |
| "How many milliliters are in one teaspoon?"   | 0                    | 1       |
| `PTCE-MED-D001` (question id)                 | 0                    | 2       |
| `PTCE-DEV-1` (form id)                        | 0                    | 1       |
| "Practice Exams" (ordinary app text)          | 1                    | 1       |

Both exports exited with code 0 and were deleted afterwards.

Earlier run (PROMPT 011, 2026-12-15, Android, one bundle each): without the variable,
`PTCE-MED-D001` 0, "What is the generic name of Lipitor?" 0, `PTCE-DEV-1` 0; with it, 2, 1 and 1.
The bundle without the variable still contained ordinary app text ("Practice Exams"), so the
search was over a complete bundle.

## Practice, free limit and Question of the Day tests (PROMPT 015)

- **Engine:** `test/engine/practice.test.ts`: the hash and seeded generator repeat exactly, the
  shuffle is a permutation, the 7-day, last-wrong and rest groups, a fixed order for a fixed seed
  (whatever the candidate order), no repeats, the size cap, and the Question of the Day pick.
- **Data:** `test/data/practiceRepository.test.ts` (the log's checks and constraints, windows,
  stats with ties, the `practice.answer` event, the question index, scored results) and
  `test/data/practiceService.test.ts` (access respected, including a question also in a premium
  form; no questions from a simulation in progress; priority order with a fixed seed; domain,
  subtopic and retake sets; correctness decided by the service; answer and outbox in one
  transaction; the limit at 10, QOTD not counted, sets capped, reset at local midnight and a
  time-zone change; QOTD the same all day, saved once, refused for another question, hidden when
  none is eligible; stats from the log and simulations).
- **Time zones:** Jest gives each test file its own `process.env`, so setting `TZ` in a test does
  not change how `Date` reads local time. The service takes a `LocalCalendar`; tests inject a
  fixed-offset calendar (`test/helpers/calendar.ts`) and change its offset to fly between zones.
  The device calendar (`localDayBounds`) is tested in the machine's own zone.
- **Migration 0004:** `migrationDataSafety.test.ts` upgrades a database on 0003 holding real data
  (a submitted and an in-progress attempt, the outbox, the dev content): every old row, value,
  table and index is unchanged; only `practice_answers` and its two indexes are added, empty; the
  practice service then counts the old simulation in its stats. The 0001 and 0002 upgrades now
  expect the added table too. `migrations.test.ts` and `diagnostics.test.ts` list it.
- **Screens:** `test/app/practice.test.tsx` drives the app: the Practice tab, a domain with
  Provisional topics and a subtopic set, a 5-question set with icon and text feedback, answer
  captions, the explanation and the summary, Practise again, leaving with confirmation (X and
  Android back), no keep-awake, the limit countdown, a capped set, the limit card with the reset
  time and See plans, the limit running out mid-set, a refused check, the reset at midnight, the
  Question of the Day (answer in place, once, not counted, the same all day, new at midnight,
  hidden without content), and the three entry points (Retake hidden when all right; the weakest
  subtopic button only for a single weakest). Pure helpers: `src/screens/__tests__/practiceData.test.ts`.
- **Changed because the spec changed:** `tabsHomeSettings.test.tsx` (Practice is no longer a
  placeholder: it now checks that the tab opens Topic Practice), `migrationDataSafety.test.ts`,
  `migrations.test.ts` and `diagnostics.test.ts` (the new table, index and migration tag added
  to their exact lists). `attemptResult.test.ts` was made faster with one `applyActions` call
  instead of 90 `answer` calls; its assertions are unchanged. No test was removed or weakened.

## Current status

M1: unit tests for the config schemas, `validateQuestionForExam` and the loader
(`src/config/__tests__`), the shipped PTCE and Pharmacy configs (`test/config`), and the exam engine
(`test/engine`, `src/engine/__tests__`), and the development content guard (`test/content`).
M2: the local database migrations and repositories (`test/data`, `src/data/__tests__`), the
outbox, the exam session service and the diagnostics (`test/data`, `test/app`).
M3: the theme, contrast checks and components (`test/theme`, `test/components`, `test/app`);
the app shell: start-up, routing, picker, tabs and Settings (`test/bootstrap`, `test/app`).
M4 (closed by the full-journey test in PROMPT 014): development content (`test/data`,
`test/config`, `test/lint`), the Exams tab and Intro
(`test/app`, `src/screens/__tests__`), the question screen, timer, review grid and calculator
(`test/app`, `test/exam`, `test/engine`, `test/data`), the stored result, results, answer review,
Exams completed rows and Home cards (`test/data`, `test/app`).
M5: practice, the free daily limit and the Question of the Day (PROMPT 015: `test/engine`,
`test/data`, `test/app`, `src/screens/__tests__`); flashcards (PROMPT 016); progress, mastery,
the streak and Home's mini bars (PROMPT 017: `src/engine/__tests__`, `test/data`, `test/app`).
M6: the server tables, their access rules and guards (PROMPT 019: `supabase/tests`, CI only); sign-in,
the encrypted session and the Account section (PROMPT 020: `test/backend`, `test/app`); the upload sync
(PROMPT 021: `test/data`, `test/app`).
Maestro (moved to M10) is not set up yet.

## Flashcard tests (PROMPT 016)

- **Schema:** `src/config/__tests__/flashcard.test.ts`: valid cards (with and without subtopic
  and hint), unknown status and fields, empty text, the 200/500/200 limits, the exam prefix (D22),
  another exam, an unknown domain or subtopic, duplicate ids, and messages that never contain card
  text.
- **Content:** `test/content/devContent.test.ts`: the 90 dev cards (60 Medications, 10 in each
  other domain) pass the schema and the PTCE config, are all drafts, have unique ids and fronts,
  and Medications has more cards than the free limit. The isolation scan also covers
  `dev-flashcards`.
- **Loader:** `test/data/devContentLoader.test.ts`: cards are written in content order, a card that
  is not a draft or has a duplicate or foreign id stops the whole load, a bundle without cards
  still loads, and remove deletes draft cards only.
- **Migrations:** `migrations.test.ts`, `diagnostics.test.ts` (new tables and indexes) and
  `migrationDataSafety.test.ts` (0004 to latest: the three tables are new and empty, and every old
  row, table and index is unchanged; then dev cards load, a review is saved and a question of the
  old simulation in progress cannot be added).
- **Leitner engine:** `src/engine/__tests__/leitner.test.ts`: each rating's box change, the
  maximum box, the intervals, reviews applied in time order, due dates in local days (a review at
  23:59), an injected calendar, a time-zone change, states, deck counts, and session order (due
  first, oldest due first, then new; at most 20).
- **Service:** `test/data/flashcardService.test.ts`: deck counts, session order, ratings with their
  id-only outbox events (and nothing written when the outbox refuses), refused ratings, due at
  local midnight and after a time-zone change, the free limit (50 of 60; a locked card cannot be
  rated; full access sees 60; a policy number), and My cards (add with event, stem, answer and
  explanation, duplicate does nothing, remove, outside the limit, source `my-cards`, not while the
  question is in a simulation in progress, not when the question cannot be opened).
- **Screens:** `test/app/flashcards.test.tsx`: the deck list with counts in text, the empty state,
  locked count and See plans, full access, a whole session (reveal, announcement, ratings saved
  with outbox entries, progress, summary counts, counts after), tap to flip, due before new,
  leave confirmation (X and Android back) with no resume, locked cards never shown, an empty
  deck, Reduce Motion (no flip animation when on), no keep-awake, and Add to flashcards from
  practice feedback and answer review ("Already in My cards", remove, My cards study), hidden
  during a simulation in progress.
- **Changed because the spec changed:** `tabsHomeSettings.test.tsx` (Flashcards is no longer a
  placeholder). These tests now also expect the new flashcard count, tables or indexes:
  `devContentLoader.test.ts`, `practiceService.test.ts` and `migrationDataSafety.test.ts` (the
  `flashcardCount` field), and `migrations.test.ts` and `diagnostics.test.ts` (the lists). No test
  was removed or weakened.

## Progress, streak and My cards tests (PROMPT 017)

- **Rules:** `src/engine/__tests__/progress.test.ts`: mastery below and from 5 answers, rounding
  half up, the 30-day window start, the last days across a month and year end, and the streak (0,
  1 today, 1 yesterday, a run ending today, a run ending yesterday, a missed day, a year end).
- **Service:** `test/data/progressService.test.ts` over the real PTCE dev content, with the
  calendar injected (`offsetCalendar`):
  - no activity (empty trend, "not enough data", 7 empty days, no streak);
  - the trend: at most 10, oldest to newest, abandoned and in-progress attempts left out;
  - mastery: unscored questions never count (the seed answers them right and the scored ones
    wrong: each domain is 0 of its scored count), simulation + practice + QOTD + retake, "not
    enough data" under 5, the 30-day window edge (23:59:59.999 the day before is out), local
    midnight and a time-zone change moving an answer in and out; subtopics the same way;
  - activity: 7 days, the three question sources and reviews, the oldest day shown and the one
    before it, and a time-zone change moving an answer to the next day;
  - streak: 0, 1, runs ending today and yesterday made of different activities, a missed day,
    local midnight (23:59 and 00:01), an abandoned simulation not counting;
  - flashcard totals with the free limit and with full access, and after one rating;
  - Home's summary matching the full data; invalid exam, clock and stored data;
  - **2g timing:** 20 simulations, 2,000 answers and 5,000 reviews. Until PROMPT 018 the test
    asserted a median under 300 ms; seen about 70 ms alone and 86 to 279 ms in full parallel runs.
    PROMPT 018 moved the precise timing to `npm run bench` and left a 1,000 ms guard (see
    "Performance bench"). PROMPT 023.1 raised the guard to 3,000 ms.
- **Screens:** `test/app/progress.test.tsx`: every section empty with its hint; readiness, the
  trend's text alternative ("Simulation scores, oldest to newest: 50.0%, 62.5%"), Questions done
  and To exam; domain values with the weakest in words; "Not enough data" then a value; the 7-day
  row's counts and text alternative; the streak badge's label; a domain's topics and back; an
  unknown domain; no keep-awake. `test/app/home.test.tsx`: the four mini bars from a simulation,
  "Not enough data", bars hidden when the summary fails, and the QOTD streak (none, 1 after
  answering, 2 from earlier days).
- **My cards (step 1):** `test/app/flashcards.test.tsx`: the list from the deck, Remove with
  Cancel and Remove (outbox event, announcement, empty state, back), a failed remove, no See
  cards when empty; Remove in a My cards session (next card, last card ends with the summary, a
  failed remove, not offered in a domain deck). `test/data/flashcardService.test.ts`:
  `personalCards` order and content, hidden during a simulation, and the lighter review read
  still refusing an impossible time or card id. `src/strings/__tests__/devContentStrings.test.ts`:
  the new load message.
- **Changed because the spec changed:** `tabsHomeSettings.test.tsx` (Progress is no longer a
  placeholder; the load message names flashcards) and `exams.test.tsx` (the load message). No
  test was removed or weakened.

## Parallel workers and memory (PROMPT 017)

- **Setting:** `maxWorkers: 4` in the `jest` block of `package.json`. Jest's default on the
  development PC (8 logical CPUs) was 7 workers.
- **Why:** the development PC has 7.9 GB of RAM and 4 physical cores (8 logical). One worker
  running a heavy app test file (`test/app/examLeave.test.tsx`, measured with
  `process.memoryUsage()` after each test) uses about 950 MB, and about 780 MB of that is already
  in use after the first test. Most of it comes from loading `expo-router` (about 11.7 s to
  import alone) and `expo-router/testing-library` (about 4.6 s); the app's own route files load in
  under 1 s together. With 7 workers the machine ran out of free memory (40 to 250 MB free) and
  swapped heavily (up to about 25,000 pages a second), so a test that takes 1.5 s alone passed the
  20 s timeout. One run with extra load crashed workers with "Jest worker ran out of memory".
- **Measured, full suite, PC awake (logs kept in `.logs/`, not committed):**

  |              | 7 workers (default)    | 4 workers             |
  | ------------ | ---------------------- | --------------------- |
  | Result       | 1,375 passed           | 1,375 passed          |
  | Jest time    | 219 s                  | 175 s                 |
  | Slowest test | 14.6 s (`fullJourney`) | 7.8 s (`fullJourney`) |
  | Slowest file | 104 s (`examLeave`)    | 33 s (`examLeave`)    |

- **Failures this explains:** the timeout of `examScreen.test.tsx` "restore (4c) › shows a
  finished attempt as results, not as questions" in the PROMPT 017 Step 0 check (exceeded
  20000 ms, file 84 s), and most likely the 3 failures in the first `npm run check` on main after
  the PROMPT 016 merge (that log was deleted before it was read, so their names are unknown).
- **Rejected alternative:** making the slow tests lighter (for example seeding through services
  instead of tapping through screens). Each app test's own work is about 2 to 3 s; the memory is
  in the libraries every app test file loads, not in the tests' own work, so lighter tests would
  not stop the swapping. Raising timeouts or adding retries was not considered (CLAUDE.md).
- **If it happens again:** if "Jest worker ran out of memory" appears, or a test times out only
  in a full run, stop and report it with the kept log rather than working around it. Close other
  heavy programs before a full run on this PC, and keep the PC awake (sleep during a run makes
  every running test time out).
- **It happened again (2026-12-19), in a child process:** the first `npm run check` on main for the M5
  record merge (333553c) failed: exit 1 after 329 s, 2 of 1,489 tests, both in
  `test/config/metroDevContent.test.ts` ("resolves to the stub when the variable is unset" and
  "... is "true" (only "1" enables it)"). The small Node process that test starts crashed with
  "FATAL ERROR: Zone Allocation failed - process out of memory" while using about 14 MB, so Windows
  had no memory to give it; the second failure had no error text. The commit changed docs only,
  and the same commit had passed on its branch (205 s). Nothing was pushed. After the owner
  restarted the PC and closed other programs, the same commit passed (exit 0, 183 s, 1,489 tests),
  with 1.57 GB free when the check started. Low memory fits both runs but is not proven; what was
  using it was not found. Logs kept: `.logs/check-m5-record-main.log` (failed) and
  `.logs/check-m5-record-main-2.log` (passed).

## Performance bench (PROMPT 018)

- **Why:** timing assertions fail at random under load and on CI. The PROMPT 017 2g test (median
  under 300 ms) passed with medians from about 70 ms alone up to 298 ms in a full parallel run on
  the development PC, so a busy machine, not the code, decided the result. A shared CI runner is
  slower and less steady still.
- **What changed:** the precise timing moved to `npm run bench` (`bench/progress.bench.ts`,
  run with `jest --runInBand` and its own `--testMatch`, so `npm run check` and CI never run it).
  It prints the median and the full range over 15 runs and asserts nothing about time. The data
  sizes are the 2g ones: 20 submitted simulations, 2,000 practice answers and 5,000 flashcard
  reviews (`seedLargeProgressData` in `test/data/progressSetup.ts`, shared with the tests).
- **Measured paths:**
  - the whole Progress build (`progress.progress`);
  - the flashcard decks (`flashcards.decks`, the Leitner replay for every deck);
  - a flashcard session build (`flashcards.buildSession`, the Medications deck).

  Before PROMPT 018 only the Progress build had a timing assertion; the Leitner reads had none.

- **Guards in the normal suite:** `test/data/progressService.test.ts` "performance guards"
  builds the same data and asserts one Progress build, and one decks plus session read, each
  under 3,000 ms. That catches a real regression (a query per item, say), not machine load.
- **Raised from 1,000 to 3,000 ms (PROMPT 023.1, reviewer):** on 2026-12-21 a full `npm run check`
  failed once because the Progress build measured 1,044 ms (`.logs/check-023-0-FAILED.log`). The PC was
  busy: the whole Jest run took 304 s against about 205 s normally. The file alone passed, and the next
  full run on the same code passed. The bench measures this build at 72 to 246 ms, so 1,000 ms was
  within reach of machine load alone. 3,000 ms still catches a real regression. The precise numbers stay
  in `npm run bench`. No other guard was changed.
- **When:** run `npm run bench` at each milestone check, with the machine otherwise idle, and
  add the numbers to the table below.
- **Results (development PC, i5-8250U, 7.9 GB RAM; median and range over 15 runs):**

  | Date       | Commit                    | Progress build      | Decks (Leitner)  | Session (Leitner) |
  | ---------- | ------------------------- | ------------------- | ---------------- | ----------------- |
  | 2026-12-18 | PROMPT 018, step 1        | 72 ms (70 to 77)    | 26 ms (25 to 28) | 22 ms (20 to 51)  |
  | 2026-12-18 | PROMPT 018 head (ebbdac4) | 164 ms (154 to 190) | 56 ms (52 to 84) | 43 ms (41 to 48)  |
  | 2026-12-18 | step 1 code, re-run then  | 175 ms (156 to 246) | 91 ms (70 to 96) | 67 ms (42 to 75)  |

  The two later rows were measured one after the other, a few hours after the first: the step 1
  code itself was as slow then, so the rise is the machine's state (temperature or background
  work), not the PROMPT 018 code. This is why the numbers are read as a range and only a loose
  guard (3,000 ms since PROMPT 023.1) runs in the suite. Logs: `.logs/bench-018-*.log` (not committed).

  M5 milestone check (2026-12-18): the owner reported "M5 phone check passed" without the bench
  lines, so no row is recorded for it. Add one when the numbers are sent.

## Today's plan, Avg pace and Diagnostics tests (PROMPT 018)

- **Avg pace (D58):** `src/engine/__tests__/progress.test.ts`: null with no simulation or none
  with answers, total ÷ total (not an average of averages), the last 3 only, 0-answered skipped,
  rounding half up to whole seconds with integer maths, the exam pace from minutes and questions.
  `test/data/progressService.test.ts`: config exam pace, the last 3 submitted with abandoned, in
  progress and 0-answered left out, a partly answered simulation, a stored time used that is not
  valid. `test/app/progress.test.tsx`: "Not enough data", "Exam pace: 1 min 13 s", a slower pace
  in words, no cue at or under the exam pace.
- **Today's plan (D59):** `src/engine/__tests__/todayPlan.test.ts`: the order; Finish replacing
  Take; the 7-day window and its edge (6 and 7 days before); 3 days within 14 days of the exam (14,
  15, today, a passed date); nothing startable; N's choice; done when submitted today naming that
  simulation; the focus domain, its ties and the weight fallback; free 10 against full access 20
  or 30; practice done at N answers; flashcards hidden, capped at 20, done when all reviewed or
  after 20 reviews. `test/data/flashcardService.test.ts` ("today's plan: due cards") and
  `test/data/progressService.test.ts` ("simulation days"): due at the start of today, Again
  today, local midnight, locked cards, a time-zone shift, abandoned attempts, invalid exam and
  clock. `test/app/todayPlan.test.tsx`: the card on the first day, opening the practice set and
  the Intro, the QOTD line, ticks after 10 answers and a submission, the reset at local midnight
  and the 7-day return, Finish opening the exam, full access 20 and 30 with the 3-day rule, due
  flashcards ticking and opening Flashcards, no date with the Settings link, a passed date.
- **Picker hint:** `test/app/routingAndPicker.test.tsx` checks the full hint text for today, 1
  day and 23 days.
- **Diagnostics JSON check:** `test/data/diagnostics.test.ts`: PASS with the real version, FAIL
  when `json_each` is missing (the version still shown), FAIL with what it read for wrong values,
  FAIL without a version when `sqlite_version()` fails; skipped when the database cannot open.
  `test/app/diagnostics.test.tsx`: the row, its PASS and its FAIL with the reason and version.

## M5 phone check (PROMPTs 015 to 018)

One thorough check closes M5 (merge process of 2026-12-18). Use the iPhone with Expo Go and the
`prompt-018-todays-plan` branch (or `main` after the merge). 📷 marks a screenshot to send back.
Steps 1 to 18 run in development mode; steps 19 to 22 need production mode.

Setup and Diagnostics

1. On the PC: `git fetch`, check out the branch, `npx.cmd expo start`, open the app in Expo Go.
   No new packages are needed.
2. Settings > Developer > Reset local data, then Load development content: "Loaded 90 questions,
   1 form and 90 flashcards".
3. Settings > Developer > Diagnostics: all 8 checks PASS, including "JSON functions (json_each)
   and SQLite version" with "SQLite 3.x.y" under it. 📷 Write down the version.

Exam picker and Today's plan

4. Tap the exam pill, pick PTCE, choose a date about 3 weeks away: the hint reads "N days away.
   We'll set a daily study goal for you." 📷 Continue.
5. Home: the Today's plan card shows "0 of 2 done", "Based on your exam date", "Take Simulation 1",
   "Practise 10 questions in Medications" and "Answer today's Question of the Day above." 📷

Question of the Day and streak

6. Answer the Question of the Day: right or wrong with the explanation, "Answered today" and a
   "1-day streak" badge. The plan's Question of the Day line is gone.

Practice and the free limit

7. Tap "Practise 10 questions in Medications": a Medications set of 10. Answer all 10 (Check
   after each).
8. Back on Home: the practice row shows a tick and "Done"; the card says "1 of 2 done". 📷
9. Practice tab: the free daily limit card "You've used today's 10 free questions" with "More free
   questions at midnight, in …".

Flashcards

10. Flashcards tab: four domain decks and My cards with counts in words; Medications shows "10
    more cards with Premium". Study a Medications session: Show answer, rate Again, Good and Easy.
11. Add a question to My cards (from a practice answer). Flashcards > My cards > See cards: the
    card is listed; Remove asks first and removes it. Add one again, study My cards, and use Remove
    card in the session (asks first; the next card shows).

Simulation, Home and Progress

12. On Home tap "Take Simulation 1": the Intro opens. Start, answer a few questions, leave with
    the back control. Home shows the Continue card and the plan's first row "Finish Simulation 1".
13. Tap "Finish Simulation 1", finish and submit. Back on Home: "Take Simulation 1" shows a tick
    and "Done"; the readiness card shows four domain mini bars (values in text, "Not enough data"
    under 5 answers). The practice row may now name the weakest domain. 📷
14. Progress tab: readiness, the "Simulation scores" bar, Questions done, To exam, "Avg pace per
    question" with a value like "1 min 20 s" (or "28 s"), "Exam pace: 1 min 13 s", and "Slower
    than exam pace" only when slower. 📷
15. Domain Mastery: values in text, "Weakest" in words when one domain is lowest; tap a domain:
    its provisional topics; Back returns.
16. "Last 7 days": today's bar with "questions · cards" in text and the streak badge; the
    Flashcards card with New, Learning and Mastered.

Exam date states

17. Settings: clear the exam date. Home: the plan shows "Set your exam date" instead of "Based on
    your exam date"; tapping it opens Settings. Set the date again. (A passed date cannot be chosen
    in the app; that state is covered by tests.)
18. Optional, the next morning: open Home before studying: the ticks have reset ("0 of N done").

Keep-awake in production mode (settles the PROMPT 014 record)

19. Stop Metro (Ctrl+C) and run `npx.cmd expo start --no-dev --minify`; reload the app. Make sure
    the phone's Auto-Lock is set (for example 30 seconds).
20. Start Simulation 1 again (or resume one) and leave the phone untouched past the Auto-Lock time:
    the screen stays on.
21. Leave the exam. On Home, wait past the Auto-Lock time: the screen dims and locks.
22. Do the same on Practice, Flashcards and Progress: each dims and locks.

Bench and report

23. On the PC, close other heavy programs and run `npm run bench`. Copy the three lines
    ("Progress build", "Flashcard decks", "Flashcard session build").
24. Send back: PASS or FAIL for each step (with what was seen for any FAIL), the 📷 screenshots,
    the SQLite version and the bench lines. They are recorded in DEVELOPMENT_STATUS.md and in the
    bench table above.
25. If keep-awake (steps 20 to 22) fails, say so: the PROMPT 014 keep-awake record is corrected
    then.

## Server database tests (PROMPT 019)

The tests in `supabase/tests/database` use pgTAP, a test library that runs inside Postgres.

| File                           | Tests | Covers                                                                       |
| ------------------------------ | ----- | ---------------------------------------------------------------------------- |
| `01_rights.test.sql`           | 20    | RLS on every table, the exact rights of each role, new tables start closed   |
| `02_isolation.test.sql`        | 47    | User A cannot read, add, change or delete user B's rows, in any table        |
| `03_own_rows.test.sql`         | 30    | Anonymous accounts, entitlements, deletion requests, deleting an account     |
| `04_guards.test.sql`           | 24    | The owner never changes; old revisions are ignored (D61); server times       |
| `05_logs_and_repeats.test.sql` | 23    | Logs cannot be changed; sending the same id twice is harmless                |
| `06_constraints.test.sql`      | 47    | Every limit on ids, statuses, times and sizes, and the app's own values pass |

**They run only in CI** (A11): they need Docker, which is not installed on the development PC for
lack of memory. So `npm run check` does not include them, and a change to `supabase/` is "expected,
not verified" until the **Database** job is green in the Actions tab. Never run `supabase start`
on the development PC.

Two small Jest tests do run everywhere: `test/data/serverSchema.test.ts` checks that the statuses,
ratings and sources the server accepts are the ones the app uses, and `serverConfig.test.ts` checks
the sign-in settings and that no project or key is committed.

When the Database job fails, open the red step:

- **Start Supabase**: usually a migration with an SQL error (the log names the file), or a failed
  download. Re-run once for a download problem.
  - CI run #81 on 46cbc8c, attempt 1 (PROMPT 026, seen by the reviewer): "failed to bind host port
    0.0.0.0:54322: address already in use". The database tests did not run; attempts 2 and 3 passed.
    Likely cause: 54322 (the local database port) is inside Linux's default range for outgoing connections,
    32768 to 60999 (`net.ipv4.ip_local_port_range`), so another connection on the runner can hold it for a
    moment. Not confirmed: the runner's own range was not seen. The step now prints it.
  - Since PROMPT 026 the step itself tries once more when starting fails. It shows what holds port 54322,
    stops Supabase, removes its containers, waits 15 seconds and starts again. A second failure fails the
    job. Only starting is retried: the lint and the database tests never are, so a failed test stays red.
- **Lint the database functions**: a mistake inside a trigger function.
- **Run the database tests**: lines starting with `not ok` name the failed rule.

A new table needs: RLS, grants and policies in its migration, its name in `01_rights.test.sql`, and
isolation tests in `02_isolation.test.sql`. The first test fails until that is done.

## Sign-in and backend tests (PROMPT 020)

| File                                   | Covers                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------ |
| `test/backend/config.test.ts`          | Missing settings, addresses that are not https, every kind of server key |
| `test/backend/sessionStorage.test.ts`  | Encrypt and decrypt, nothing in plain text, damaged data, a lost key     |
| `test/backend/client.test.ts`          | The client's options, the 15 s limit                                     |
| `test/backend/accountService.test.ts`  | Guest sign-in, offline, retry, refresh, the profile row, email codes     |
| `test/backend/deviceAccount.test.ts`   | What goes to secure storage and what to plain storage                    |
| `test/app/account.test.tsx`            | Start-up, Settings > Account, every message, the 60-second wait          |
| `test/app/backendDiagnostics.test.tsx` | The Backend rows in Diagnostics                                          |
| `test/lint/backendBoundary.test.ts`    | The import rule and the console rule, with the real ESLint settings      |
| `src/lib/__tests__/log.test.ts`        | Hiding secrets in logs, masking an address                               |

- **No test reaches the network.** `test/setup/noNetwork.ts` removes the two Supabase variables and makes
  `fetch` throw in every test. `accountService.test.ts` runs the real Supabase library against a small
  fake server (`test/backend/fakeServer.ts`). So the fake's answers are only as right as our reading of
  Supabase's documentation: the phone check against `examtwin-dev` is the real proof.
- Screen tests use `fakeAccount` (`test/helpers/account.ts`), which has no backend unless told otherwise.

## Diagnostics and failed saves (PROMPT 020.1)

| File                                  | Covers                                                                       |
| ------------------------------------- | ---------------------------------------------------------------------------- |
| `test/data/deviceDiagnostics.test.ts` | Diagnostics twice on the app's open database, then a save; the error text    |
| `test/lint/rawGetBoundary.test.ts`    | Raw `db.get(sql...)` is an error in `src`; other `get` calls are not         |
| `test/app/saveFailures.test.tsx`      | Every save path without a forced failure before: the message, then the retry |

- `deviceDiagnostics.test.ts` runs expo-sqlite's own JavaScript and Drizzle's expo driver on a real file.
  Only the native module is replaced (`test/helpers/phoneSqlite.ts`, on Node's built-in SQLite). sql.js
  could not show the bug: its driver finishes every statement. With the old code the first two tests
  fail with the phone's error. It is still an emulation: the phone check below is the proof.
- `saveFailures.test.tsx` uses `PRAGMA query_only`: writes fail and reads work, as they did on the phone.
- Failed saves tested elsewhere: exam answers (`examScreen`, `examLeave`), Submit (`reviewGrid`), End
  and start (`oneSimulation`), the profile row (`account`, `accountService`).

## Jest ignores .logs/ (PROMPT 021)

`.logs/` holds check logs and may hold scratch files. In PROMPT 020.1 Jest collected a scratch test from
it and the check failed. `testPathIgnorePatterns` and `modulePathIgnorePatterns` in `package.json` now
leave the folder out. `test/config/jestIgnoresLogs.test.ts` puts a test file there and asks Jest itself
which tests it would run.

## Upload sync tests (PROMPT 021)

| File                                             | Covers                                                                       |
| ------------------------------------------------ | ---------------------------------------------------------------------------- |
| `test/data/syncService.test.ts`                  | The sender: mapping, repeats, D61, batches, timing, failures, start and stop |
| `test/data/outboxRepository.test.ts`             | The outbox revision, what may be sent, the counts                            |
| `test/data/userExamRepository.test.ts`           | Exam and date changes queue one event, revision + 1                          |
| `test/data/migrationDataSafety.test.ts`          | App migration 0006 keeps every existing row                                  |
| `test/data/serverSchema.test.ts`                 | The server migration only adds                                               |
| `test/backend/accountService.test.ts`            | When the sync may use the session                                            |
| `test/app/backup.test.tsx`                       | The Account line and the Outbox section of Diagnostics                       |
| `test/bootstrap/bootstrap.test.tsx`              | "Reset local data" stops the sender first                                    |
| `supabase/tests/database/07_changed_at.test.sql` | `changed_at` and `ended_at` (pgTAP, CI only)                                 |

- `syncService.test.ts` uses the real data layer, account service and Supabase library. The server is
  `test/backend/fakeServer.ts`, which copies the rules of the real tables that matter here (owner, repeats,
  revisions). It is our reading of them: the check against `examtwin-dev` below is the proof.
- Ten rules were broken on purpose, one at a time. Nine made a test fail. The tenth (the filter for
  simulations in progress) had a second guard behind it, so a check was added that no refusal is counted.
- The app's tests use a fake account with no server unless a test gives it one.

### Failed changes and wording (PROMPT 021.1)

- `syncService.test.ts`: a new round after a day (only on the foreground) and after an app update, 3 tries a
  round, the stop after 7 rounds, "Try again", the server-update errors, and an answer from a clock 3 days
  ahead that is accepted on a later round.
- `outboxRepository.test.ts`: the same rules at the level of the table; `migrationDataSafety.test.ts`:
  migration 0007.
- `backup.test.tsx`: the button, the Diagnostics rows, and the times for US, British and German phones and
  for a US phone set to 24 hours. The 12/24-hour setting is a mock there: the phone check is the proof.

## Download, sign-in and sign-out tests (PROMPT 022)

| File                                                  | Covers                                                                                                      |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `test/data/download.test.ts`                          | Full restore over several pages, invalid rows, overlap, profile and card rules, two phones, missing content |
| `test/data/accountSwitch.test.ts`                     | Signing in and out: what is cleared and kept, a crash halfway, the revision after a reset, a lost guest     |
| `test/data/syncService.test.ts`                       | Three ratings of one card give three server rows; reading both forms of `answers`                           |
| `test/data/migrationDataSafety.test.ts`               | App migration 0008 changes no existing table or row                                                         |
| `test/backend/accountService.test.ts`                 | The sign-in requests, and the same answer with and without an account                                       |
| `test/app/signIn.test.tsx`                            | The screens: every step and error, the warning, the restore, Sign out, Diagnostics                          |
| `supabase/tests/database/08_answers_version.test.sql` | Both forms of `answers`, and what is refused (pgTAP, CI only)                                               |

- Two phones are two complete data layers on one fake server, each with its own database and session.
- The email itself, the real server and the real code are not tested here. The phone check below is the proof.

## Clean-ups, Edge Functions and account deletion tests (PROMPT 023)

| File                                                   | Covers                                                                                    |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `test/backend/accountService.test.ts`                  | "Save your progress" answers the same for every address; the deletion requests            |
| `test/app/account.test.tsx`                            | The one code-step text of Save your progress                                              |
| `test/data/outboxRetention.test.ts`                    | Only sent events older than 30 days go, once a day; waiting and failed ones and data stay |
| `test/data/accountSwitch.test.ts`                      | Deleting: order, success, both failures, lost answers, a crash, the owner deleting later  |
| `test/app/deleteAccount.test.tsx`                      | The screen: its texts, DELETE exactly, success, both messages, Try again                  |
| `test/data/serverSchema.test.ts`                       | No key in the functions or `config.toml`; nothing reads the body; same library version    |
| `supabase/functions/tests/delete_account_test.ts`      | The function: no or bad token, only the caller is deleted, no secret in a log (Deno, CI)  |
| `supabase/tests/database/09_account_deletion.test.sql` | Every table cascades from the sign-in user; deleting removes every row (pgTAP, CI)        |

### A deleted or refused email account (PROMPT 023.1, D77)

| File                              | Covers                                                                                                                                                                                                                      |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test/data/accountEnded.test.ts`  | Confirmed deletion clears and sends nothing; a refusal keeps every row, sends nothing, makes no guest; signing in to the same or another account; Start fresh; offline and server errors; an unknown owner is never a guest |
| `test/app/accountEnded.test.tsx`  | The signed-out card, Sign in without and with the warning, Start fresh and its failure, the notice                                                                                                                          |
| `test/data/accountSwitch.test.ts` | A lost guest is still sent again under new ids (D73)                                                                                                                                                                        |

- These run the real supabase-js against the fake server. It can shorten sessions, expire access tokens and
  take sessions back (until the user signs in with a code again).
- The library starts up with real timers and reads the real clock to decide that a token has expired. So
  the tests that need an expired session wait until the server has heard nothing for 1.1 s, and a reopened
  phone is given up to 5 s to settle.
- Console allowances for supabase-js, by exact text, all in `test/data/accountEnded.test.ts` (PROMPT 023.2):
  - the two "refuses the session" tests: warn `/^AuthApiError: server text for refresh_token_not_found$/`;
  - the three "D77 c" tests (no connection, 503, 500): warn `/^AuthRetryableFetchError: /` and error
    `/^AuthApiError: server text for unexpected_failure$/`.
  - No other test allows a supabase-js message. Signing in again, signing in to another account and Start
    fresh begin from the state a refusal leaves (no stored session, the ended mark), so nothing is refused
    in them. Five runs at once: all passed.
- Two full runs failed before that (`.logs/check-0231-3-FAILED.log`, `.logs/check-0231-4-FAILED.log`): first
  a library warning under load, then a stopped phone that refreshed its session late, so the reopened phone
  found a valid one. Both were the tests' timing, not the app. Each fix was run five times at once, twice.

### Data of another project (PROMPT 023.2, D78)

| File                                     | Covers                                                                                                                                                                                             |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test/data/accountEnded.test.ts`         | The sync notes the project; a deletion with an unknown or another project keeps every row, sends nothing, makes no guest; an old row is filled in only after the project answered as the same user |
| `test/app/accountEnded.test.tsx`         | The same in the app: signed out, nothing removed, no notice; signing in again shows the replace warning                                                                                            |
| `test/data/migrationDataSafety.test.ts`  | Migration 0011 from 0010 with real data: one empty column, nothing else changed                                                                                                                    |
| `test/scripts/liveDeletionCheck.test.ts` | The live check: refuses before sending anything, prints status and code only, never a token or a key                                                                                               |

- A match still clears: the D77 tests of a confirmed deletion run with the project the sync noted.
- Mutation check (2026-12-23): with the project comparison removed from `DownloadStore.isFromProject`, 5
  tests failed (the two D78 data tests, the two D78 app tests and the replace warning). Log:
  `.logs/mutation-0232-project.log`.

### Sync after an offline start (PROMPT 023.3)

| File                             | Covers                                                                                                                                                                                |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test/data/offlineStart.test.ts` | A guest and an email account opened offline: online while open, return to the foreground, retries within D68 while offline, sent exactly once; a first launch offline makes one guest |
| `test/data/accountEnded.test.ts` | The whole D77 path: a real refusal, then signing in to the same account without a warning, every row kept, waiting changes sent; project stored and not known                         |
| `test/app/accountEnded.test.tsx` | An ordinary refusal of data from before 0011: no warning. After a deletion kept by D78: the warning                                                                                   |

- The tests move a fake clock. supabase-js and postgrest-js wait in real time (a retry of a failed GET waits
  1, 2 and 4 s), which the fake clock never reaches. That made a phone opened offline look stuck forever in
  the tests. The profile check now asks once (`.retry(false)`), like every sync request since PROMPT 021.
- Mutation checks (2026-12-23): without `.retry(false)` 6 of the 8 offline-start tests fail; with the sync
  asking without "hurry" again, the 3 foreground tests fail. Logs: `.logs/mutation-0233-a-retry.log`,
  `.logs/mutation-0233-b-hurry.log`. Five runs at once of both files: all passed.
- A first launch is always a guest, so that case is tested for a guest only.

### Another user ID behind the same email (PROMPT 023.4, D79)

| File                                  | Covers                                                                                                                                                         |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test/data/accountEnded.test.ts`      | Cases (a), (b), (c): the warning before anything is cleared or sent; Cancel keeps every row, waiting change and the stored session; Confirm replaces           |
|                                       | The app closed while the warning is open, then opened: every row kept, nothing sent, still signed out                                                          |
|                                       | Adopting fails (no connection, server refuses): nothing cleared, the warning can be answered again; leaving meanwhile is a no; offline at the check: no change |
| `test/data/accountSwitch.test.ts`     | A guest with progress who did not agree: nothing cleared or sent, Cancel and the sync goes on; nothing to lose: no warning                                     |
| `test/backend/accountService.test.ts` | The checking client saves nothing on the phone and the sync cannot use it; adopt and drop; a wrong code holds nothing; adopting offline changes nothing        |
| `test/app/accountEnded.test.tsx`      | The warning's approved words, Cancel, "Sign in and replace" without a second code, its failure shown on the warning, the screen going away                     |

- The same user ID still gets no warning: the D77 same-account tests and the whole-path test of PROMPT 023.3
  pass unchanged, and so do the D75 tests and the D70 screen tests. Five data tests of D70 and D77 now pass
  `agreed` to `accountSwitch.signIn` and are otherwise unchanged: in each, the phone holds progress and the
  app would have shown the D70 warning first (the screen passes the same). One service test checks the
  token's user instead of its first letters, because the tokens changed (below).
- The fake server now gives JWT-shaped access tokens, because supabase-js decodes a session's token when it is
  adopted. `server.userOf` says whose a token is, so the tests check that nothing went out as the other user.
- Mutation checks (2026-12-23), on the four test files above that use the real sign-in path:
  - user ID comparison replaced by `false` (another ID taken for the same): 26 tests failed.
  - replaced by `true` (the same ID taken for another): 5 failed, the D77 same-account tests.
  - the warning removed with the comparison kept (the shape of the bug): 20 failed, every D79 test.
  - Logs: `.logs/mutation-0234-replaces-false.log`, `-replaces-true.log`, `-no-warning.log`. A first try of the
    last one did not compile (my edit), so its log is kept as `-no-warning-SYNTAX-ERROR.log`.

### The dependency audit (PROMPT 023.5, D80)

| File                              | Covers                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test/scripts/auditCheck.test.ts` | The real report of 2026-12-24 passes; another high or critical finding, a new or raised domutils advisory, an accepted ID in another package, an unreadable advisory ID fail; the last day passes, the next fails; no output, not JSON, cut off, npm's own error, missing list or totals, totals without findings, a stopped or failing npm fail; the reason and expiry print every run |
| `test/lint/svgBoundary.test.ts`   | src uses no react-native-svg subpath, no SvgCss, SvgXml, SvgUri, LocalSvg or the like and no .svg file; it fails with a message pointing to D80                                                                                                                                                                                                                                         |

- The fixture `test/scripts/fixtures/npm-audit-2026-12-24.json` is the real `npm audit --omit=dev --json` of
  that day: package names and advisories only.
- The guard was shown failing on real code: a temporary `src/components/SvgGuardProbe.tsx` importing SvgXml
  from `react-native-svg/css` made it fail with the D80 message and its lines (`.logs/guard-demo-0235.log`).
  The file was removed.
- Mutation checks of the script (2026-12-24): without the package check 1 test failed, without the expiry 1,
  with only critical blocking 7, with a stopped npm ignored 1. Logs: `.logs/mutation-0235-*.log`.
- The bundles of D80 were checked with `npx expo export --platform ios --platform android --source-maps` into a
  folder outside the project, then deleted.

### Adding a guest's progress to an account (PROMPT 024.1, D81)

| File                                    | Covers                                                                                                                                |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `test/data/guestMerge.test.ts`          | Add my progress: every row once under new ids, the twin card dropped and its review moved, the account's exam wins, the guest deleted |
|                                         | The guest's exam only when the account has none; (C) cards over two pages; offline at the card read; Cancel                           |
|                                         | Don't add it: replaced, then the guest deleted; not deleted when the replacement failed                                               |
|                                         | (A) rows waiting through the download, the guest kept until they are sent; a row failed for good; an expired token; signed out        |
|                                         | The phone closed after the question, after the mark, after the session changed, after the merge, during the upload                    |
|                                         | Guest-only: an email account's data, a guest whose deletion is under way, a mark for another account                                  |
|                                         | (D) both answered today's Question of the Day: both kept and sent once, today shows the first, nothing more is sent                   |
| `test/backend/accountService.test.ts`   | The checked port reads as the checked user only; (B) the guest's own token, the session and phone unchanged; every refusal            |
| `test/backend/tokenSubject.test.ts`     | The user id of a token, and null for anything that is not one                                                                         |
| `test/app/signIn.test.tsx`              | The approved words, no warning before the code for a guest, all three buttons, "Added from this phone", zero counts left out          |
| `test/data/migrationDataSafety.test.ts` | 0011 to latest: only the three empty columns of migration 0012; the older upgrade tests list them too                                 |

- Changed tests, because the approved design changes the behaviour (decision 2): the three screen tests of the
  D70 warning before the code, for a guest, now test the question after the code (`signIn.test.tsx`). The
  D79 test of a guest who did not agree now expects `guest_progress` instead of `different_account`; every
  other check in it is the same. The D70 warning for email owners (`accountEnded.test.tsx`) is unchanged.
- The migration tests that list every column or migration tag now include 0012; nothing was taken out.
- The fake server's `delete-account` refuses an expired access token, as the gateway does (`verify_jwt`).
- Mutation checks (2026-12-27), each with the tests that must catch it:
  - the merge mark not used by `claim` (`if (false)`): 1 failed, the phone closed after the session changed.
  - the guest-only rule taken out of the merge (`mergesInto`): 1 failed, an email account's data.
  - the guest-only rule taken out of `markMerge`: 1 failed, the same test.
  - the guest-only check taken out of the question (`accountSwitch`): at first no test failed; a test was
    added (a guest whose deletion is under way), and then 1 failed.
  - the token check of B without "differs from the account": 1 failed, "never asks when the token is the
    account's".
  - the wait of A taken out: 4 failed, the deletion came before the rows were sent.
  - Logs: `.logs/mutation-0241-*.log`; the survivor's first run is `-guest-only-offer-SURVIVED.log`.
- PROMPT 024.1.1, a guest with nothing to lose:
  - `test/data/guestMerge.test.ts`: a new phone whose exam choice is still waiting and already sent, with an
    account that has an exam (it wins) and one that has none (the guest's is sent at revision 5, above the
    server's 4); a card added and removed; data that cannot be read (nothing cleared, still the guest); a
    guest whose deletion is under way (replaced, never added); an email account's data still gets D79.
  - `test/data/accountEnded.test.ts`: an owner kind not known (before migration 0010) still gets D79.
  - `test/app/signIn.test.tsx`: no question and no D79 text for a guest with only an exam choice.
  - Before the fix (`.logs/jest-02411-before-fix.log`), 7 of these failed: the waiting exam choice, the card
    added and removed, unreadable data and a guest under deletion all got `different_account` (D79's text);
    the exam choice already sent signed in, but the old guest was not deleted and, with an account without an
    exam, the guest's exam was lost.
  - Changed tests (decision 3): three screen tests where a guest with only the seeded exam signs in to an
    account with none ended at the exam picker. The guest's exam is now kept, so they end at Home; each also
    checks the exam is kept. The test of a guest under deletion now expects a sign-in with no warning.
  - Mutation checks: today's rule put back (only real progress handled as a guest's): 10 failed. Rule B without
    "equals the recorded guest": 1 failed ("never asks when the token is not the recorded guest's").
    Logs: `.logs/mutation-02411-todays-rule.log`, `-b-recorded-guest.log`.
- PROMPT 024.1.2, the approved words for unreadable data: `test/data/guestMerge.test.ts` checks that nothing
  is cleared (study rows, outbox, the mark), nothing is sent as the account, the new session is ended (no port,
  no adopt, no add or replace) and the guest's session still sends. `test/app/signInUnreadable.test.tsx`: the
  words on the code step, no question, no D79 text, no restore; three other errors keep their own text.
- Jest note: the `.sql` migrations are inlined by Babel, and Jest caches that by the importing file. After
  generating a migration twice under one name, run `npx jest --clearCache`. CI starts with no cache.

### Report a problem (PROMPT 024.2, D82)

| File                                                   | Covers                                                                                                                        |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `supabase/tests/database/10_question_reports.test.sql` | Rights (no read, change or delete; only the report columns); the owner and time set by the server; field checks               |
|                                                        | (B) a resend refused with 23505 and stored once; another user's id changes nothing; no row returned                           |
|                                                        | (A) 20 in 24 hours, the 21st refused with PT400 and its message; a request of 25 refused whole; 23 and 25 hours ago; the lock |
|                                                        | Only resolved_at changes, not even the server changes the rest; deleting a user deletes their reports; a guest may report     |
| `supabase/tests/database/01_rights.test.sql`           | The new table in the list of tables, and no rights for `anon` or `authenticated` on the whole table                           |
| `supabase/tests/database/09_account_deletion.test.sql` | A report for each user, so the test of every table linked to the user covers it                                               |
| `test/data/questionReports.test.ts`                    | The event and the row (never the option chosen, no user id, no time); saving, the phone's limit, a question in a simulation   |
|                                                        | Sending as this phone's user; (B) a known report taken as sent, in a request of one and of three                              |
|                                                        | (A) over the limit: waits 30 minutes again and again, never failed, other changes not held up; only the exact message counts  |
|                                                        | Offline; other refusals as usual; the comment never in Diagnostics; `serverAnswer` for both answers                           |
|                                                        | (C) new ids when moved; Add my progress; rule A not held up; nothing to lose; Don't add it; a lost guest; sign out; delete    |
| `test/data/serverSchema.test.ts`                       | The app and the migration agree: reasons, 20, 24 hours, 500 characters, PT400 and its message, the column grant               |
| `test/app/reportProblem.test.tsx`                      | The link in practice, review and the Question of the Day after answering, never in a simulation; the form, every state        |
|                                                        | Screen readers (radio group, labelled field, the counter not read out, alerts); no fixed heights, keyboard insets             |
| `test/app/progress.test.tsx`                           | The three values above the line are centred (the "Not enough data" fix)                                                       |
| `test/scripts/liveReportCheck.test.ts`                 | The live check: what it sends, what it prints, its refusals, and that it always deletes its user                              |

- **The database tests run only in CI** (job **Database**): Docker is not installed on the PC. They were not run
  before the push.
- Changed tests: `01_rights` and `09_account_deletion` list every table, so the new table was added to them
  (`01_rights` now plans 22 tests); nothing was taken out. Two screen tests' fake server ports
  (`backup.test.tsx`, `signIn.test.tsx`) got the new `addReports` method. The fake server knows
  `question_reports`, with the real table's rules.
- Not tested in pgTAP: that `ON CONFLICT` needs the read right (B). The app does not use it any more.
- Two requests at the same moment need two database connections, which pgTAP does not have: the test shows
  that the lock is taken. The live check below does not test it either.
- Mutation checks (2026-12-28), each caught by at least one test:
  - Data: the limit answer handled as a refusal (1 failed); PT400 read as the limit whatever its message (2);
    the wait counted as a try (1); the limit stopping the whole run (1); a duplicate not taken as sent (2); the
    insert asking for its row back (12); a moved report keeping its id (4); waiting reports not moved (4); the
    phone's limit taken out (1); a question in the simulation reportable (1); a user id in the row (14).
  - Screens: the Question of the Day link before answering (1); the thank-you with no report (9); the phone's
    limit not shown (1); the form closed on an error (1; its first run had a syntax error and is kept as
    `-ui-error-closes-SYNTAX.log`); the reasons not radios (3); the counter read out (1); no offline line (1);
    the Progress value not centred (1).
  - Logs: `.logs/mutation-0242-*.log`.

### Live check of question reports (PROMPT 024.2, the owner runs it)

After the migration is applied to examtwin-dev (DEPLOYMENT.md). From the ExamTwin folder:

```
node scripts/live-report-check.cjs
```

Type the examtwin-dev project ref when asked. Expected, from the migration and PostgREST's rules: (a) 201;
(b) 409 `23505`; (c) 401 or 403 `42501`; (d) 401 or 403 `42501`; (e) 201, then 400 `PT400` and "the limit's
own message: yes"; (f) 200. If (f) is not 200, delete the printed user in Authentication > Users.

- **VERIFIED on examtwin-dev**, run by the owner on 2026-12-28, all as expected: (a) 201; (b) 409 `23505`; (c) 403
  `42501`; (d) 403 `42501`; (e) the 21st report 400 `PT400` with its own message; (f) 200. HTTP 400 for `PT400`
  (change A) is shown; the app still depends only on the code and the message.

### "Your progress is backed up" only when it is (PROMPT 025)

| Test file                   | What it proves                                                                                                                                                                                                                                                                                                                                                                         |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test/app/backup.test.tsx`  | An email account sees "Signed in as {email}: your progress is backed up" once everything was sent, and only "Signed in as {email}" while a change waits, while the backup is paused, while a change failed, and while there is nothing to say yet (PROMPT 025.1); after Try again sends it, the full text is back. The wording for every status, and a guest never gets the email text |
| `test/app/account.test.tsx` | The two signed-in tests now expect the short text with "Backup paused", since their fake has no connection (the owner's rule, not a weaker test)                                                                                                                                                                                                                                       |

- Mutation checks, each caught by at least one failing test (tests failed): the claim always shown (6); never
  shown (3); shown while paused (4), while failed (2), while waiting (2). Logs: `.logs/mutation-025-*.log`.
- PROMPT 025.1: shown when there is nothing to say yet (2); always shown (7); never shown (4). Logs:
  `.logs/mutation-0251-*.log`. (PROMPT 025's "not shown when there is nothing to say yet" mutation is now the
  intended behaviour.)

### The 24 PTCE topics and old subtopic ids (PROMPT 026, D83)

| Test file                                       | What it proves                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test/config/shippedConfigs.test.ts`            | The PTCE has 24 subtopics, each of PTCB's 24 outline areas exactly once and in its own domain; `blueprintVerified` with 28, 15, 19 and 18 scored, 90 questions, 80 scored, 110 minutes; the exact former-subtopic list                                                                                                                                                                                                                                                                                                                                                            |
| `src/config/__tests__/examConfig.test.ts`       | Outline areas: required when verified, unique, one outline domain per domain, the "1.3" format. Former subtopics: never current, inside their domain, not listed twice, never empty                                                                                                                                                                                                                                                                                                                                                                                               |
| `src/config/__tests__/question.test.ts`         | A question saved under a former subtopic of its own domain still reads, whatever its status; one of another domain does not                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `src/engine/__tests__/subtopics.test.ts`        | Renamed ids map to one subtopic, split or unknown ones to none; the installed subtopic wins when it is in the same domain; names of former ids                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `src/screens/__tests__/resultSubtopics.test.ts` | A stored result splits a former topic question by question only when today's form matches its total and correct count exactly; otherwise it keeps the former topic whole; a current result is returned as stored (D42)                                                                                                                                                                                                                                                                                                                                                            |
| `test/data/oldSubtopics.test.ts`                | A real old phone (config and content from 46cbc8c, practice answers and a submitted simulation saved by the real services), opened with today's config: before and after loading the content again, Progress keeps every domain answer and counts old answers under today's subtopics; the old result keeps every total; review shows PTCE-ORD-D019 with its own answer, never D022; practice, retakes and the Question of the Day never offer a retired question. An old simulation in progress resumes and submits; a load that changes its form is refused and changes nothing |
| `test/data/devContentLoader.test.ts`            | 92 questions (2 retired drafts in no form) and 89 cards; a draft with a former subtopic is refused                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `test/data/practiceService.test.ts`             | A retired question is never offered, even in free content, and cannot be answered                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `test/content/devContent.test.ts`               | The moved questions, the 2 retired and 2 new ones and their form positions, no HIPAA card, the 16 subtopics with questions and the 8 without                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `test/app/practice.test.tsx`                    | A topic with no questions says "No questions yet", has no score or arrow and cannot be pressed; a direct link to it opens the empty state and saves nothing                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `test/app/provisionalTopics.test.tsx`           | An exam that is not verified still shows the provisional labels on Practice, Results and the subtopic breakdown                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `test/app/tabsHomeSettings.test.tsx`            | Settings > Developer says "Finish that simulation first" and writes nothing when the content would change the form of the simulation in progress                                                                                                                                                                                                                                                                                                                                                                                                                                  |

- Mutation checks, each caught (tests failed): the in-progress guard off (2); a draft may keep a former subtopic
  (1); a former subtopic of any domain accepted (1); former subtopics read only when retired (4); an empty topic
  pressable (1); a split id mapped to its first subtopic (5); retired questions offered (1, after a new test:
  the first run was not caught, as development retired questions are in no form); the result split without the
  total check (1) or the correct check (1) (after new tests: the first run was not caught). Logs:
  `.logs/mutation-026-*.log`.

### Short names, the Practice heading and unscored questions (PROMPT 026.1)

| Test file                            | What it proves                                                                                                                                                                                  |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test/config/shippedConfigs.test.ts` | Each subtopic has the approved short name for its outline area; no short name is over 40 characters; each keeps a description (the same as its name only for 1.2 and 2.5)                       |
| `test/app/practice.test.tsx`         | Practice shows the short names, never the descriptions. The "Practice by Domain" / "Current accuracy" row wraps and both labels can shrink                                                      |
| `test/app/progress.test.tsx`         | Progress topics show the short names, never the descriptions                                                                                                                                    |
| `test/app/examScreen.test.tsx`       | During a simulation an unscored question has the same parts as a scored one and no word that tells (pretest, unscored, not scored, not counted); the review grid labels both cells the same way |

- Layout cannot be measured in Jest: the heading row is tested by its style (wrap and shrink), and checked on a
  phone in the M7 check (step 5).
- Mutation checks, each caught (tests failed): an "Unscored" word on pretest questions (1); an extra part on
  pretest questions (1); the heading row without wrapping (1); a short name over 40 characters (2). Logs:
  `.logs/mutation-0261-*.log`.

### Live check of a deleted user (PROMPT 023.2, the owner runs it)

What the real sign-in server says about a deleted user. Only against examtwin-dev. From the ExamTwin folder:

```
node scripts/live-deletion-check.cjs
```

Type the examtwin-dev project ref when asked. The script makes one anonymous user and prints its ID. In
Supabase > Authentication > Users, delete that user within the hour, then press Enter. Expected, from the auth
server's source: (a) `GET /auth/v1/user` HTTP 403 `user_not_found`, (b) refresh HTTP 400
`refresh_token_not_found`.

- **VERIFIED on examtwin-dev**, run by the owner on 2026-12-23 with the access token still valid: `GET /auth/v1/user`
  returned 403 `user_not_found`; the token refresh returned 400 `refresh_token_not_found`. Both as expected.
- The app's behaviour on a real phone is still NOT VERIFIED (the PROMPT 023.1 phone steps below).

- **The function tests run only in CI** (job **Edge Functions**), because Deno is not installed on the PC.
  They need no secret and no network permission: the sign-in server is a fake.
- Not tested here: the real function on Supabase and the real deletion. The phone check below is the proof.

## M7 phone check (PROMPTs 026 to 031)

One check closes M7 (PROMPT 031). Each prompt of the milestone adds its steps here.

PROMPT 026 (the 24 PTCE topics), in a development build with development content:

1. Before loading the content again, open Practice, Progress and an old result: nothing crashes, and Progress
   shows the same domain totals as before the update.
2. With a simulation in progress, press Settings > Developer > Load development content: "A simulation in
   progress uses questions this content changes. Finish that simulation first. Nothing was loaded." Finish it,
   then load again: "Loaded 92 questions, 1 form and 89 flashcards".
3. Practice: no "Provisional topics" label. Each domain lists all its subtopics (8, 6, 4 and 6). Topics with no
   question yet (for example Medications > Therapeutic duplication) say "No questions yet", show no score or
   arrow and do nothing when pressed.
4. Open an old result: every domain's subtopics add up to the domain's score. "Prescription intake and verification" may still
   show under Order Entry (its former name). In answer review, question 84 shows its own question and answer.
5. On a phone 320 pt wide (iPhone SE 1st gen, or Android display size largest) with the largest text: Practice
   setup, a domain's topic list (Federal Requirements > "Controlled substance prescriptions"), and
   the "Practice by Domain" / "Current accuracy" line: the two labels wrap and never overlap (PROMPT 026.1).
   Report anything cut off or overlapping.
6. VoiceOver or TalkBack on a "No questions yet" row: it reads the topic name, "No questions yet" and dimmed.
7. Every topic shows its short name (for example "Doses and dosage forms", "When to call the pharmacist") on
   Practice, Progress and the result's subtopic breakdown (PROMPT 026.1).
8. In a simulation, go to questions 9 and 10 (10 is unscored in PTCE-DEV-1): nothing on screen or in the
   review grid tells them apart (PROMPT 026.1).

## M6 phone check (PROMPTs 019 to 024)

One check closes M6. Each prompt of the milestone adds its steps here.

**M6 closed by the owner on 2026-12-28 (PROMPT 025).** Results beyond the ticked lines below:

- Seen in screenshots on 2026-12-28: the Report a problem form with the keyboard (PROMPT 024.2, step 2), no
  report link in a simulation (024.2, step 6), "Backup paused" (021, step 4), the sign-out warning (022, step
  11), the centred "Not enough data" (024.2, step 10), and Diagnostics > Download with 0 rows left out (022,
  step 10).
- Seen on 2026-12-27: "You were signed out" with the answers kept (023.1, step 3), and lowercase "delete"
  keeping the button off (023, step 3).
- Owner results, 2026-12-28, PROMPT 024.2: reports from practice, the Question of the Day, answer review and
  offline all reached the server (steps 1, 3, 4, 5, 6 and 7). The live check passed (all as expected).
- Moved to M11: "Sign in and replace" (023.4, step 5) and opening the app while offline (PROMPT 023.3; it needs
  an installed build).
- Moved to M10: VoiceOver or TalkBack (024.2, step 8), the largest text size (024.2, step 9), and the tab label
  cut to "Flashcar..." with larger text.
- No phone result is recorded for: the 12 and 24-hour switch (021, step 7), the guest with only an exam and a
  date (024.1, step 10), the link being absent before answering (024.2, steps 1 and 7; covered by tests), and the
  weekly query with a resolved report (024.2, step 11). The owner closed M6 without them.

- [x] PROMPT 020.1: "Open Diagnostics twice (every check passes both times), then answer a practice
      question, close and reopen the app, and confirm the answer was saved." PASSED (owner, 2026-12-21).
- [x] PROMPT 021, the upload check on the iPhone (steps 1 to 3 and 6 below): PASSED (owner, 2026-12-21), with
      `practice_answers`, `attempts` and `flashcard_reviews` rows uploaded, `profiles` at revision 3 with the
      new date, and the outbox at 20 sent, 0 waiting, 0 failed.
- [ ] PROMPT 021 and 021.1, what is left of this list: the airplane test (steps 4 and 5) and step 7. Restart
      Metro with `npx expo start --clear`.
  1. Answer 3 practice questions, rate 3 flashcards, submit a short simulation (answer a few questions
     and submit) and change the exam date in Settings.
  2. Wait 10 seconds. Settings > Account shows "Backed up just now".
  3. Supabase > Table Editor: the new rows are in `practice_answers`, `flashcard_reviews` and `attempts`
     (with `status`, `result` and `ended_at`); `profiles` has the new date and a higher `revision`.
  4. Turn on airplane mode and answer a question. Settings shows "1 change waiting to back up", and after
     about 5 seconds "Backup paused: no connection".
  5. Turn airplane mode off, leave the app and return to it. Settings shows "Backed up just now", and the
     answer is in `practice_answers` once.
  6. Diagnostics > Outbox: 0 waiting, 0 failed, and the time of the last send.
  7. Settings > Account shows the new guest text. After two minutes the line reads "Backed up today at"
     with the time as the phone writes it. Switch the phone between 12 and 24 hours, wait half a minute
     and look again.

- [x] PROMPT 022, the restore: PASSED (owner, PROMPT 023.3). Restoring practice answers is shown on a phone
      (1 simulation, 5 answers, 2026-12-27). Restoring flashcard reviews is not shown yet: check it when
      flashcard content exists (M7).
- [ ] PROMPT 022: sign out, and sign in again with the code. One phone is enough. First the server migration
      (DEPLOYMENT.md), then `npx expo start --clear`. The email must be the owner's own: the test sender
      reaches no other address.
  1. Answer 3 practice questions, rate 3 flashcards, add a card to My cards, submit a short simulation and set
     an exam date. Note the totals on Progress.
  2. Settings > Account > Save your progress with email. Enter the code. It shows "Signed in as".
  3. Wait for "Backed up just now". Tap Sign out: it says that your progress is backed up. Confirm.
  4. The app opens at the exam picker, as a new guest. Choose an exam: Progress is empty.
  5. Answer one practice question, so that this guest has progress.
  6. Settings > Account > Sign in to an existing account. Enter the same email. It says "If this email has
     an account, we've sent a code."
  7. Enter the code. Since PROMPT 024.1 (D81) the question "Add this phone's progress to your account?"
     shows, with "1 answer". Tap Don't add it.
  8. It ends with "Restored:" and the numbers of step 1. Tap Continue.
  9. Home shows the exam and its date. Progress, the finished simulation with its results, and My cards are as
     in step 1. The answer of step 5 is gone.
  10. Diagnostics > Download: a time for the last full download, and 0 rows left out in every table.
  11. In airplane mode, answer a question and tap Sign out. It says that 1 change has not been backed up. Tap
      Cancel, turn airplane mode off, tap Sign out again and then Back up now: the text changes to "backed
      up". Tap Cancel.

- [x] PROMPT 023: PASSED (owner, 2026-12-27): Delete account, also offline; no code for an email already in use
      (as the owner stated); Delete my data, with the server rows and the user gone. Verify JWT accepted a real
      sign-in, so it stays on.
- [ ] PROMPT 023: Save your progress, and Delete account. First the deploy of `delete-account` (DEPLOYMENT.md),
      then `npx expo start --clear`. Use the owner's own email.
  1. As a guest, Settings > Account > Save your progress with email, with the email that already has an account
     from PROMPT 022. It shows "If this email can be used, we've sent a code…" and the 60-second wait. No code
     comes.
  2. Sign in to that account (Sign in to an existing account) and let it restore.
  3. Settings > Account > Delete account. Read the screen: what is deleted, the subscription sentence. Type
     "delete": the button stays off. Type DELETE: it turns on.
  4. Turn on airplane mode and tap Delete account. It says that the account has not been deleted. Nothing on
     the phone changes.
  5. Turn airplane mode off and tap it again. It says "Your account is deleted". Tap Continue: the exam picker
     opens, as a new guest.
  6. Supabase > Authentication > Users: the account's user is gone. Table Editor: no row with its id in any
     table, `deletion_requests` included.
  7. Choose an exam, then Settings > Account > Delete my data, type DELETE and confirm. The new guest is gone from
     Authentication > Users too.

- [x] PROMPT 023.1: PASSED (owner, 2026-12-27). Step 1 was seen by the owner without a screenshot; step 2
      passed, with screenshots. Start fresh (step 4) passed.
- [ ] PROMPT 023.1 (D77): an account deleted somewhere else. One phone is enough: the dashboard deletes it.
      Steps 1 and 2 need an email account: a guest is never marked deleted (a lost guest gets a new guest, D73).
  1. Save your progress with email (or sign in), answer a question, and wait for "Backed up just now".
  2. Supabase > Authentication > Users: delete that user. Within the next hour, leave the app for a minute and
     return to it. The exam picker opens with "This account was deleted. Your progress has been removed from
     this phone." Tap OK: it does not come back. Progress is empty.
  3. Sign in again with an email account and answer a question. Close the app. In the dashboard, delete the
     user, then wait more than an hour before opening the app. Settings > Account says "You were signed out.
     Sign in to keep backing up your progress." Progress still shows the answers.
  4. Tap Start fresh as a guest, then Cancel: nothing changes. Tap it again and confirm: the exam picker opens
     as a new guest, with no notice. In the dashboard, no row of the new guest holds the old answers.

- [x] PROMPT 023.4 (D79), steps 1 to 4: PASSED (owner, 2026-12-27): the warning appeared and Cancel kept the
      progress. Step 5 ("Sign in and replace") was not tested on the phone.
- [ ] PROMPT 023.4 (D79): the same email, another account. One phone; examtwin-dev only.
  1. Save your progress with email, answer two questions, and wait for "Backed up just now". Turn on airplane
     mode and answer one more. Close the app.
  2. In the dashboard, delete that user, then wait more than an hour. Make a new user with the same email
     (Authentication > Users > Add user, or sign up with it on another phone).
  3. Turn airplane mode off and open the app. Settings > Account says "You were signed out." Progress still
     shows three answers.
  4. Tap Sign in, use the same email and enter the code. "This is a different account" shows, with the
     approved text. Tap Cancel: Settings still says signed out, Progress still shows three answers.
  5. Sign in again with a new code. At the warning, turn on airplane mode and tap Sign in and replace: it says
     there is no connection and the warning stays. Turn airplane mode off and tap it again: the restore runs and
     Progress shows the new account's progress (none). In the dashboard, the new user has no answer rows.

- [x] PROMPT 024.1 (D81): PASSED (owner, 2026-12-27). Seen in screenshots: the question, "Restored" 4 and
      "Added from this phone" 3, 7 rows under one user, the account's exam date, and the old guest deleted. As
      stated by the owner: Cancel, airplane mode, the simulation answers kept, "Don't add it", and the new
      phone.
- [ ] PROMPT 024.1 (D81): add a guest's progress to an account. One phone; examtwin-dev only; use the owner's
      own email (the test sender reaches no other address). No server change is needed: `delete-account` is
      already deployed. Start Metro with `npx expo start --clear` (the app gets migration 0012).
  1. Sign in to the email account from PROMPT 022 (or make one with Save your progress with email). Answer one
     practice question, add that question to My cards, and rate it once in My cards. Choose an exam date.
     Wait for "Backed up just now". Sign out: the app opens as a new guest.
  2. As the guest: choose another exam, answer two practice questions (one of them the same question as in
     step 1 if it comes up), add one of them to My cards and rate it. Start a simulation, answer one
     question and leave it running. Supabase > Authentication > Users: note the new anonymous user.
  3. Settings > Account > Sign in to an existing account, with the email of step 1. No warning shows before
     the code. Enter the code.
  4. "Add this phone's progress to your account?" shows the guest's counts (no zero counts), "Your simulation
     in progress will continue in your account." and "If you don't add it, this phone's guest progress will
     be deleted." Tap Cancel: Settings still shows the guest, and Progress is as in step 2.
  5. Sign in again with a new code. Turn on airplane mode and tap Add my progress: it says there is no
     connection and the question stays. Turn airplane mode off and tap Add my progress again.
  6. It ends with "Restored:" (the account's own) and "Added from this phone:" (the guest's). Tap Continue.
  7. Home shows the account's exam and date, not the guest's. The running simulation can be resumed and
     submitted. Progress counts both answers sets. My cards has one card per question.
  8. Wait for "Backed up just now". Supabase > Table Editor: the account's user has its own rows and the
     guest's, each once; Authentication > Users: the anonymous user of step 2 is gone.
  9. Repeat steps 1 to 3 with a new guest and tap Don't add it: Restored shows the account's progress only,
     the guest's answers are gone from the phone, and after a minute its anonymous user is gone too.
  10. (PROMPT 024.1.1) Sign out. As the new guest, choose an exam and a date only, then at once sign in to the
      account: no question and no "This is a different account". Home shows the account's exam and date. In
      Authentication > Users that anonymous user is gone after a minute.

- [ ] PROMPT 024.2 (D82): Report a problem. One phone; examtwin-dev only. First the server migration and the
      live check (DEPLOYMENT.md, "To apply: 20261228120000_question_reports.sql"), then `npx expo start --clear`.
  1. Practice: answer a question and tap Check answer. "⚑ Report a problem" shows under the explanation, centred.
     It does not show before Check answer.
  2. Tap it. The form shows the four reasons; Send report is off. Choose Typo: Send turns on. Type a comment of
     a few lines: the counter counts, the keyboard does not cover the field, and Send can be scrolled to. Tap
     outside the field: the keyboard closes.
  3. Tap Send report. Back on the question: "Issue flagged — thank you". Tap Next question: the next one has its
     own link.
  4. Supabase > Table Editor > `question_reports`: one row, with the question, `typo`, the comment, a
     `content_version`, your user id and the time. No option letter anywhere.
  5. Turn on airplane mode, report another question: the thank-you adds "It will be sent when you're back
     online." Settings shows a change waiting. Turn airplane mode off and return to the app: the row arrives
     once.
  6. Answer review of a finished simulation: the link is under the explanation of each question. During a
     simulation there is no link anywhere.
  7. Home: the Question of the Day shows the link only once it is answered.
  8. With VoiceOver (iPhone) or TalkBack (Android): the link reads "Report a problem" with its hint; the reasons
     read as radio buttons with their state; the comment field reads its label and "Up to 500 characters"; the
     counter is not read on every key; the thank-you is read once.
  9. Settings > Display & Brightness > Text Size (or Accessibility > Larger Text) at the largest size: the form
     scrolls, and no text is cut off.
  10. Progress before any simulation: "Not enough data" is centred above "Avg pace per question".
  11. In the SQL Editor, run the weekly query (DEPLOYMENT.md): the reports of steps 3 and 5 are listed. Resolve
      one with the update; run the query again: it is gone from the list.

## "A worker process has failed to exit gracefully" (PROMPT 020)

Some full runs end with this warning, with every test passing and exit code 0.

- **Not a leak, as far as could be measured.** A temporary probe looked at what was still open at the end
  of each of the 89 test files there were then: no timers, sockets or child processes beyond what
  every file has.
- **Most likely cause:** Jest gives a worker 500 ms to disappear after its last test, a limit that cannot be
  set. The workers finished their own work within 1 to 10 ms, but Windows then took 213 to 415 ms to
  remove each process, which holds about 0.8 to 1.2 GB. On a busy PC that can pass 500 ms.
- **Not proven:** the warning did not appear in any of the 5 runs that were timed, so it was not caught
  in the act.
- No code was changed and `forceExit` is not used: it would also hide a real leak. If the warning comes
  with a failed test or a memory error, treat it as a real problem.
