# Development status

- Current milestone: M0 Foundations
- Last prompt completed: PROMPT 001 (project initialization)
- Next prompt: PROMPT 002 (not started; scope to be given by the owner)
- Last updated: 2026-12-11

## State

- Expo SDK 58 app with Expo Router (`src/app`), TypeScript strict plus `noUncheckedIndexedAccess`,
  `@/*` alias to `src/*`.
- One placeholder route showing "ExamTwin". No feature code, no engine, no database, no backend.
- Tooling in place: ESLint (Expo config), Prettier, Jest (`jest-expo`) and React Native Testing
  Library (installed, not yet used by a test). `npm run check` runs typecheck, lint, format check
  and tests.
- Documentation set complete (see docs/README.md).
- Not set up yet: CI (GitHub Actions), EAS, Supabase, RevenueCat, Sentry, PostHog, Zustand, Drizzle,
  zod, Maestro.

## Known issues

- `npm audit` reports moderate vulnerabilities in the dependency tree (see the PROMPT 001 report for
  the exact output). No forced fixes were applied.
- The app icon and splash image are Expo template placeholders and must be replaced with ExamTwin
  artwork before any store build.
- `react-dom` is installed because Expo Router lists it as an optional peer; the web version is
  deferred (13.1) and not used.
- `react` and `react-dom` and `react-test-renderer` are pinned to 19.3.0 to match the SDK; newer
  patch releases need a matching SDK.
- Not yet run on a real phone by the agent; the owner verifies in Expo Go.

## Open risks

- Node 26 is new; some native or Expo tooling may lag. `.nvmrc` pins 26 and `engines` requires >=26.
- PRD open questions still unresolved: PTCE domain counts vs. the official PTCB outline, store
  prices, and whether the app name may include "PTCB" (trademark advice needed before launch).
- The `ExamTwin` brand and `com.examtwin.pharmacy` identifiers must be available in both stores.
- CI is listed in milestone M0 but not yet created.
