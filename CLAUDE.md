# CLAUDE.md — Rules for working on ExamTwin

## Source of truth
- docs/PRD.md is the product spec. Section 13 (Engineering decisions) overrides earlier sections where they conflict.
- docs/DECISIONS.md records approved decisions. Do not contradict them. If you think one is wrong, say so and ask.
- docs/DEVELOPMENT_STATUS.md says where the project is. Read it at the start of every session.
- The approved UI is in /design. Match its layout, colours, typography, spacing and copy. Never make visual or navigation changes that are not in /design without approval.

## Session start (every new session)
1. Run git fetch --all.
2. List branches with git branch -a and check for unmerged prompt-* branches on the remote.
3. Read docs/DEVELOPMENT_STATUS.md.
4. Report the current branch, any unmerged prompt branches, Node version and the last prompt before doing any work. If remote work exists that is not in your local branch, stop and ask.

## How we work
- Work only on the current numbered prompt (PROMPT 001, 002, ...). Never expand scope or start the next milestone.
- Plan before large changes. If a requirement is unclear or conflicts with the PRD or designs, stop and ask.
- After each prompt, return the structured implementation report the prompt asks for.
- Never fabricate test results, command output or completed work. Say clearly what was not verified.
- Explain changes in plain language and how the owner can test them on a phone.
- If the permission check blocks a command, stop: show the owner the command and the reason it gave, and wait. Never simply run it again (owner decision, 2026-12-28, from PROMPT 024.2).

## Tech stack (approved; do not change without approval)
Expo (latest stable SDK), React Native, TypeScript strict, Expo Router (src/app), Zustand (UI/session state only), expo-sqlite + Drizzle ORM, zod, Supabase (Postgres, Auth, Storage, Edge Functions), RevenueCat, Sentry, PostHog, Jest + React Native Testing Library, Maestro, EAS Build/Submit/Update, GitHub Actions. Website: Astro on Cloudflare Pages. Package manager: npm.

## Code rules
- No exam- or field-specific values (90, 110, PTCE, domain names, prices) in /src. They come from /exams and /fields configs, validated with zod.
- Saved data goes through repositories in src/data. Components never query SQLite or Supabase directly.
- All user-facing text lives in src/strings.
- Add packages with "npx expo install" (Expo/React Native) and state the reason for every new dependency.
- Keep functions small and typed. No "any" without a comment explaining why.

## Security rules
- Never put secrets in code, commits, logs or chat. Only EXPO_PUBLIC_ public keys may reach the app.
- The Supabase service role key exists only in edge function secrets.
- Every table has Row Level Security, denying by default. The app never writes to entitlements.
- Premium content is only delivered after a server-side access check (decision D1).
- Validate all external input with zod. Webhooks must verify their secret.
- No personal data or question text in analytics or crash reports.

## Testing rules
- Write tests with every change. Run "npm run check" before reporting a task as done.
- Never delete, skip or weaken an existing test to make new code pass.
- Every commit must pass npm run check on its own, so any commit can be checked out and rolled back to safely.
- Test unhappy paths: invalid input, unauthorized access, offline, duplicate requests, time running out.
- Never delete or overwrite a check's output before reading it. When a check fails, keep the log in .logs/ and report the failing test names and errors.

## Git rules
- Small, focused commits with conventional messages (feat:, fix:, chore:, docs:, test:, ci:).
- Commit only after you have seen npm run check finish with exit code 0 in this session for exactly the changes being committed. Never commit while a check is running, after a failed check, or without reading its result.
- Never commit .env files, keys or certificates. Check "git status" before every commit.
- Never force-push, rewrite history or touch production without the owner's explicit approval.
- Each prompt is done on its own branch named prompt-XXX-short-title, created from an up-to-date main.
- git push uses the Git credential helper already on this PC. Claude may push branches that way. Never read, print, copy or reuse those credentials for anything else (no API calls, no gh auth, no tokens). The repository is private: the owner confirms CI from the Actions tab; do not read or poll CI through GitHub's API.
- Never commit directly to main. Merge to main only after CI passes on the branch and the owner approves the report.
- Merge process (owner decision, 2026-12-18, from PROMPT 016): a prompt branch merges when the reviewer has approved the report and the owner confirms green CI on the branch head. There is no per-prompt phone check: one thorough owner phone check happens at the end of each milestone (M5: PROMPT 018). Every report still includes phone-check steps, for the milestone check.
- Merge with a fast-forward or a merge commit; never rebase or rewrite pushed history.
- Merge a prompt branch into main only when the owner confirms both that the reviewer approved the implementation report and that CI is green on the branch head. Use git merge --ff-only, run npm run check on main before pushing, then delete the branch locally and on origin. Record the review in docs/DEVELOPMENT_STATUS.md before or as part of the next prompt.
- Merge safeguard: if a merge instruction's owner confirmation is missing the CI result, or has a blank, stop and ask instead of merging. (Until PROMPT 015 it also required the phone-check result; the milestone phone check replaces that.)
- Approval to merge (owner decision, 2026-12-23, from PROMPT 023.3): merge only when the owner pastes the reviewer's line "APPROVED TO MERGE" naming the exact commit, and confirms green CI on that commit. "APPROVED WITH CONDITIONS" is not approval to merge.
- Green CI (owner decision, 2026-12-24, from PROMPT 023.5): all five jobs green on that exact commit (Typecheck, lint, format, test; Secret scan (gitleaks); Database (migrations, RLS tests); Edge Functions (Deno tests); Dependency audit). Every job is required for a merge. Green CI counts only when the reviewer has seen a screenshot of the run for that exact commit.
