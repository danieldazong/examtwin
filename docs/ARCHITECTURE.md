# Architecture

Source: PRD sections 6, 7 and 13. Section 13 overrides earlier sections. Nothing below is built
yet (milestone M0); this describes the target design.

## Principles

- One engine, many exams. Exam and field values live in `/exams` and `/fields` configs, validated
  with zod (D6). No exam values in `/src`.
- Offline-first (D4). The phone's SQLite database is the working copy; Supabase is the source of
  truth for accounts, access and premium content.
- The server decides access (D1, D2). The app never writes `entitlements`.
- Layers are strict: screens -> stores/engine -> repositories -> storage.

## Components

| Component              | Location         | Responsibility                                                                                                                   |
| ---------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Screens and navigation | `src/app`        | Expo Router routes only, no business logic                                                                                       |
| Exam engine            | `src/engine`     | Pure TypeScript: build exams, timer (`ends_at - now`), scoring. No UI, no database. Handler per `question_type` and per `format` |
| Data layer             | `src/data`       | Repositories over expo-sqlite (Drizzle) and Supabase, plus the sync outbox. The only layer that touches storage                  |
| State                  | `src/store`      | Zustand: screen and session state only (D11)                                                                                     |
| UI components          | `src/components` | Reusable components that follow `design/`                                                                                        |
| Config loader          | `src/config`     | Loads and zod-validates the active field and exam configs                                                                        |
| Shared utilities       | `src/lib`        | Dates, IDs, logging, errors                                                                                                      |
| Strings                | `src/strings`    | All user-facing text                                                                                                             |
| Exam content           | `exams/<exam>`   | `exam.config.ts` and the free starter bank                                                                                       |
| Field apps             | `fields/<field>` | Branding, store product IDs, list of exams                                                                                       |
| Backend                | `supabase`       | Migrations, RLS policies, edge functions, SQL tests                                                                              |
| Website                | `website`        | Astro on Cloudflare Pages: home, legal, support, delete account, book redemption                                                 |
| Content tooling        | `scripts`        | Import, validate and export the question bank                                                                                    |

External services: Supabase (Postgres, Auth, Storage, Edge Functions), RevenueCat, Sentry, PostHog,
Resend (auth emails via Supabase SMTP), EAS (build, submit, update), GitHub Actions (CI).

## Data flows

### Free content

1. The free bank (free simulations, practice and flashcards) ships inside the app bundle, so the
   app works on first open with no internet.
2. On launch the app loads it into SQLite through the data layer.
3. The app can check for a newer free-bank version and download it from Supabase Storage.

### Premium content (D1)

1. The user taps locked content; the app calls a server function with the user's session.
2. The server checks `entitlements` for the exam or its field, where `expires_at` is empty or in
   the future.
3. If allowed, the server returns a short-lived signed URL to the premium bank in a private
   Storage bucket. If not, the app shows the paywall.
4. The app downloads the file into its private storage and loads it into SQLite.
5. When access ends (expiry, refund, revocation), the premium bank is deleted from the phone.

### Answer sync (D4)

1. Every answer or flag tap is written to local SQLite at once (target: under 100 ms).
2. The same write adds a row to the local outbox with a client-generated UUID.
3. A background worker sends outbox rows every 15 seconds and on submit, using idempotent upserts.
   Offline, rows wait in the queue and are sent when the connection returns.
4. Answers are append-only. Settings use last-write-wins on `updated_at`.
5. After submit the attempt is locked. Any in-progress attempt past `ends_at` is auto-submitted on
   next open.

### Purchases and access (D2)

1. The paywall shows plans from RevenueCat; the store handles the purchase.
2. RevenueCat calls a Supabase webhook. The function verifies the shared secret, validates the
   payload with zod, and writes `entitlements` (with `expires_at`) using the service role key,
   which exists only in edge function secrets.
3. Renewals, cancellations, grace periods, refunds and revocations arrive through the same webhook.
4. Book access is written only by the redemption edge function after the book challenge is checked
   (website only, never in the app).
5. The app reads `entitlements` (read-only) and gates screens with one function, `hasFullAccess`.

### Identity (D3)

Every user gets a Supabase anonymous account on first launch. Signing in later (email one-time
code, Apple, Google) links to the same account, so guest results are kept.

## Time

All stored timestamps are UTC. Day boundaries (daily question, streaks, free daily limit) use the
user's local midnight.

## Environments (D8)

`examtwin-dev` (free, separate organization) and `examtwin-prod` (Pro). EAS build profiles select
the project. See DEPLOYMENT.md.
