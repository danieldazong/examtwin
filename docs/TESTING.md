# Testing

Strategy from decision D9.

## Layers

| Layer      | Tool                         | Covers                                                     |
| ---------- | ---------------------------- | ---------------------------------------------------------- |
| Unit       | Jest (`jest-expo` preset)    | Exam engine (PRD 6.5 cases), data layer, config validation |
| Component  | React Native Testing Library | Key screens and states (loading, empty, error, offline)    |
| End to end | Maestro                      | Take an exam, resume after closing, review answers         |
| Security   | SQL tests in `supabase/`     | RLS policies, entitlements are not writable by the app     |
| CI         | GitHub Actions (later in M0) | Type check, lint and tests on every push                   |

## Rules

- Write tests with every change. Never delete, skip or weaken a test to make new code pass.
- Test unhappy paths: invalid input, unauthorized access, offline, duplicate requests, time
  running out.
- Test files live next to the code in `__tests__` folders (for example `src/lib/__tests__`).

## Running

```bash
npm run check      # typecheck, lint, format:check and test, in sequence
npm run typecheck  # tsc --noEmit
npm run lint       # expo lint (ESLint, Expo config, Prettier rules)
npm run format     # prettier --write .
npm run format:check
npm test           # Jest
```

Run `npm run check` before reporting any task as done. The `design/` and `website/` folders are
excluded from ESLint and Prettier (and `website/` from the app's TypeScript project).

## Continuous integration (GitHub Actions)

`.github/workflows/ci.yml` runs on every push and on pull requests to `main`. Older runs on the same
branch are cancelled. It uses Node from `.nvmrc` (26) and read-only permissions.

| Job                           | What it runs                                                         | Fails when                                                                                                                             |
| ----------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Typecheck, lint, format, test | `npm ci`, `npm run check`, `npm audit --omit=dev --audit-level=high` | A type, lint, format or test error, or a high/critical audit finding. The 20 moderate tooling findings are accepted and do not fail CI |
| Secret scan (gitleaks)        | gitleaks over the full git history                                   | A secret-like string is found anywhere in history                                                                                      |

### Reading a failure

1. Open the repository's **Actions** tab and click the failed run, then the red job.
2. Expand the red step. The step name tells you the check: `npm run check` (shows which of
   typecheck, lint, format or test failed), `npm audit`, or the gitleaks step.
3. Reproduce locally with `npm run check`. For a format failure run `npm run format`.
4. For a gitleaks failure, the log lists the rule and file. Treat it as a real leak: rotate the
   secret first, then ask the owner before changing any history. Add a `.gitleaks.toml` allowlist
   entry only for a proven false positive, with a comment explaining it.

### Dependency updates

Dependabot is enabled for GitHub Actions only (weekly). npm updates are deliberately not automated:
Expo SDK packages must be upgraded together with `npx expo install --fix`, never one by one.

## Current status

M0: CI is configured. One trivial test (`src/lib/__tests__/setup.test.ts`) proves Jest and TypeScript work. Maestro and
SQL tests are not set up yet.
