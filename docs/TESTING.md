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

## Current status

M0: one trivial test (`src/lib/__tests__/setup.test.ts`) proves Jest and TypeScript work. Maestro and
SQL tests are not set up yet.
