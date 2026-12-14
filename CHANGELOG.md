# Changelog

All notable changes to this project are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/), and versions follow semver.

## [Unreleased]

### Added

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

- Removed global Jest types from `tsconfig.json`; tests import from `@jest/globals` (PROMPT 004).
- Prettier `endOfLine` set to `lf` (PROMPT 003).
- `ci:` added to the allowed commit prefixes in CLAUDE.md (PROMPT 003).

### Fixed

- `npm run check` failed on Windows checkouts (`core.autocrlf=true`) because files had CRLF line
  endings; `.gitattributes` now forces LF (PROMPT 003).
- `tsconfig.json` is now stored in the form Expo expects when typed routes are off, so `expo lint`
  and `expo start` no longer rewrite it (PROMPT 003).
