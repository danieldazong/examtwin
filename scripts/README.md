# scripts

Content tooling: import, validate and export the question bank.

## repeat-tests.mjs

Runs the whole Jest suite many times to find flaky tests (PROMPT 009.1). No dependencies.

```
node scripts/repeat-tests.mjs --runs 20
node scripts/repeat-tests.mjs --runs 10 --in-band
node scripts/repeat-tests.mjs --runs 30 --out ./test-runs
```

Each run's `--json` result is saved (by default in a folder in the system temp directory). Every
failing test is printed with its file, name and message, then a summary. Exit code 1 if any run
failed.

## audit-check.cjs

CI's dependency audit (PROMPT 023.5, D80). Runs `npm audit --omit=dev --json` and fails on any high or
critical finding except GHSA-42h4-gpjh-8xhf and GHSA-67qx-9g9r-35qr in domutils, accepted until
2027-03-31. It also fails after that date and when the audit errors or cannot be read, and prints the
reason and the expiry every run.

```
node scripts/audit-check.cjs
```

## live-report-check.cjs

Development only (PROMPT 024.2, D82). Checks the real `question_reports` table of examtwin-dev once its
migration is applied. The owner runs it from the ExamTwin folder; nothing else runs it.

```
node scripts/live-report-check.cjs
```

It reads only the two `EXPO_PUBLIC_` settings from `.env` and refuses to go on unless the key is a
publishable key and the URL's project ref is the one typed in. With one throwaway anonymous user it sends a
report, sends it again, tries to read reports, tries to send one with another `user_id`, and passes the limit.
Then it deletes that user through `delete-account`, which deletes its reports too. It prints only HTTP
statuses, error codes and whether the limit's own message came back. The reports name a made-up exam,
`live-check`.

## live-deletion-check.cjs

Development only (PROMPT 023.2). Asks the real sign-in server of examtwin-dev what it says about a
deleted user. The owner runs it from the ExamTwin folder; nothing else runs it.

```
node scripts/live-deletion-check.cjs
```

It reads only `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from `.env`, and
refuses to go on if the key is not a publishable key or if the URL's project ref is not the one typed
in. It makes one anonymous user, prints its ID and waits while that user is deleted in the dashboard.
Then it prints the HTTP status and error code of `GET /auth/v1/user` and of a token refresh. Tokens
and keys are never printed or saved.
