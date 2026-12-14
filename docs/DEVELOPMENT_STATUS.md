# Development status

- Current milestone: M0 Foundations
- Last prompt completed: PROMPT 003.2 (merge CI work and close M0 repository setup). The CI work
  from PROMPT 003 and 003.1 is merged to `main` (fast-forward).
- M0 repository setup: complete (Expo app skeleton, tooling, CI, secret scan, Dependabot, LF line
  endings, branch-per-prompt workflow).
- Open M0 item: owner phone test in Expo Go. Must pass before M3.
- Next prompt: PROMPT 004 (M1 Domain and exam engine)
- Last updated: 2026-12-14

## State

- Expo SDK 58 app with Expo Router (`src/app`), TypeScript strict plus `noUncheckedIndexedAccess`,
  `@/*` alias to `src/*`.
- One placeholder route showing "ExamTwin". No feature code, no engine, no database, no backend.
- Tooling in place: ESLint (Expo config), Prettier, Jest (`jest-expo`) and React Native Testing
  Library (installed, not yet used by a test). `npm run check` runs typecheck, lint, format check
  and tests.
- Documentation set complete (see docs/README.md).
- Private GitHub repository connected; `main` is pushed and tracks `origin/main`.
- GitHub Actions CI (`npm run check`, high/critical runtime audit) and a gitleaks secret scan run on
  every push and on pull requests to `main` (first run to be confirmed by the owner in the Actions
  tab). gitleaks scans the new commits on push and pull request runs, and the full history on the
  weekly (Mondays 04:00 UTC, from `main` only) and manual runs. Dependabot covers GitHub Actions
  only.
- Line endings are LF (`.gitattributes`). `tsconfig.json` is stable under Expo tooling (typed routes are off).
- Not set up yet: EAS, Supabase, RevenueCat, Sentry, PostHog, Zustand, Drizzle,
  zod, Maestro.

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
- `tsconfig.json` has `"types": ["jest"]` globally; scope it to tests in M1.
- `supabase/functions` must be excluded from `tsconfig.json` in M6.
- Placeholder icons and the unused `expo-status-bar` dependency are to be handled in M3.
- Typed routes (`experiments.typedRoutes` in `app.json`) are off. If they are turned on, `expo start`
  will add `.expo/types/**/*.ts` and `expo-env.d.ts` back to `tsconfig.json#include` and generate
  `expo-env.d.ts`. That change is expected and must be committed; `expo-env.d.ts` itself stays
  git-ignored, as Expo recommends. While typed routes are off, Expo removes those entries, which is
  why `tsconfig.json` does not list them.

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
