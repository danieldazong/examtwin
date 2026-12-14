# Development status

- Current milestone: M1 Domain and exam engine
- Last prompt completed: PROMPT 005 (exam engine). CI passed on the branch and on `main`; the owner
  approved it with conditions (see "Carried items from reviews"); merged to `main` by fast-forward.
- PROMPT 004 (config and question schemas) was approved with conditions (see "Carried items from
  reviews") and merged to `main`.
- M0 repository setup: complete (Expo app skeleton, tooling, CI, secret scan, Dependabot, LF line
  endings, branch-per-prompt workflow).
- Open M0 item: owner phone test in Expo Go. Must pass before M3.
- Next prompt: PROMPT 006
- Last updated: 2026-12-14

## State

- Expo SDK 58 app with Expo Router (`src/app`), TypeScript strict plus `noUncheckedIndexedAccess`,
  `@/*` alias to `src/*`.
- One placeholder route showing "ExamTwin". No database, no backend, no UI features.
- Exam engine (PROMPT 005, `src/engine`): exam form schema and validation, immutable exam session
  (answers, flags, submit, auto-submit at `endsAt`), timer helpers and scoring with readiness bands.
  Pure TypeScript; time is always passed in (D15); integer-maths percentages (D16). Not used by any
  screen yet.
- Config system (PROMPT 004): zod schemas for exam, field and question configs
  (`src/config/schemas`), the PTCE exam config, the Pharmacy field config, static registries and
  the `loadActiveField` loader (`EXPO_PUBLIC_FIELD_ID`, default `pharmacy`). Path aliases `@/*`,
  `@exams/*`, `@fields/*`. The app does not call the loader yet.
- Tooling in place: ESLint (Expo config), Prettier, Jest (`jest-expo`) and React Native Testing
  Library (installed, not yet used by a test). Tests import Jest functions from `@jest/globals`;
  app code cannot see Jest globals. `npm run check` runs typecheck, lint, format check and tests.
- Documentation set complete (see docs/README.md).
- Private GitHub repository connected; `main` is pushed and tracks `origin/main`.
- GitHub Actions CI (`npm run check`, high/critical runtime audit) and a gitleaks secret scan run on
  every push and on pull requests to `main`. gitleaks scans the new commits on push and pull request runs, and the full history on the
  weekly (Mondays 04:00 UTC, from `main` only) and manual runs. Dependabot covers GitHub Actions
  only.
- Line endings are LF (`.gitattributes`). `tsconfig.json` is stable under Expo tooling (typed routes are off).
- Not set up yet: EAS, Supabase, RevenueCat, Sentry, PostHog, Zustand, Drizzle, Maestro.

## Known issues

- `npm audit` (2026-12-14): 22 moderate in total, 20 in runtime dependencies; none high or
  critical (minimatch/glob in Jest and Expo build tools). Accepted. CI fails only on high or
  critical findings in runtime dependencies. Recheck at each milestone and never use
  `npm audit fix --force`.
- The app icon and splash image are Expo template placeholders and must be replaced with ExamTwin
  artwork before any store build.
- `react-dom` is installed because Expo Router lists it as an optional peer; the web version is
  deferred (13.1) and not used.
- `react` and `react-dom` and `react-test-renderer` are pinned to 19.3.0 to match the SDK; newer
  patch releases need a matching SDK.
- Not yet run on a real phone by the agent; the owner verifies in Expo Go.
- CI and EAS must use Node 26 (see `.nvmrc`). CI already does.
- `supabase/functions` must be excluded from `tsconfig.json` in M6.
- Placeholder icons and the unused `expo-status-bar` dependency are to be handled in M3.
- PTCE subtopics are provisional (taken from the designs) and the domain scored counts are
  unconfirmed; `blueprintVerified` is `false` (D14). Check both against PTCB's official 2026 PTCE
  Content Outline before any content goes live.
- `supportEmail` in the Pharmacy field config (`support@examtwin.com`) is a placeholder until the
  domain is confirmed.
- The engine has no "abandoned" attempt status (PRD F1, quitting a simulation). Add it with the data
  layer or the exam screens.
- Typed routes (`experiments.typedRoutes` in `app.json`) are off. If they are turned on, `expo start`
  will add `.expo/types/**/*.ts` and `expo-env.d.ts` back to `tsconfig.json#include` and generate
  `expo-env.d.ts`. That change is expected and must be committed; `expo-env.d.ts` itself stays
  git-ignored, as Expo recommends. While typed routes are off, Expo removes those entries, which is
  why `tsconfig.json` does not list them.

## Carried items from reviews

From the PROMPT 004 review (approved with conditions):

- Question id pattern and text length limits in the question schema: PROMPT 006.

From the PROMPT 005 review (approved with conditions), carried into PROMPT 006:

- An "abandoned" session status (PRD F1).
- JSON-safe sessions with a strict restore schema.
- Question id pattern and text length limits (also carried from PROMPT 004).
- Production builds must fail if `EXPO_PUBLIC_FIELD_ID` is unset: M11 release checklist.
- Call the config loader at app startup: M3.

## Open risks

- Node 26 is new; some native or Expo tooling may lag. `.nvmrc` pins 26 and `engines` requires >=26.
- PRD open questions still unresolved: PTCE domain counts vs. the official PTCB outline, store
  prices, and whether the app name may include "PTCB" (trademark advice needed before launch).
- The `ExamTwin` brand and `com.examtwin.pharmacy` identifiers must be available in both stores.
- Branch protection on `main` is not enabled (decision A10: no paid GitHub plan for now). The
  branch-per-prompt rule and CI are the safeguard; revisit when a second developer joins.

## Pending owner decisions

- A9: light mode only for v1. Not yet recorded in docs/DECISIONS.md. It conflicts with the PRD,
  which lists dark mode in screen S14 and in the accessibility requirements; the PRD must be updated
  if A9 is approved. Must be decided before M3.
