# Changelog

All notable changes to this project are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/), and versions follow semver.

## [Unreleased]

### Added

- GitHub Actions CI (`npm run check`, high/critical dependency audit) and a gitleaks secret scan of
  the full history; Dependabot for GitHub Actions only (PROMPT 003).
- `.gitattributes` enforcing LF line endings; Prettier `endOfLine: lf`.
- Branch-per-prompt workflow documented in CLAUDE.md and README.md.
- Project initialization (PROMPT 001, milestone M0): Expo SDK 58 app with TypeScript (strict,
  `noUncheckedIndexedAccess`), Expo Router in `src/app`, and a placeholder "ExamTwin" screen.
- App config for ExamTwin Pharmacy (`com.examtwin.pharmacy`, portrait only, phone only).
- Tooling: ESLint (Expo config), Prettier, Jest with `jest-expo` and React Native Testing Library,
  and the `npm run check` script.
- Documentation set: README, CLAUDE.md, `.env.example` and the files in `docs/`.
- `.gitignore` covering env files, signing keys and certificates.

### Fixed

- `tsconfig.json` is now stored in the form Expo expects when typed routes are off, so `expo lint`
  and `expo start` no longer rewrite it (PROMPT 003).
