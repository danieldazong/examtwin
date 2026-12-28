# Security

Baseline from decision D7 plus the added requirements in 13.1. See also CLAUDE.md (security rules).

## Secrets

- Only public keys reach the app, as `EXPO_PUBLIC_` variables: Supabase publishable key, RevenueCat public
  SDK keys, PostHog key, Sentry DSN. Treat everything in the app bundle as public.
- The Supabase secret (service role) key lives only in edge function secrets. Webhook secrets and
  RevenueCat secret keys are server-side only.
- `.env` files, keys and certificates are git-ignored (`.env`, `.env.*` except `.env.example`,
  `*.keystore`, `*.jks`, `*.p8`, `*.p12`, `*.mobileprovision`, `google-services*.json`,
  `GoogleService-Info.plist`). Check `git status` before every commit.
- No secrets in code, commits, logs or chat.

### Supabase keys

| Key         | Looks like                 | Older name       | Where it may be                                                  |
| ----------- | -------------------------- | ---------------- | ---------------------------------------------------------------- |
| Publishable | `sb_publishable_` and more | anon key         | In the app. It is public: RLS decides what a request may do      |
| Secret      | `sb_secret_` and more      | service role key | Edge function secrets only. Never in the app, the repo, CI, chat |

The secret key skips Row Level Security completely: whoever holds it can read and change every
user's data. If it ever leaks, replace it in the Supabase dashboard first and investigate second.
The older names are long tokens starting with `eyJ`; Supabase has announced that they will be
retired in early 2027, so new projects use the publishable and secret keys. The database password
and the Supabase access token are secrets too.

The app reads `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from `.env`, which is
not in the repository. The repository holds no key of either kind. If the key is a server key, the app
does not connect (D65). That is a safety net: the key is then already in the bundle and must be
replaced.

The database job in CI makes its own throwaway local keys for each run and prints them in its log; they
open nothing else.

## The session on the phone (PROMPT 020, D64)

- The session is stored encrypted (AES-256). The key is in the phone's secure storage, on that phone
  only; the encrypted data is in AsyncStorage. Neither is ever stored or logged in plain text.
- Only `src/data/backend` may import Supabase, SecureStore, AsyncStorage or aes-js (ESLint, tested).
- The app's network calls go only to the configured Supabase address.
- Sign-in uses 6-digit codes. There are no links, and the app never reads a session from a URL.

## What the sync may send (PROMPT 021)

- Ids, option letters and indexes, ratings, flags, results, dates and times only. Never a question, an
  option, an explanation, card text or an email address.
- Every row passes a strict zod schema just before it is sent: an unknown field refuses the row, and
  every text field has a fixed form (a UUID, a content id, a date), so free text cannot get through.
- Everything read back from the server is checked by a schema too before it reaches the database.
- A server error becomes a short code (`code_23514`, `http_403`). Its text is dropped, because it can
  quote the row.
- Requests go through the signed-in user's session and the publishable key, so Row Level Security applies.
- Settings and Diagnostics show counts, times, rounds, event types and codes, never a payload.
- The one exception to "no free text" (PROMPT 024.2, D82): the comment of a question report, up to 500
  characters, which the user writes and is asked not to fill with personal information. It is sent only to
  `question_reports`, which no user can read, and never shown in Diagnostics, logs or crash reports. A report
  never holds the option the user chose.

## Signing in, signing out and what is downloaded (PROMPT 022, D72, D73)

- "Sign in to an existing account" never tells whether an email has an account. After the email step the
  text, the 60 seconds and the answer to a wrong code are the same. The request never makes an account
  (`shouldCreateUser: false`).
- Shown errors: a wrongly written address, no connection, too many requests. The server decides these
  before it looks for the account. All others are treated as "sent".
- "Save your progress with email" does not tell either (D75, PROMPT 023): every address gets the same text
  and the same 60 seconds, apart from the three errors above.
- Not covered: how long the server takes to answer.
- Signing out, and signing in to another account, delete from the phone: simulations with their results,
  practice answers, flashcard reviews, My cards, the exam choice and date, the outbox, and the sync's own
  notes (whose data it is, cursors, profile revision). The encrypted session is replaced or removed.
- They keep: questions, forms, flashcards, content versions and app settings. None of these is personal.
- The sync is stopped first, and the phone stores whose data it holds, so one account's progress is never
  sent to another account.
- Downloaded rows are checked by zod before they are saved. The app asks for the user's own rows, and Row
  Level Security returns no others.
- Diagnostics shows download times, counts per table and the cursor time, never a row.

## Logging

- The app logs only through `src/lib/log.ts`; ESLint forbids `console` in the rest of `src`.
- The logger replaces email addresses, tokens, Supabase keys, long hex keys and 6-digit codes with
  "[hidden]". Even so, never pass it personal data on purpose.
- Errors from Supabase are reduced to a short code before anything else sees them. Their text is not
  shown or logged by the app. The Supabase library can write its own warnings to the development console.
- Diagnostics shows and logs a database error's own text in development builds only: masked, at most 200
  characters, and never Drizzle's message, which can hold the query's values.
- Screens and Diagnostics show a masked address (`d***@gmail.com`) and the first 8 characters of the user
  id.

## Database and access

- Row Level Security on every table, denying by default.
- Two locks on every table (PROMPT 019): a grant says which actions a role may do at all, and a
  policy says on which rows. Supabase's automatic rights for new tables are taken away, so a new
  table is closed until a migration opens it.
- Anonymous accounts are signed-in users to the database (role `authenticated`), with the same
  rules. A request with no account (role `anon`) can do nothing.
- Logs (`practice_answers`, `flashcard_reviews`) can be added and read, never changed.
- No user can delete rows. Deleting an account goes through `deletion_requests` and the Edge Function
  `delete-account` (PROMPT 023, D74). A user can only add their own user id there; the server fills in the
  rest.
- A row's `user_id` can never be changed, not even by the server key (a trigger refuses it).
- `question_reports` (PROMPT 024.2, D82): a user may only add a report, through a column grant that leaves out
  `user_id`, `created_at` and `resolved_at`. No read, change or delete. The server sets the owner from the
  token and the time itself, and refuses more than 20 reports in 24 hours per user (`PT400`), under a per-user
  lock. Only `resolved_at` can change, for the owner. A duplicate id is refused with `23505` whoever sent the
  first one, which says only that the id exists, and only to someone who already has that random id.
- Users read and write only their own rows. The app can read `entitlements` but never write it (D2).
- Book challenge answers never leave the server; checking happens in an edge function with rate
  limits (5 wrong answers per hour per account, one redemption per account).
- Premium content is delivered only after a server-side access check, by short-lived signed URL
  from a private bucket, and deleted from the phone when access ends (D1).
- Database tests verify these rules in CI (see TESTING.md).

## The server key and Edge Functions (PROMPT 023)

- The server key (`service_role`) exists only inside Edge Functions, at run time, where Supabase puts it.
  It is not in the repository, `config.toml`, the tests, CI or a log. The app uses only the publishable key.
- A function takes the user id only from the checked token, never from the body, the address or a header
  of its own. `delete-account` does not read the body at all (tested in Deno and checked by Jest).
- Answers and logs hold fixed codes only: never an email, a token, a key or a user id (tested).
- An unknown or expired token gets 401. A sign-in server that does not answer gets 503: nothing is deleted.
- Supabase plans to retire the `service_role` key in early 2027 for new secret keys. The function then
  needs `SUPABASE_SECRET_KEYS`; open item for M10.

## Account deletion (PROMPT 023, D74)

- Deletes the sign-in user; every user table is linked to it with ON DELETE CASCADE (pgTAP checks every
  table, so a new table without the link fails in CI).
- Only the signed-in user can delete their own account, from their phone. Typing DELETE is the confirmation;
  no email code is asked, because the session already proves who it is.
- A request that the function could not finish stays in `deletion_requests`. The owner finishes it within
  30 days (weekly check, DEPLOYMENT.md).
- Not deleted: a subscription with Apple or Google. The screen says so.

## A deleted or refused account (PROMPT 023.1, D77)

- An email account's data is never sent to another account without the user's choice: not to a new guest,
  and not after a deletion. Only a lost guest's data is sent again (D73).
- A deletion counts only when the server says `user_not_found`, asked with the session's own token.
- The signed-out mark holds the account's id and email, encrypted like the session, and goes when the user
  signs in or starts fresh. No token is kept in it.
- A deletion clears the phone only for data of the configured project (D78). The project is the host of the
  configured URL; no key is stored with it.
- Signing in never replaces this phone's progress for another user ID without the user agreeing (D79). The
  code is checked with a temporary client that saves nothing; the new session is held only in memory while
  the warning is open, never logged, and ended (local sign-out) on Cancel or when the screen goes away.
- Adding a guest's progress to an account (D81): the rows go to the account as new rows sent by the account
  itself, with its own session; no server code moves rows between users. The guest's access token is kept in
  memory only, never stored or logged, and used once, for `delete-account`. Before that call the app checks
  that the token names the recorded guest and not the account nor the signed-in user; otherwise nothing is
  sent. The call goes straight through `fetch` with that token alone, never through the app's client, and
  never clears the phone or ends the session. The server still decides whose account it deletes, from the
  token (D74).
- `scripts/live-deletion-check.cjs` (development only, the owner runs it) reads only the URL and the
  publishable key from `.env`, refuses any other key and any project but the one typed in, and never prints
  or saves a token or a key.

## Input and webhooks

- Edge functions validate all input with zod. Configs and question files are zod-validated (D6).
- Webhooks verify a shared secret before acting.

## Privacy

- No personal data or question text in analytics or crash reports. Sentry scrubs emails.
- Collect only email, name and study data. No ads, no selling of data, no cross-app tracking.
- Resolved error reports are kept 12 months. Analytics contain no personal data.
- Account deletion: one server function deletes all user rows and the auth user, completed within 30 days
  of the request. From the app since PROMPT 023; the website follows.
- Sent outbox events, which hold copies of study data, are deleted from the phone after 30 days (D76).
- Question reports are deleted with the account. Resolved ones are kept 12 months, then deleted (an M10 job).
  `scripts/live-report-check.cjs` (development only, the owner runs it) works like the deletion check: the
  publishable key only, one throwaway anonymous user that it deletes again, and only statuses and codes
  printed.

## Development content (D18, D33)

- The AI-drafted development questions must never reach a release build. Two locks:
  - Bundle time: they are bundled only when `EXPO_PUBLIC_DEV_CONTENT=1` is set when Metro bundles
    (alias `@dev-content`; otherwise a stub that exports `null`). `.env.example` keeps the line
    commented out with a warning. Never set it in EAS build profiles or CI.
  - Run time: loading refuses unless the build is a development build (`__DEV__`) and the bundle
    holds the content; the service does not exist outside development builds.
- Only `src/data/devContent.ts` may import `@dev-content` (ESLint, tested).
- The bundle proof (docs/TESTING.md) shows the content is absent without the variable.
- Still to come in M11 (release hardening): make a release build fail if any `EXPO_PUBLIC_` value looks
  like a server key (D65); run the bundle proof against the real EAS production
  build artifact, check the EAS profiles and CI environment never set `EXPO_PUBLIC_DEV_CONTENT`,
  and confirm Settings > Developer is absent in the release build on a device.
- Access: the Exams list, the Intro and the paywall placeholder only ask the access policy
  (`canAccessSimulation`, `canStartForm`); the app writes no entitlements and the default policy
  denies everything but the config's free simulations (D25, D34). The paywall placeholder holds no
  purchase code.

## Subscription lifecycle

Grace periods, refunds and revocations arrive through the RevenueCat webhook. When access ends,
premium content is removed from the phone.

## Dependencies

- Add packages with `npx expo install`, with a stated reason (D12).
- Run `npm audit --omit=dev` regularly. Never use `npm audit fix --force` without owner approval.
- CI's "Dependency audit" job fails on any high or critical runtime finding, except two domutils advisories
  in code ExamTwin never loads, accepted until 2027-03-31 (D80, `scripts/audit-check.cjs`).

## Status

PROMPT 023: accounts can be deleted from the app, through the Edge Function `delete-account`, once the owner
has deployed it. The server key is used there and nowhere else.

PROMPT 022: development builds connect to `examtwin-dev` as guests, or with an email, and upload and
download study progress there, including progress on development content. Removing the development content from the
phone does not delete rows already uploaded. No server key is used anywhere. Threat modelling is
scheduled for M10.
