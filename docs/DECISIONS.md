# Decisions

All decisions below were approved by the owner. Source: PRD section 13 and 13.1. Do not contradict
them; if one looks wrong, raise it and ask.

| ID           | Date       | Status                                        |
| ------------ | ---------- | --------------------------------------------- |
| D1-D12, 13.1 | 2026-12-11 | Approved                                      |
| A10          | 2026-12-14 | Decided (no cost)                             |
| A9           | 2026-12-15 | Approved (owner)                              |
| D13, D14     | 2026-12-14 | Approved                                      |
| D15, D16     | 2026-12-14 | Approved                                      |
| D17, D18     | 2026-12-15 | Approved                                      |
| D19, D20     | 2026-12-15 | Approved                                      |
| D21          | 2026-12-15 | Approved (owner)                              |
| D22-D25      | 2026-12-15 | Approved                                      |
| D26-D28      | 2026-12-15 | Approved (owner, PROMPT 009.1)                |
| D29-D31      | 2026-12-16 | Approved (owner, PROMPT 010 review)           |
| D32          | 2026-12-15 | Approved (owner, during PROMPT 010)           |
| D33, D34     | 2026-12-17 | Approved (owner, PROMPT 011 review)           |
| S4           | 2026-12-17 | Approved as provisional (PROMPT 014)          |
| A11-A16      | 2026-12-19 | Approved (owner, PROMPT 019)                  |
| D60          | 2026-12-19 | Approved (owner, PROMPT 019)                  |
| D61          | 2026-12-19 | Approved with a condition (PROMPT 019 review) |
| D62, D63     | 2026-12-19 | Approved (owner, PROMPT 020)                  |
| A17          | 2026-12-19 | Approved (owner, PROMPT 020)                  |
| D66          | 2026-12-21 | Approved (owner, PROMPT 021)                  |
| D67-D69      | 2026-12-21 | Approved, details included (PROMPT 021.1)     |
| A18          | 2026-12-21 | Approved after the fact (reviewer and owner)  |
| D70          | 2026-12-21 | Approved (owner, PROMPT 022)                  |
| D71          | 2026-12-21 | Approved (owner, PROMPT 022)                  |
| D72, D73     | 2026-12-21 | Approved, details included (PROMPT 022)       |
| D81          | 2026-12-27 | Approved (owner, PROMPT 024.1); amends D70    |
| D82          | 2026-12-28 | Approved (owner, PROMPT 024.2)                |
| D83          | 2026-12-28 | Approved (owner, PROMPT 026 and 026.1)        |

## D1. Only free content ships in the app

- Date: 2026-12-11. Status: Approved.
- Decision: The premium bank is downloaded after a server-side access check, through a short-lived
  signed URL from a private Supabase Storage bucket, stored in the app's private storage (no
  on-device encryption, as the key would have to live on the phone). It is deleted when access ends.
- Reason: A bank shipped in the app bundle can be unzipped and copied. The questions are the product.

## D2. The server is the source of truth for access

- Date: 2026-12-11. Status: Approved.
- Decision: RevenueCat decides store subscriptions; a verified webhook writes `entitlements`. Book
  access is written only by the redemption edge function. The app reads `entitlements` but never
  writes it.
- Reason: A check that lives only in the app can be bypassed.

## D3. Anonymous accounts, then linked sign-in

- Date: 2026-12-11. Status: Approved.
- Decision: Every user gets a Supabase anonymous account on first launch. Signing in later (email
  one-time code, Apple or Google) links to that account. No magic links.
- Reason: Guests sync from day one and lose nothing at sign-up. Magic links depend on deep links
  that often break; a 6-digit code does not.

## D4. Offline-first sync

- Date: 2026-12-11. Status: Approved.
- Decision: SQLite is the working copy. Every change goes into a local outbox with a client UUID and
  is sent with idempotent upserts. Answers are append-only; settings are last-write-wins on
  `updated_at`.
- Reason: Exams must work offline, and retries must never create duplicates.

## D5. One repository

- Date: 2026-12-11. Status: Approved.
- Decision: Expo app at the root, code in `/src` (routes in `/src/app`), plus `/exams`, `/fields`,
  `/supabase`, `/website`, `/scripts`, `/design`. Database types come from `supabase gen types`.
- Reason: One place for everything; app types always match the database.

## D6. zod validation of configs and content

- Date: 2026-12-11. Status: Approved.
- Decision: All exam configs, field configs and question files are checked with zod, at import time
  and when the app loads them.
- Reason: A config typo must fail loudly in testing, not silently in a user's exam.

## D7. Security baseline

- Date: 2026-12-11. Status: Approved.
- Decision: Only public keys in the app (`EXPO_PUBLIC_` variables). Service role key only in edge
  function secrets. RLS on every table, deny by default. Webhooks check a shared secret. Edge
  functions validate input with zod. No personal data or question text to analytics; Sentry scrubs
  emails.
- Reason: Standard protection for user data and payments. See SECURITY.md.

## D8. Two Supabase projects

- Date: 2026-12-11. Status: Approved.
- Decision: `examtwin-dev` (free, separate organization) and `examtwin-prod` (Pro). EAS profiles
  point to the right one.
- Reason: Testing never touches real users' data. Supabase cannot mix free and paid projects in one
  organization.

## D9. Testing strategy

- Date: 2026-12-11. Status: Approved.
- Decision: Jest for engine and data layer, React Native Testing Library for key screens, Maestro
  end-to-end flows, SQL tests for security rules. GitHub Actions runs type check, lint and tests on
  every push.
- Reason: Catches breakage before it reaches a build. See TESTING.md.

## D10. Releases

- Date: 2026-12-11. Status: Approved.
- Decision: EAS Update channels per profile, `runtimeVersion` set by fingerprint, semver versions.
- Reason: Prevents an over-the-air update from crashing older installs.

## D11. State, data and text separation

- Date: 2026-12-11. Status: Approved.
- Decision: Zustand holds only screen and session state. Saved data goes through a repository layer
  over SQLite. All user-facing text lives in one strings location.
- Reason: Clear separation, easier tests, ready for other languages.

## D12. Dependencies

- Date: 2026-12-11. Status: Approved.
- Decision: Add dependencies with `npx expo install` so versions match the Expo SDK. No new package
  without a stated reason.
- Reason: Fewer broken builds and a smaller security risk.

## 13.1 Approved scope and additions

- Date: 2026-12-11. Status: Approved (owner approval, 11 Dec 2026).
- Stack additions: Drizzle ORM over expo-sqlite; Astro (static) on Cloudflare Pages; Resend as
  Supabase SMTP provider; npm as package manager.
- Deferred to v1.1: Random Exam generator (F6), study reminders (F8), "Notify me" and
  `exam_interest`, dark mode (A9, added 2026-12-15), web version of the app, tablet layouts. Phone-only at launch
  (`supportsTablet: false`).
- Identity: brand ExamTwin; bundle ID and package `com.examtwin.pharmacy`; business store accounts
  under Nouvrix Med Publishers.
- Launch content: all 40 PTCE simulations reviewed and live at launch.
- Infrastructure: `examtwin-prod` on Supabase Pro, `examtwin-dev` on a free plan in a separate
  organization.
- Documentation: the doc set listed in docs/README.md. "PRD.md" means `docs/PRD.md`.
- Added requirements: loading/empty/error/offline/downloading states on data screens; local-midnight
  day boundaries and UTC storage; subscription lifecycle via webhook with premium content removed
  when access ends; one account-deletion server function (within 30 days); resolved error reports
  kept 12 months; question spreadsheet is the master source and no admin app at launch.
- Reason: Owner scope and risk decisions for the first release.

## A9. Light mode only in v1

- Date: 2026-12-15. Status: Approved (owner).
- Decision: v1 ships in light mode only (`userInterfaceStyle: "light"`). Dark mode is planned for
  v1.1. The theme stays ready for a dark colour set with the same token names (D26), so adding it
  later does not change components.
- Reason: The approved Stitch designs are light only; a dark design does not exist yet. The PRD
  (S14, section 10 and 13.1) was updated to match.

## A10. Branch protection

- Date: 2026-12-14. Status: Decided (no cost).
- Decision: Branch protection: no paid GitHub plan for now. Rule: each prompt on its own branch;
  merge to main only after CI passes and the owner approves the report. Revisit when a second
  developer joins.
- Reason: Branch protection on a private repository needs a paid GitHub plan. With one developer,
  the branch-per-prompt rule in CLAUDE.md and the CI checks give the same safeguard at no cost.

## D13. Static config registry

- Date: 2026-12-14. Status: Approved (PROMPT 004).
- Decision: Exam and field configs are TypeScript files listed in plain registry objects
  (`exams/index.ts`, `fields/index.ts`) with static imports, keyed by id. No dynamic imports by
  string and no configs fetched at runtime. The loader picks the field with `EXPO_PUBLIC_FIELD_ID`
  and validates it and its exams with zod (D6).
- Reason: Metro can only bundle modules it can see statically, so dynamic imports by string are
  unreliable in React Native. Static imports give compile-time type checks (`satisfies`), work
  offline on first launch, and make every config visible to the tests. A bad config fails the tests
  and the loader instead of failing in a user's exam.

## D14. blueprintVerified gate

- Date: 2026-12-14. Status: Approved (PROMPT 004).
- Decision: Every exam config has a `blueprintVerified` flag. It stays `false` until the
  domains, scored counts and subtopics have been checked against the exam body's official content
  outline and the owner has approved the check. The PTCE starts at `false` because its subtopics
  come from the designs and its domain counts from third-party sites (PRD section 2).
- Reason: Questions are mapped to domains and subtopics, so a wrong outline means a wrong question
  bank. The flag makes the unverified state visible in code and tests, so content cannot go live on
  an unchecked outline by accident.
- Outline check, 2026-12-28, by the reviewer (recorded in PROMPT 025.1): PTCB's PTCE Content Outline v1.4,
  effective 2026-01-06 (https://ptcb.org/wp-content/uploads/2025/07/PTCE-Content-Outline.pdf; its footer reads
  "v1.4 - August 2024").
  - Domain weights: Medications 35%, Federal Requirements 18.75%, Patient Safety and Quality Assurance 23.75%,
    Order Entry and Processing 22.5%. The config matches: 28, 15, 19 and 18 of 80 scored questions.
  - 40 / 26.25 / 21.25 / 12.5 (Medications, Patient Safety, Order Entry, Federal Requirements) was the previous
    outline.
  - PTCB also states 90 questions, 80 scored, and 110 minutes (the reviewer; the outline PDF itself gives
    only the domains, the areas and the weights).
  - The outline has 24 knowledge areas: 8, 6, 6 and 4, in outline order (Medications, Federal Requirements,
    Patient Safety, Order Entry). The config has 13 subtopics. Areas marked * include calculation-based
    knowledge: 1.4, 1.7, 2.2, 2.4, 3.3, 3.5, 4.1, 4.2 and 4.3.
  - `blueprintVerified` stays `false` until the owner approves the subtopics mapped to the 24 areas.
- PROMPT 026 (owner approval, 2026-12-28): the 24 subtopics and their names are approved, one per outline
  area, and each stores its area number (`outlineArea`). The PTCE is now `blueprintVerified: true` for the
  domains, weights, scored counts, question count, time and the 24 areas. A test proves each area is
  covered exactly once, in its own domain (test/config/shippedConfigs.test.ts). See D83.
- PTCB's candidate guidebook, checked by the reviewer on 2026-12-28 (PROMPT 026.1): each question has four
  answers (the config's `optionsPerQuestion: 4`); the unscored questions are not identified and are spread
  randomly through the exam.
  - The app never shows which questions are unscored during a simulation: the question screen and the review
    grid show a pretest question exactly like a scored one (`test/app/examScreen.test.tsx`). The Exam Intro
    says only the general rule, "Some questions are unscored and are not identified."
  - Our forms are fixed (D3): each form's unscored positions are chosen when the form is built, not shuffled
    for each sitting. The release builder (PROMPT 028) must spread them through the form, never in a block.
    PTCE-DEV-1 has them at 10, 11, 25, 45, 47, 66, 67, 77, 81 and 88.
- Still not checked against PTCB (provisional; listed in exams/ptce/exam.config.ts): the on-screen
  calculator and what it may do; the readiness bands; the number of simulations (free and premium); and
  navigation rules (going back, flags, review screen).

## D83. The 24 PTCE subtopics, and old subtopic ids on a phone

- Date: 2026-12-28. Status: Approved (owner, PROMPT 026; the points chosen while building, (a) to (c), approved
  with PROMPT 026.1).
- **Approved (owner):** the 24 subtopics and their names, one per PTCB outline area (D14). HIPAA is left out
  of the bank. Medication Guides stay only under 2.4, as part of a REMS. Practice setup may list all the
  topics. Each subtopic stores its outline area number.
- **Approved (owner): moved questions.** PTCE-ORD-D013 moves to 3.3 (Patient Safety, pharmacist-referral);
  to keep the domain mix of PTCE-DEV-1, PTCE-ORD-D006 (position 26) becomes scored and PTCE-SAF-D022
  (position 88) becomes pretest. PTCE-ORD-D015 and PTCE-ORD-D019 are retired and replaced, in the same
  positions and roles, by new drafts with new ids (D43): PTCE-ORD-D021 (4.2 supplies, position 66, pretest)
  and PTCE-ORD-D022 (4.4 returns, position 84, scored). The HIPAA flashcard PTCE-FC-FED-D009 is removed.
- **Former subtopics (config):** each domain lists the ids it no longer has and which subtopics each became
  (`formerSubtopics`): dosage-forms → doses-forms or storage; strengths-dosage → doses-forms; rx-intake →
  calculations or lot-exp-ndc; controlled-substances and recordkeeping → cs-prescriptions or cs-handling;
  rems → restricted-programs. A former id is never a current one and points only inside its domain.
- **Stored results stay as stored (D42).** Results, Progress and practice read old ids through
  src/engine/subtopics.ts: today's id; a former id with one successor becomes it; a split one uses the
  question's subtopic as installed now (same domain), or, in a result, question by question only when
  today's form matches the stored totals exactly. Otherwise the answer counts for its domain only (Progress)
  or the tally keeps its former name (Results). No answer is lost or counted twice.
- **(a) Reading accepts a former subtopic.** A question installed before the change still reads, so a
  phone that has not loaded the content again can resume, start and submit simulations. Writing content is
  stricter: only a retired question may keep a former subtopic.
- **(b) A simulation in progress blocks a content load that changes its form.** Loading development
  content is refused, with nothing written, when a simulation in progress uses a form whose items the load
  would change ("Finish that simulation first"). Loading the same content again is still allowed.
  - For content that installs by itself (PROMPT 030, owner, PROMPT 026.1): it waits quietly until the
    simulation is finished, then installs. It never shows an error, and never blocks or interrupts the
    simulation. Only the developer's manual load says "Finish that simulation first".
- **(c) A topic with no questions yet** stays listed (owner: practice setup may list all topics), says
  "No questions yet", shows no score or arrow, and cannot be pressed. A direct link to it opens the empty
  state; a practice set of 0 questions is never started.
- **Short names (PROMPT 026.1, owner):** every screen shows the subtopic's short name (`name`, at most 40
  characters, tested). The longer wording approved in PROMPT 026 is kept as `description`, for question
  writers and reviewers, and is never shown in the app. For 1.2 and 2.5 the two are the same.
- **Retired questions** stay installed so old answers and results show the question they answered. They are
  never offered in practice, retakes or the Question of the Day.

## D15. The engine takes time as an input

- Date: 2026-12-14. Status: Approved (PROMPT 005).
- Decision: Every engine function that depends on time takes `now` (epoch milliseconds, UTC) as an
  argument. The engine never calls `Date.now()`, `new Date()` without arguments, or
  `Math.random()`. Time left is always computed from `endsAt`. A test scans the engine source to
  enforce this.
- Reason: Phones pause apps in the background, so a running counter drifts (PRD 6.2). Passing time
  in makes every rule, including the exact `endsAt` boundary and auto-submit, deterministic and
  testable without fake timers.

## D16. Integer-maths scoring

- Date: 2026-12-14. Status: Approved (PROMPT 005).
- Decision: Percentages are computed in whole tenths with integer maths and rounded half up
  (`floor((correct * 2000 + total) / (2 * total))`), then shown with one decimal. Readiness compares
  whole tenths with the config bands.
- Reason: Floating-point percentages can land just below a band limit (for example 74.99999 instead
  of 75). Integer tenths make 60 of 80 exactly 75.0 and the band boundaries exact.

## D17. Sessions are plain JSON, validated on restore

- Date: 2026-12-15. Status: Approved (PROMPT 006).
- Decision: An exam session is plain JSON data (no Map, Set, Date, undefined values, functions or
  class instances), with answers as an array aligned with items and a `schemaVersion`. A stored
  session is never trusted: `restoreSession` checks that it is plain JSON, matches a strict zod
  schema, belongs to the given exam and form, uses the current options and has consistent
  timestamps. It never throws. An in-progress session past `endsAt` is returned with
  `mustAutoSubmit` so the caller submits it.
- Reason: Sessions are saved on the device and synced (PRD 6.3, D4), so stored data can be stale,
  corrupted or edited. Plain JSON makes save and load exact; validating on restore stops a bad or
  tampered session from reaching the screens or the score, and the auto-submit flag keeps PRD 6.2's
  rule that a timed-out attempt is submitted on next open.

## D18. Development content is draft-only and guarded by tests

- Date: 2026-12-15. Status: Approved (PROMPT 006).
- Decision: AI-drafted development questions and forms live only in `exams/<exam>/dev/`. Every dev
  question is `draft` with an empty `reviewed_by`, and no app code imports the folder. A test
  suite fails if any dev question is `reviewed` or `live`, has a reviewer, fails the schema or the
  exam config, repeats an id or stem, or if `src/` references the dev content.
- Reason: The PRD (section 9) requires expert review before any question goes live, and a wrong drug
  fact is a real harm. Realistic content is still needed to test the engine and screens before the
  reviewed bank exists (M7). Tests make the draft status impossible to change by accident.

## D19. sql.js for database tests, with the same migrations as the device

- Date: 2026-12-15. Status: Approved (PROMPT 007).
- Decision: Jest database tests use sql.js (SQLite in WebAssembly, no native build) through
  Drizzle's sql.js driver. Every test opens a fresh in-memory database, turns on foreign keys and
  applies the real generated migrations from `src/data/db/migrations` with the same `migrate`
  function the app uses. better-sqlite3 is not used.
- Reason: expo-sqlite needs the phone's native code. sql.js runs anywhere Node runs (Windows, CI)
  without compiling anything, and testing the real migration files means a broken migration fails
  in CI before it reaches a phone.

## D20. The storage boundary is enforced by lint

- Date: 2026-12-15. Status: Approved (PROMPT 007).
- Decision: An ESLint `no-restricted-imports` rule blocks imports of `expo-sqlite`,
  `drizzle-orm` and `src/data/db` everywhere except `src/data` and the data layer tests in
  `test/data`.
- Reason: CLAUDE.md says components never query SQLite directly. A lint rule turns that rule into a
  CI failure instead of a review comment.

## D21. Drizzle stays on the stable release

- Date: 2026-12-15. Status: Approved (owner).
- Decision: Drizzle: use the stable release (0.45.x), not the 1.0 release candidate. Before any
  Drizzle 1.0 upgrade, test that existing on-device databases migrate cleanly.
- Reason: The app should not ship on a release candidate, and phones keep their databases between
  app updates, so an upgrade that changes migration handling must be proven on existing databases
  first.

## D22. Content ids carry the exam prefix

- Date: 2026-12-15. Status: Approved (PROMPT 008 review).
- Decision: Question ids and exam form ids must start with the exam id in uppercase followed by
  "-" (for example `PTCE-MED-0142` and `PTCE-DEV-1`). `validateQuestionForExam` reports
  `id_prefix` and `validateExamForm` reports `form_id_prefix` otherwise. Development ids were
  renamed (`MED-D001` became `PTCE-MED-D001`, and so on).
- Reason: Ids are primary keys shared by every exam in one local database and, later, on the
  server. A prefix makes a clash between two exams impossible by construction, instead of relying
  on the import check alone.

## D23. Attempt and outbox are written together, with coalescing

- Date: 2026-12-15. Status: Approved (PROMPT 008 review).
- Decision: The exam session service saves every attempt change and enqueues its
  `attempt.snapshot` outbox event in ONE SQLite transaction: if either write fails, neither is
  kept. Pending events with the same dedupe key (`attempt:<id>`) coalesce: the newest payload
  replaces the older one, so an attempt has at most one pending snapshot. Sent and failed rows are
  never coalesced into. Events are validated with a versioned zod schema (`eventVersion: 1`)
  before writing and again when read, and carry ids, positions, indexes and times only.
- Reason: The server must never miss a saved change (offline-first, D4), and a 90-question exam
  should not queue 90 events when the latest snapshot says everything.

## D24. effectiveNow: time never moves backwards inside a session

- Date: 2026-12-15. Status: Approved (PROMPT 008 review).
- Decision: Every session operation uses `effectiveNow = max(clock(), latest recorded time)`,
  where the latest recorded time is the largest of startedAt, any answeredAt, submittedAt,
  abandonedAt and the attempt's last save time (updated_at, itself an earlier effectiveNow).
- Reason: Phone clocks can be set back by the user or corrected by the network. Without this rule
  an answer could be timed before an earlier one, or before the exam started. A clock set forward
  is honoured, so a phone cannot buy extra exam time by moving its clock back, and moving it
  forward only ends the exam sooner.

## D25. Default-deny access policy for starting forms

- Date: 2026-12-15. Status: Approved (PROMPT 008 review).
- Decision: The session service takes an injected `AccessPolicy`. The default,
  `freeFormsOnlyPolicy`, allows only forms with `isFree = true` and denies everything else with
  `premium_required`. Premium access replaces the policy in M8, after a server-side check (D1, D2).
- Reason: Deny by default means a mistake in the premium work can only lock content, never leak it.

## D26. Semantic tokens, light theme only until a dark design exists

- Date: 2026-12-15. Status: Approved (owner, PROMPT 009.1).
- Decision: Colours are tokens named by meaning (`primary`, `onPrimary`, `surfaceCard`,
  `success`, ...) in `src/theme/tokens.ts`, the only place in `src` with raw colour values.
  Components read them through `useTheme()`. There is one light theme; a dark theme is added later
  as another colour set with the same names, without changing components. `app.json` sets
  `userInterfaceStyle: "light"` until then. This is a fact about the build, not decision A9.
- Reason: The approved Stitch designs are light only. Semantic names keep components independent of
  the palette, and a test that rejects raw colours keeps it that way.

## D27. Bundled fonts and icons

- Date: 2026-12-15. Status: Approved (owner, PROMPT 009.1).
- Decision: The design fonts (Red Hat Text 600 and 700, Instrument Sans 400 and 600, Spline Sans
  Mono 500 and 600) are bundled from the official `@expo-google-fonts` packages, one weight file per
  import, and loaded with expo-font behind the splash screen. If they fail to load, or take longer
  than 4 seconds, the app uses system fonts and logs a short safe message. Icons come from the
  bundled Material Icons set (`@expo/vector-icons`) through our own semantic names in
  `src/components/Icon.tsx`. Nothing is downloaded from third-party servers at runtime.
- Reason: Offline-first (D4), privacy (no requests to font CDNs) and a predictable look. Semantic
  icon names let the icon set change without touching screens.

## D28. Automated contrast checks

- Date: 2026-12-15. Status: Approved (owner, PROMPT 009.1).
- Decision: `test/theme/contrast.test.ts` lists every intended foreground/background token pair and
  requires WCAG 2.2 contrast of 4.5:1 for normal text and 3:1 for large text, icons and graphics.
  A design pair that fails is not changed silently: it is reported to the owner with a proposed
  adjustment. Only pairs the owner accepts are listed in the test's `ACCEPTED_EXCEPTIONS`, each with
  its reason; any other failing pair fails the test.
- Reason: Accessibility (PRD section 10) is checked on every change, and design changes stay the
  owner's decision.
- Contrast decisions, 2026-12-15, approved by owner (PROMPT 009.1):
  1. The unselected radio icon on the paywall plan cards uses `onSurfaceVariant` (6.48:1 on white)
     instead of `outlineStrong` (1.70:1). `outlineStrong` is decorative only.
  2. The yellow (`accent`) fill on the grey `outline` track (1.22:1) is allowed only when a visible
     value label is shown, so the graphic is not the only way to read the value. `ProgressBar`
     enforces this in its types (an accent bar needs `valueLabel`), and so does `ProgressRing` (an
     accent ring needs visible centre content). Bars without a visible value use the navy
     (`primary`) fill. Accepted exception in the contrast test.
  3. Hairline borders (`outline` on `surfaceCard`, 1.29:1) are accepted as decorative. Accepted
     exception in the contrast test.
- Rule: any border or outline that carries meaning (for example the review grid's unanswered state
  in M4) must reach 3:1 against its background or have a second cue, such as an icon or text.

## D29. Single clock source, enforced by lint

- Date: 2026-12-15. Status: Approved by the owner on 2026-12-16 (PROMPT 010 review).
- Decision: `src/lib/clock.ts` is the only app file that reads the device time. Everything else
  receives a `Clock` (through `useServices()` in screens). ESLint forbids `Date.now()`,
  `new Date()` with no arguments and `Math.random()` in `src` outside that file and tests. Ids come
  from the expo-crypto uuid generator (`src/data/ids.ts`). Local dates use `src/lib/dates.ts`.
- Reason: Deterministic tests (fake clocks, including around local midnight) and one place to
  reason about time (D15, D24).

## D30. First launch goes straight to the exam picker

- Date: 2026-12-15. Status: Approved by the owner on 2026-12-16 (PROMPT 010 review).
- Decision: With no current exam, the app opens the exam picker (S16); otherwise the tabs. The
  three onboarding cards of S1 are dropped for v1 because they were never designed.
- Reason: The fastest path to a first question (PRD section 4) with only approved designs.

## D31. Coming-soon exams hidden in v1

- Date: 2026-12-15. Status: Approved by the owner on 2026-12-16 (PROMPT 010 review).
- Decision: The exam picker lists only the exams in the active field config. "Coming soon" cards
  and "Notify me" from the design are not shown in v1 (deferred to v1.1 with `exam_interest`,
  13.1).
- Reason: No promises about exams that cannot be chosen, and no data collection without a backend.

## D32. Home header: Settings gear, exam pill and countdown rules

- Date: 2026-12-15. Status: Approved (owner, during PROMPT 010).
- Decision: The Home header is the one in design/home (exam pill on the left, countdown pill) plus
  a gear "settings" icon button (44 pt, label "Settings") that opens Settings. No person icon:
  there are no accounts in v1. The exam pill opens the exam picker in change mode and returns to
  Home; its label is "Current exam: <short name>. Change exam". Countdown pill, by the injected
  clock and the user's local date: no date: hidden; today: "Exam today"; 1 day: "1 day to your
  exam"; N days: "N days to your exam"; date passed: hidden.
- Reason: PRD S2 asks for an icon to Settings that the design lacks; the owner chose a gear.

## D33. Development content reaches a phone only through a bundle-time alias and a runtime guard

- Date: 2026-12-15. Status: Approved by the owner on 2026-12-17 (PROMPT 011 review).
- Decision: The PTCE development content (D18) can be loaded onto a development build from
  Settings > Developer. Two independent locks keep it out of every other build:
  1. Bundle time: app code imports it only as `@dev-content`. `metro.config.js` resolves that name
     to `exams/dev-content.ts` (which imports the JSON) only when `EXPO_PUBLIC_DEV_CONTENT=1`
     exactly; otherwise to `exams/dev-content.stub.ts`, which exports `null`. Without the variable
     the questions are not in the bundle at all. Jest maps the alias to the stub. A type
     declaration (`types/dev-content.d.ts`) types it without a tsconfig path.
  2. Run time: `src/data/devContent.ts` refuses with a typed error and writes nothing unless the
     build is a development build (`__DEV__`) AND the bundle holds the content (not the stub). The
     service is not even created outside development builds (`AppData.devContent` is null).
- Boundary: ESLint lets only `src/data/devContent.ts` import `@dev-content` (tested against fixture
  paths). Loading validates every question and form with the same zod schemas as real content,
  writes in one transaction, accepts `draft` only (D18), is idempotent and leaves
  `content_versions` untouched. "Remove development content" deletes every draft question, the
  forms that use them, their attempts and those attempts' outbox events, in one transaction.
- Why it cannot reach a release build: a release (EAS production) build is not `__DEV__`, so the
  guard refuses even if the content were bundled; and the content is bundled only when the
  variable is set at bundle time, which the bundle proof in docs/TESTING.md checks. `.env.example`
  keeps the variable commented out with a warning. M11 adds release-build checks (see
  docs/SECURITY.md).
- No `simulationNumber` field was added: `exam_forms.number` already is the simulation number
  (`PTCE-DEV-1` has number 1, so it is Simulation 1).

## D34. Exams list row states, and the screens ask the access policy

- Date: 2026-12-15. Status: Approved by the owner on 2026-12-17 (PROMPT 011 review).
- Decision: Every row of the Exams list (S3) is built from the exam's `simulationsCount` (never a
  fixed number) and has exactly one state, by this precedence:
  1. `in_progress`: a running, not expired simulation of that number (shown first, as the design's
     hero card; opens the Intro, which offers Resume);
  2. `completed`: its last scored attempt, with the score and the readiness label (PRD 6);
  3. `available`: open to the user and on the device;
  4. `not_installed`: open to the user but not on the device ("Not downloaded yet"; no network
     call);
  5. `locked`: the access policy refuses it (lock icon and "Premium"; opens the paywall).
- An expired simulation is auto-submitted before the list is read (D17, D23), so it shows as
  completed.
- The state function (`src/screens/simulationRows.ts`) is pure and never decides access: it
  receives the access policy's answer. `AccessPolicy.canAccessSimulation(exam, number)` was added;
  the default policy stays deny-by-default (only the config's `freeSimulations`). Starting still
  goes through `startSimulation`, which checks `canStartForm` again (D25).
- "Go Premium" appears at the top of the list whenever the policy does not open every simulation.
  It and every locked row open `/paywall`, a placeholder until purchases arrive in M8.
- When no simulation is on the device, the list is replaced by the empty state ("No simulations on
  this device"), with a hint to load development content in development builds only.

## S4. Exam Intro is provisional

- Date: 2026-12-15. Status: Approved as provisional by the owner on 2026-12-17; revisit in PROMPT 014.
- Decision: /design has no Exam Intro. Until one is approved, `/simulation/[number]` uses existing
  components and tokens only: the exam's full name and "Simulation N" on a hero card, the question
  count, time limit and calculator rule from the config, and three rules (flag and review,
  automatic submit when time runs out, unscored questions are not identified). Start and Resume
  both call `startSimulation`; a double tap opens one attempt; a refused start shows a message and
  opens the paywall without creating an attempt. An invalid number shows an error state.

## D35. One simulation at a time: Resume, End and start, or Cancel

- Date: 2026-12-17. Status: Approved by the owner on 2026-12-17 (PROMPT 012 review).
- Decision: Only one simulation of an exam is in progress at a time. On the Intro for Simulation N
  while Simulation M is in progress, the app offers:
  1. "Resume Simulation M" (primary): opens M;
  2. "End Simulation M and start Simulation N": a second confirmation says M will not be scored and
     cannot be resumed; then `endActiveAndStart` abandons M and starts N in ONE transaction, with an
     outbox snapshot for each (D23);
  3. "Cancel": nothing changes.
- If M's time has already run out, it is submitted (expired_submitted) and N starts without asking.
- Abandoned attempts are never scored: they are excluded from scores, readiness and "completed".
- The service refuses a second start with `active_exists` (naming the running attempt) and an end
  request with `active_changed` if a different attempt is running by then. Tests assert exactly one
  `in_progress` row after every choice.

## D36. The exam timer is computed from the clock, and time-up submits once

- Date: 2026-12-17. Status: Approved by the owner on 2026-12-17 (PROMPT 012 review).
- Decision: Time left = `endsAt − effectiveNow` (`endsAt` = start + limit), read from the single
  clock (D29) on every 1-second tick and whenever the app returns to the foreground. Intervals are
  never summed, so time keeps passing while the app is in the background or the phone is locked.
- Display: h:mm:ss from one hour left, otherwise mm:ss, rounded up to the second, tabular mono
  digits. From 10 minutes left the pill turns yellow and from 5 minutes red, and in both the timer
  icon is replaced by a warning icon (never colour alone). A banner appears once at 5 minutes
  (once per attempt while the app runs: PROMPT 012.1). Screen readers hear "10 / 5 / 1 minute(s)
  remaining" when those marks are passed, and at no other time.
- At zero the attempt is submitted as `expired_submitted` (attempt and outbox together, D23) and
  the results placeholder says "Time ran out". A guard makes this happen exactly once, however
  many ticks or foreground returns reach zero. An attempt whose time ran out while the app was
  closed is submitted when it is opened (`openSimulation`).
- Only the timer components re-render every second; the question does not.
- The 10/5/1 marks are general exam UX rules kept in `src/screens/exam/timerText.ts`, not exam
  config values.

## D37. Every exam action is saved at once, with the current question

- Date: 2026-12-17. Status: Approved by the owner on 2026-12-17 (PROMPT 012 review).
- Decision: Select, clear, flag and navigate each call `applyActions` on the session service. The
  actions are applied through the engine and saved in ONE transaction: the session and its
  coalesced outbox snapshot (D23) when the session changed, and the question being shown in the new
  column `attempts.current_position` (migration 0002). A navigation alone writes only the position
  and adds no outbox event. Nothing is written on timer ticks.
- A flag action carries the wanted state (flagged true or false), not a toggle, so a batch can be
  sent again safely.
- If a save fails, the change is kept in memory and shown, a small non-blocking banner says it is
  not saved yet, and the next action sends the waiting changes again together with the new one
  (compacted to the last answer and flag per question and the last navigation). Leaving or
  submitting first saves the waiting changes; if that still fails, the screen stays open with a
  message, so an answer is never lost silently.
- `openSimulation` returns the session, the saved question (or 1) and the question stems only:
  never correct answers, explanations or which questions are unscored.

## S5. Exam calculator is provisional

- Date: 2026-12-17. Status: Approved as provisional by the owner on 2026-12-17 (PROMPT 012
  review); revisit in PROMPT 014.
- Decision: /design has no calculator. Until one is approved, the exam footer's Calculator tab
  (shown only when the exam config sets `calculatorAllowed`) opens a bottom sheet with a
  four-function calculator: digits, decimal point, + − × ÷, =, C, backspace and ±. The logic is a
  pure engine module (`src/engine/calculator.ts`) with no `eval` or `new Function`; results are
  rounded to 12 significant digits (0.1 + 0.2 = 0.3); division by zero shows "Error" until C. Its
  value is kept in memory for the attempt while the app runs, never saved. The timer keeps
  running while it is open.

## PROMPT 012 design-led choices (approved)

- Date: 2026-12-17. Status: Approved by the owner on 2026-12-17 (PROMPT 012 review).
- The `scrim` colour token (navy at 45%) dims the screen behind dialogs and the calculator sheet.
- Where the prompt text and the designs differed, the designs were followed: the calculator button
  is in the footer next to Review (design/exam_question), and the grid counts are at the bottom
  above Submit (design/review_grid). Filters sit under the legend; "Clear answer" is a small text
  button; a flagged cell keeps its answered or unanswered look with a yellow flag badge on top
  (instead of the design's yellow cell); Android back from the grid or the calculator returns to
  the question.

## D38. A close (X) button and the escape gesture open the Leave dialog

- Date: 2026-12-17. Status: Owner decision, 2026-12-17 (PROMPT 012 review); built in PROMPT 012.1;
  approved with PROMPT 012 on 2026-12-17, including the escape gesture returning from the grid or
  the calculator to the question.
- Decision: The question screen's header starts with a close (X) icon button (label "Leave
  simulation", 44 pt target) before "Question N of total". It opens the Leave dialog ("Leave the
  simulation? The timer keeps running." with Stay as the primary button, and Leave). The iOS back
  swipe stays off. The VoiceOver escape gesture (two-finger Z, `onAccessibilityEscape`) does what
  Android back does: on the question it opens the same dialog; from the grid or the calculator it
  returns to the question. Android back is unchanged.
- To fit small phones, the header's gaps are 4 pt, the X sits 4 pt from the edge, the X, timer
  and flag never shrink, and "Question N of total" takes the rest and wraps if needed.

## D39. Leaving with an unsaved change asks first

- Date: 2026-12-17. Status: Owner decision, 2026-12-17 (PROMPT 012 review); built in PROMPT 012.1;
  approved with PROMPT 012 on 2026-12-17, including the `destructive` Button variant.
- Decision: When a change is still unsaved (D37) and the user asks to leave (X, Android back or the
  escape gesture), the Leave dialog says the last change could not be saved and that leaving anyway
  loses it. It offers Retry (primary), Leave anyway (destructive) and Stay.
  - Retry saves the waiting changes again. If that works, the user leaves as normal (to Exams,
    simulation in progress); if not, the dialog stays with the message and a note that it still
    could not be saved.
  - Leave anyway drops the waiting changes and leaves: the stored attempt is as it was before them.
  - Stay closes the dialog; the changes stay in memory and are sent with the next action.
- The destructive button is a new `Button` variant `destructive` from existing tokens: white with a
  red (`error`) label and border.
- The user is never trapped: before PROMPT 012.1 a failed save kept the user on the screen.

## Keep-awake during a simulation

- Date: 2026-12-17. Status: Superseded by D44 (approved by the owner on 2026-12-17, built in
  PROMPT 014).
- Until PROMPT 014 the screen could lock during a simulation; the timer still counts from the
  clock (D36), so no time was lost.

## D40. The exam footer fits from 320 pt by dropping text, never controls

- Date: 2026-12-17. Status: Approved by the owner on 2026-12-17 (PROMPT 012 approval), including
  hiding the Previous and Next chevrons below 360 pt. Checked on the owner's iPhone on 2026-12-17.
- Decision: The question screen footer is sized as design/exam_question sizes it: Previous and
  Next use the label-md style with 8 pt side padding (not the larger standard Button) and share
  the free width equally; Calculator and Review are bordered tabs, icon over label-sm; 16 pt page
  padding on both sides; the row sits inside the bottom safe area. All four keep a 44 pt target.
- Widths were calculated from the bundled font files (Jest has no layout engine):
  - from 390 pt: everything shows (at 393 pt the row needs 389.7 pt);
  - below 390 pt: Calculator and Review show their icons only; their accessibility labels stay
    ("Open calculator", "Open question review grid");
  - below 360 pt: Previous and Next also hide their decorative chevrons; the words stay. The
    prompt allowed only the tab labels to go; this extra step is needed for 320 pt (with chevrons
    the row needs 344 pt there); approved by the owner.
- PROMPT 014 (done): the fixed thresholds are replaced by a measurement of the real row on the
  device (see "The exam footer is measured on the device" below); 390 and 360 pt remain only as
  the first render's estimate.
- The Previous and Next words shrink (to 80% at most) rather than spill if the user's text size is
  very large.

## D41. Home readiness averages the last three submitted simulations (provisional)

- Date: 2026-12-17. Status: Approved by the owner on 2026-12-17 (PROMPT 013 approval), still
  provisional; revisit when Progress (M5) brings a fuller readiness model.
- Decision: Home's readiness card shows the average of the stored scores (tenths of a percent) of
  the latest three submitted simulations of the current exam, newest `submittedAt` first, or of
  fewer when fewer exist. Submitted includes time ran out (`expired_submitted`); abandoned attempts
  are never counted (D35). The average uses integer maths only, rounded half up:
  `floor((2 × sum + n) / (2n))` (D16). The readiness label and icon come from the exam config's
  readiness bands, as on the results screen, and the card says "Based on N simulation(s)".
- With no submitted simulation the card says "Take Simulation 1 to see your readiness" with a
  button to that simulation's Intro.
- Home also shows a Continue card, only while a simulation is in progress (minutes left from the
  clock, D29; answered of total; a progress bar with its value). Continue opens the exam directly.

## D42. Each submitted simulation keeps an immutable stored result

- Date: 2026-12-17. Status: Approved by the owner on 2026-12-17 (PROMPT 013 approval).
- Decision: When a simulation is submitted or auto-submitted, the service builds a result summary
  and saves it in the new column `attempts.result_json` (migration 0003) in the SAME transaction as
  the attempt and its outbox snapshot (D23). The summary holds: correct and total scored, the score
  in tenths, the readiness band, per-domain and per-subtopic correct/total (scored questions only),
  answered, unanswered and flagged counts, time used (capped at the limit), the time limit, whether
  time ran out, and one item per question in exam order (question id, domain, subtopic, the chosen
  and correct option index, correct or not, flagged). It never stores which questions are unscored
  or any question text.
- It is validated with zod (`attemptResultSchema`, version 1) on write and on read; its score must
  equal the attempt's `score_pct`, or the read fails with `summary_mismatch`.
- Immutable: a result is never overwritten. Saving an attempt again keeps its stored result, and a
  different result is refused (`attempt_locked`).
- Attempts submitted before migration 0003 have none. `getAttemptResult` computes it once, lazily,
  from the stored session and the current questions, checks it against the stored score
  (`score_mismatch` if the content changed) and saves it only if still empty. Abandoned and
  in-progress attempts never have a result.
- Reason: results, answer review, Exams and Home read one checked summary instead of re-scoring,
  and later content edits cannot change a past result.

## PROMPT 013 design differences (approved)

- Date: 2026-12-17. Status: All approved by the owner on 2026-12-17 (PROMPT 013 approval),
  including "Getting close", the Back to Exams button, the review list, Review plus Retake on
  completed rows, and "Take Simulation 1" opening Simulation 1. The items left out are scheduled
  in ROADMAP (M5 to M8 and v1.1). The Home upsell card for free users moves to M8, with the real
  paywall.
- Exam-specific text stays out of `src`: the results note's "80", "10" and "PTCB" come from the
  stored result and a new optional exam config key `examBodyShort` (PTCE: `PTCB`). The note drops
  its unscored sentence when an exam has no unscored questions. No scaled score is ever shown.
- Results (design/results): the header is "Simulation N results" with a close button; "Time ran
  out" shows with an icon; the readiness label is "Getting close" (as elsewhere in the app), not
  "Close"; the weakest domain keeps its highlight; "PTCE Blueprint" becomes "Provisional topics"
  while `blueprintVerified` is false. Omitted: "Practise this domain", the separate "See
  subtopic breakdown" link (tapping a domain opens it), the average time per question and
  "Retake wrong answers". Added: "Back to Exams".
- Subtopics: one screen lists every domain's subtopics, the tapped domain first; "Practise weakest
  subtopic" is omitted.
- Answer review: the list with filters (All, Incorrect, Unanswered, Flagged) is not in /design and
  uses existing components. Omitted from the detail: Add to flashcards, Report a problem and the
  source link. Previous and Next move within the current filter.
- Exams: a completed row shows Review and Retake buttons under its details (the design shows only
  Review, at the right). The in-progress card's progress bar uses an outline track on navy, with
  a new `ProgressBar` prop `valueColor`. New icon name `trending-up` (readiness "Getting close").
- Home: the readiness card has no per-domain mini bars; Question of the Day and Today's plan are
  out of scope (M5). Home had no upsell card before this prompt, so none was added (open
  question for the owner).

## D43. A changed answer needs a new question ID (content integrity)

- Date: 2026-12-17. Status: Approved by the owner on 2026-12-17 (PROMPT 013 approval). To be
  enforced in M7.
- Decision: Any edit that changes a question's options or its correct answer must use a new
  question ID. Only wording fixes to the stem or the explanation keep the same ID.
- Reason: stored results (D42) and answer review refer to questions by ID and option index. If
  a question kept its ID while its options or answer changed, a past review would show a different
  question from the one answered.
- M7 enforces this with a release-to-release check of the content bank, and adds a notice in
  answer review when a question changed after the attempt.

## D44. Keep the screen awake during a simulation

- Date: 2026-12-17. Status: Approved by the owner on 2026-12-17; built in PROMPT 014.
- Decision: `expo-keep-awake` keeps the screen on only while the exam screen shows an attempt in
  progress. It is released when the user leaves, submits, when time runs out (auto-submit), and on
  the results screen; no other screen keeps the screen awake. The timer still counts from the
  clock (D36), so if the screen does lock no time is lost.

## The exam picker has no step counter

- Date: 2026-12-17. Status: Owner decision, 2026-12-17 (PROMPT 014).
- Decision: The design's "Step 1 of 2" counter and step bar are not shown. After choosing an exam
  on first launch the app goes straight to Home.

## Maestro end-to-end tests move to M10

- Date: 2026-12-17. Status: Owner decision, 2026-12-17 (PROMPT 014).
- Decision: M4 closes with a full-journey Jest test instead of Maestro flows. Maestro end-to-end
  tests (D9) move to M10 (Hardening).

## The exam footer is measured on the device (PROMPT 014)

- Date: 2026-12-17. Status: Built in PROMPT 014 (owner's polish list); pending review.
- Decision: The footer measures its row and the real width of the words Previous, Next,
  Calculator and Review (hidden copies drawn with the same text styles, `onLayout`) and shows the
  fullest version that fits: everything; then Calculator and Review as icons only (their
  accessibility labels stay); then also no chevrons on Previous and Next (the words always stay).
  The rule is a pure function (`src/screens/exam/footerFit.ts`).
- Before the measurement arrives, the first render uses the PROMPT 012.2 calculated widths
  (labels from 390 pt, chevrons from 360 pt). At the default text size they agree with the
  measurement, so the footer does not visibly change; with a larger text size the measurement
  drops text at any width.

## "Weakest" marks one domain or none (PROMPT 014)

- Date: 2026-12-17. Status: Built in PROMPT 014 (owner's polish list); pending review.
- Decision: The results screen and the subtopic breakdown mark a domain "Weakest" only when exactly
  one domain has the strictly lowest percentage (compared as exact fractions). Two or more tied for
  lowest, or every domain equal, mark none. Domains with no scored questions are left out. Subtopic
  rows have no badge.

## Numbers in text use the body font with tabular figures (PROMPT 014)

- Date: 2026-12-17. Status: Built in PROMPT 014 (owner's polish list); pending review and the
  phone check.
- Decision: Text that mixes words and numbers uses the body font (Instrument Sans) with tabular
  figures (`fontVariant: ['tabular-nums']`, the `Text` prop `tabular`), never the monospace font:
  Settings trailing values (Version included), the results summary ("3 of 110 min"), domain and
  subtopic counts ("0 of 28"), the review footer ("1 of 90"), progress bar values and the
  in-progress "min left". Numbers alone may stay monospace: the exam timer, the review grid's
  cell numbers and the download percent.
- Instrument Sans (400 and 600) has the OpenType `tnum` feature, checked in the bundled font
  files; its default digits are proportional (advance widths 391 to 666 units), so the feature
  matters. Whether iOS applies it is checked on the phone (Jest cannot draw text).

## D45. Practice answers are logged; per-question stats are derived, not stored

- Date: 2026-12-18. Status: Approved by the owner on 2026-12-18; built in PROMPT 015.
- Decision: Migration 0004 adds `practice_answers` (additive, a new table only): one row per
  checked practice answer or Question of the Day answer, with the question ID, exam ID, selected
  option, correct or not, answered-at (UTC epoch ms) and source (`practice`, `qotd`, `retake` or
  `domain`). Rows are only added. Each answer and its outbox event (`practice.answer` v1, ids and
  numbers only, no question text) are written in one transaction (D23). The service decides
  correctness from the stored question, never from the screen.
- Per-question stats (times seen, times correct, last seen, last result) are a repository query
  over the log plus the stored results of submitted simulations (D42). Nothing new is stored.
  "Seen" means answered: unanswered simulation questions do not count. A simulation answer's time
  is its attempt's submit time; when a practice answer has the same time, the practice answer
  counts as the later one.
- Timing on the full development bank (90 questions) with 2,000 practice answers and 20 submitted
  simulations, sql.js in Jest on the development PC, median of 10 runs: stats 62 ms, building a set
  66 ms, the Question of the Day 10 ms. Not measured on a phone. If it gets slow with a large bank,
  a stats table can be added later as a cache, with its own additive migration.

## D46. Practice offers only accessible questions, in a seeded priority order

- Date: 2026-12-18. Status: Approved by the owner on 2026-12-18; built in PROMPT 015. Confirmed as built: only the
  questions of simulations in progress are left out; a question in a premium form the user cannot
  open is never offered to a free user (D25).
- Decision: A question can be practised when it is in at least one form the access policy lets
  the user start and in no form it refuses. So a question that is also in a premium form a free
  user cannot open is never offered. A question in no form counts only when the installed content
  is free (`content_versions.tier`). Questions of a simulation in progress are left out, so
  practice never shows the answer and explanation of a question in an open exam.
- Order: questions not seen in the last 7 days (or never) first, then questions last answered
  wrong, then the rest. Each group is shuffled with a seeded generator (FNV-1a hash and mulberry32
  in `src/engine/practice.ts`, no `Math.random`), and the seed is the hash of a new ID per set.
  There are no repeats within a set. The set is capped by the chosen size (5, 10 or 20; entry
  points use 10) and by the free questions left today.

## D47. Unfinished practice sets are not resumed

- Date: 2026-12-18. Status: Approved by the owner on 2026-12-18; built in PROMPT 015.
- Decision: Leaving a set before its summary asks first ("Leave practice?"; the iOS back swipe is
  off and Android back asks). Each checked answer is already saved and counted. The set itself is
  not saved, so it is not resumed: the next set starts from question 1 in a new order. Practice
  does not keep the screen awake (D44 stays exam-only).

## D48. The free daily practice limit

- Date: 2026-12-18. Status: Approved by the owner on 2026-12-18; built in PROMPT 015.
- Decision: Each checked practice answer (`practice`, `retake` or `domain`) counts once toward
  `freeTier.dailyPracticeQuestions` (10 for the PTCE) per exam per local day. Question of the Day
  answers do not count. The day runs from local midnight to the next one, worked out from the
  single clock (D29) at the time of each check. Answers stay stored in UTC, so a time-zone change
  only changes which local day they fall in. The access policy may answer `dailyPracticeLimit` (null
  means no limit, for premium in M8). Without that answer the configured free limit applies (deny
  by default).
- At the limit, the Practice tab shows "You've used today's 10 free questions" with the time to
  midnight and "See plans" (opens `/paywall`). A set is capped at what is left when it starts. If
  the limit runs out during a set (another set used it), the question being checked is finished
  (result and explanation shown), then the set ends with the same card. A check made after
  nothing is left is refused and nothing is saved.
- Risk (to revisit in M6 or M8): the count trusts the device clock. Moving the clock forward a
  day gives 10 more free questions. Server-side counting needs sync (M6) and real access (M8).

## D49. The Question of the Day

- Date: 2026-12-18. Status: Approved by the owner on 2026-12-18; built in PROMPT 015.
- Decision: One question per exam per local date, picked from the free, accessible questions
  (in a free form, or in no form with free content) by a stable hash of the exam ID and the date.
  So it is the same all day and changes at local midnight. The card is the
  first content card on Home after the Continue card. Tapping an option answers it. The result
  (icon and text) and the explanation then show in place, and the card says "Answered today" for
  the rest of the day. It is saved once per day with source `qotd` and never counts toward the
  free limit. The card is hidden when no question is eligible, and while today's question is part
  of a simulation in progress and not yet answered.

## PROMPT 015 design differences (approved by the owner on 2026-12-18)

Compared with `design/practice` and the Question of the Day card in `design/home`:

- Set sizes are 5, 10 and 20 (the prompt; the design shows 10, 20 and 30).
- The share of the exam and accuracy use tenths of a percent (D16): "35.0% of exam" and "78.0%"
  (the design shows "35%", "23.75%" and "78%"). A domain with no answers shows "–".
- The exam line reads "PTCE · Instant explanations" (sentence case). The countdown pill reuses
  Home's text ("23 days to your exam", not "23 days left").
- The Focus badge uses the bundled warning icon in the streak colour (the design's `priority_high`
  is not in the icon set). It follows the Weakest rule on practice accuracy: exactly one lowest,
  among at least two domains with answers.
- New, not in the design: the "x of 10 free questions left today" line in the Quick Drill card,
  and the limit card that replaces Quick Drill at the limit.
- No design exists for the domain screen, the question and feedback screen or the summary. They
  use the existing components and the answer review's layout (option captions "Your answer",
  "Correct answer", "Your answer, correct"; an Explanation card).
- Question of the Day: the options are a vertical list (the design has a 2 by 2 grid, which does
  not fit long options); there is no streak badge (streaks are not in this prompt); the card comes
  after the Continue card (which is not in the design). A `lightbulb` icon was added
  (`lightbulb-outline`).
- Entry points (not in the designs): an outline "Practise this domain" button at the bottom of
  each domain card on the subtopic screen; a "Practise weakest subtopic" button at the top of that
  screen; an outline "Retake wrong answers" button below the summary card on Results. It is in the
  scrolling content, not the footer, which already holds three buttons.

## D50. Practice-only questions and separate free practice content (content plan, M7)

- Date: 2026-12-18. Status: Approved by the owner on 2026-12-18; for the M7 content work.
- Decision: The real bank includes practice-only questions that are in no simulation form. The free
  bundled content keeps its free practice questions separate from the premium forms, so the strict
  rule of D46 (a question also in a premium form the user cannot open is never offered) does not
  leave free users with too few practice questions.

## D51. Flashcard content format

- Date: 2026-12-18. Status: Approved by the owner on 2026-12-18; built in PROMPT 016.
- Decision: A flashcard is validated by `flashcardSchema` (`src/config/schemas/flashcard.ts`, zod,
  strict):
  - `id`: a content ID with the exam prefix (D22, for example `PTCE-FC-MED-D001`);
  - `exam` and `domain` (slugs) and an optional `subtopic`;
  - `front` (at most 200 characters) and `back` (at most 500): the same limits as a question's
    flashcard fields;
  - an optional `hint` (at most 200);
  - `status`: `draft` or `approved`.
- Text that is empty or only spaces is refused. `validateFlashcardsForExam` checks the exam, the
  prefix, the domain, the subtopic (within that domain) and duplicate IDs. Messages name IDs only,
  never card text.
- Cards are stored in the `flashcards` table (migration 0005) with their place in the content
  (`position`), which sets the deck order and the free limit (D53).
- Development cards (`exams/ptce/dev/dev-flashcards.json`, 90 drafts) reach a build only through
  the `@dev-content` alias and the `__DEV__` guard (D33). The loader refuses any card that is not
  a draft. "Remove development content" deletes every draft card. Approved cards arrive with the
  reviewed bank (M7).
- Hints are stored but not shown yet: there is no design for them, and the development cards
  have none.

## D52. Flashcard scheduling: Leitner boxes from the review log (provisional)

- Date: 2026-12-18. Status: Approved by the owner on 2026-12-18, still provisional; built in
  PROMPT 016. The starting box is confirmed: a new card counts as box 1.
- Decision: Five boxes with intervals of 0, 1, 3, 7 and 14 days. "Again" puts a card in box 1,
  "Good" moves it up one box and "Easy" up two (at most box 5).
- A card never reviewed counts as box 1 before its first rating. So "Good" on a new card gives
  box 2 (due tomorrow) and "Easy" box 3. Otherwise "Good" on a new card would leave it in box 1,
  due again the same day. Confirmed by the owner on 2026-12-18.
- A card is due on the local date of its last review plus its box's interval. Box 1 is due the
  same day. Local dates come from the single clock (D29) and the user's calendar at read time.
  After a time-zone change, past reviews fall on the local dates of the new zone.
- Each review is one row in `flashcard_reviews` (card ID, exam, rating, `reviewed_at` in UTC,
  source `deck` or `my-cards`), written with its outbox event in one transaction (D23). Rows are
  only added. Boxes, due dates and states (New: never reviewed; Learning: boxes 1 to 3; Mastered:
  boxes 4 and 5) are derived from the log by the pure engine (`src/engine/leitner.ts`), never
  stored.
- A session offers at most 20 cards: due cards first (oldest due date first, then the longest
  since the last review, then deck order), then new cards in deck order. A card rated today is not
  offered again today unless it was rated "Again".
- Leaving mid-session asks first. Ratings already given stay saved, and the session is not resumed
  (as D47). Flashcards do not keep the screen awake.
- Measured (Jest on the development PC, sql.js): deriving 500 cards' state from 5,000 reviews takes
  8 ms in the engine. The deck list and a session build, with the SQLite reads, take about 120 to
  130 ms. Phone timing is not measured.

## D53. Free flashcard limit per domain deck

- Date: 2026-12-18. Status: Approved by the owner on 2026-12-18; built in PROMPT 016.
- Decision: Free users may study the first `freeTier.flashcardsPerDomain` cards (50 for the PTCE)
  of each domain deck, in content order. The number comes from the exam config and is never hard
  coded. The access policy may answer `flashcardsPerDomain` (null means all, for premium in M8).
  Without that answer the configured number applies (deny by default).
- The other cards are locked. The deck shows "10 more cards with Premium" and "See plans" (opens
  `/paywall`). Locked cards are never in a session, and the service refuses to rate them. The deck
  counts (new, learning, mastered, due) cover only the cards the user may study.
- My cards (D54) are outside the limit.

## D54. Personal flashcards ("Add to flashcards")

- Date: 2026-12-18. Status: Approved by the owner on 2026-12-18; built in PROMPT 016.
- Decision: Answer review (after a simulation is submitted) and practice feedback (after Check
  answer) offer "Add to flashcards". It makes a personal card linked to the question ID:
  - front: the stem;
  - back: the correct answer and the explanation ("No explanation available yet." if there is
    none).
- Only the link is stored (`personal_cards`: ID, exam, question ID, created at). The text is read
  from the installed question, so no question text is copied. If the question is no longer
  installed, the card is not shown. One card per question per exam: adding again changes nothing
  and the control says "Already in My cards". "Remove from My cards" deletes it. Adds and removals
  each write an outbox event with IDs only.
- Personal cards form the "My cards" deck, with the same study rules (D52) and outside the free
  limit (D53).
- A question can become a card only if practice may show it: accessible (D25) and not in the
  simulation in progress (D46). While a simulation is in progress, the control is hidden for its
  questions, and existing cards of its questions are left out of My cards. The card never says
  whether a question was scored.

## PROMPT 016 design differences (approved by the owner on 2026-12-18)

Compared with `design/flashcards` (the study screen; there is no deck list design):

- Three ratings (Again, Good, Easy: the prompt) instead of the design's two (Again, Got it).
  - Again: outline button with the replay icon.
  - Good: the yellow primary button with the check icon (the design's "Got it").
  - Easy: a navy secondary button with a `done-all` icon.
- No Undo button (not in the prompt; ratings are saved at once and the log is append-only).
- The study screen opens as its own screen over the tabs (like a practice set), with a close
  button and a leave confirmation. The design shows it inside the tab bar.
- Header: the deck name, then a yellow progress bar showing "3 of 20" as visible text (D28), then
  "Again: 1 · Good: 1 · Easy: 0". The design shows "Brand and Generic Names · 24 cards left" and
  two counts.
- Before the answer is shown, a "Show answer" button sits where the rating buttons go. Tapping
  the card also reveals it, and a second tap turns it back.
- The flip is a short horizontal turn (scale). It is skipped when Reduce Motion is on.
- Personal cards (long stems) use a smaller heading style than the design's display text.
  Personal cards show the answer, then the explanation.
- New, not in any design:
  - the deck list: a card per deck with name, card count, "New · Learning · Mastered", "x due
    today", a Study button and the locked line with See plans;
  - the session summary: cards studied and the count per rating;
  - the "Add to flashcards" control.
- New icons: `touch` (`touch-app`), `card-add` (`library-add`), `card-added`
  (`library-add-check`) and `done-all`.

## D55. Superseded question IDs carry user data over (content releases, M7)

- Date: 2026-12-18. Status: Approved by the owner on 2026-12-18; for the M7 content work.
- Decision: Each content release records the question IDs it supersedes (old ID → new ID). When
  the app installs the release, it moves personal cards (D54), and any other per-question user
  data that should carry over, to the new ID automatically. A corrected question never deletes a
  student's saved card.

## D56. Domain and subtopic mastery (provisional)

- Date: 2026-12-18. Status: Approved by the owner on 2026-12-18, still provisional; built in
  PROMPT 017.
- Decision: A domain's mastery is its accuracy over the last 30 local days: correct ÷ answered,
  shown as a whole percent (rounded half up, integer maths as D16). The window is today and the
  29 days before it, in the user's local days from the single clock and the injected calendar
  (D29). After a time-zone change, past answers fall on the local dates of the new zone.
- What counts: answered scored questions of submitted simulations (on the local day the
  simulation was submitted), and every practice answer: practice sets, retakes, domain sets and
  the Question of the Day. Unanswered questions do not count. Abandoned simulations and the one in
  progress never count.
- Unscored (pretest) questions never count, and nothing shown or returned by the progress service
  says which questions they were: only per-domain and per-subtopic counts leave the service. The
  unscored positions are read from the attempt's own stored session, not from the current form.
- Below 5 answers in the window, a domain shows "Not enough data" instead of a percent.
- Subtopics use the same rule. They are listed as "Provisional topics" (the subtopic list is not
  yet checked against the official outline).
- A practice answer to a question that is no longer installed has no domain, so it is left out of
  mastery (it still counts as activity).
- Nothing new is stored: mastery is derived from `attempts`, `practice_answers` and the stored
  results each time it is read.

## D57. The study streak (provisional)

- Date: 2026-12-18. Status: Approved by the owner on 2026-12-18, still provisional; built in
  PROMPT 017.
- Decision: The streak is the number of consecutive local days with any study activity, ending
  today, or ending yesterday when today has no activity yet. It is 0 when the last active day was
  before yesterday.
- Activity is: a practice answer of any source (the Question of the Day included), a flashcard
  review, or a submitted simulation (on the local day it was submitted). Opening the app, an
  abandoned simulation or one still in progress do not count.
- Local days come from the single clock and the injected calendar (D29). A day turns over at local
  midnight.
- Shown as "5-day streak" on the Progress header and activity card, and on Home's Question of the
  Day card from 1 day. Never stored; derived each time.

## PROMPT 017 design differences

Status: approved by the owner on 2026-12-18 (PROMPT 018 text): navy bars with "Weakest" in words,
the new Progress sections and screens, Home mini bars only on the readiness card. The PROMPT 017
deviations were approved too: field-level reads for Leitner and Progress (with the
impossible-values test), unscored positions read in SQLite, and `homeSummary`. "Avg pace" returns
in PROMPT 018 as a simulation-level average (D58).

Progress tab (`design/progress/code.html`):

- Header as designed ("PTCE Study Analytics", "Your Progress", the streak badge). With no streak,
  the badge is left out; the activity card says "No streak yet".
- Readiness card as on Home (D41, the same label, Target chip, percent and bar) plus "Based on
  your last N simulations".
- Stats row: "Questions done" (all time: simulations, practice and QOTD) and "To exam" ("23 days",
  "Today" or "No date"). The design's third stat, "Avg pace", is left out: it is not in the
  PROMPT 017 data list.
- New, not in the design: "Simulation scores", up to 10 bars (oldest to newest) built from Views
  with each score in text above its bar, inside the readiness card.
- Domain Mastery: as designed, the name and the value in text above a bar, and a "Weakest" chip
  with the warning icon on a highlighted row. All bars are navy: the design's yellow fill on the
  weaker domains is not used, so the value is never shown twice (D28). "Weakest" shows only when
  at least two domains have enough data and exactly one is lowest. Each row is a button with a
  chevron that opens the domain's topics; below the title, "Last 30 days: simulations and
  practice".
- New, not in the design:
  - the domain topics screen (`/progress/topics/DOMAIN`): back, the domain name, "Provisional
    topics" with each subtopic's value over a bar, and the provisional note;
  - the "Last 7 days" card: a bar per day (questions plus cards), "questions · cards" in text
    under each bar, the weekday ("Today" for today), and the streak badge;
  - the "Flashcards" card: New, Learning and Mastered totals.
- Empty states are hints inside each section with the info icon: "Take Simulation 1 to see your
  trend", "Answer 5 questions in a domain to see its mastery", "Answer a question or review a card
  to start your streak", "Flashcards come with your exam content."

Home (`design/home/code.html`):

- The four domain mini bars sit under "Based on your last N simulations" on the readiness card,
  as designed: the value in text, a small navy bar and the domain name (the design's yellow fill
  is not used). A domain under 5 answers says "Not enough data". They show only with the readiness
  card, that is after the first submitted simulation.
- The Question of the Day card shows the streak badge ("5-day streak") at the top right, next to
  "Answered today" once answered.

Flashcards (PROMPT 017, step 1):

- New, not in any design: "See cards" on the My cards deck, the My cards list (each card's front
  with Remove and a confirmation), and "Remove card" in a My cards study session (with a
  confirmation; the next card shows).

## D58. Avg pace on Progress (provisional)

- Date: 2026-12-18. Status: Approved by the owner on 2026-12-18 and in the reviewer's review of
  2026-12-19 (done after the merge), still provisional; built in PROMPT 018.
- Decision: Avg pace is total time used ÷ total questions answered over the last 3 submitted
  simulations, oldest to newest, skipping any with 0 answered (so the 3 counted all have answers).
  Abandoned and in-progress attempts never count. Time used is the stored result's `timeUsedMs`
  (submit time minus start time, never more than the limit). The value is whole seconds per
  question, rounded half up with integer maths (as D16), shown as "1 min 20 s", "48 s" or "2 min".
  "Not enough data" when no submitted simulation has answers.
- The exam pace is the exam's `minutes` ÷ `totalQuestions` from config, the same rounding: the PTCE
  dev config gives 73 s, "Exam pace: 1 min 13 s".
- When the average is more than the exam pace (in whole seconds), "Slower than exam pace" shows in
  words; there is no colour cue. At or under the exam pace nothing extra shows.
- Why: a simulation-level average (owner, PROMPT 018 text) reflects real exam pacing; per-question
  times are not stored. Total ÷ total weights each simulation by its answers, so a short attempt
  with few answers cannot swing it.
- Rules live in `src/engine/progress.ts` (`averagePaceSeconds`, `examPaceSeconds`,
  `PACE_SIMULATIONS = 3`).

## D59. Today's plan (F13, provisional)

Note (2026-12-19): the plan's place on Home and the wording of its Question of the Day line are now
set by D60.

- Date: 2026-12-18. Status: Approved by the owner on 2026-12-18 and in the reviewer's review of
  2026-12-19 (done after the merge), still provisional; built in PROMPT 018.
- Decision: a Home card with up to 4 items, derived each time Home opens from what is stored;
  nothing about the plan is saved, so its ticks reset at local midnight by themselves (D29). Items
  tick automatically; the card shows "x of y done" and a ring with the same share. No
  notifications.
- Items, in order, shown only when they apply:
  1. "Finish Simulation N": a simulation is in progress. Opens it. Never ticked: it disappears once
     submitted.
  2. "Take Simulation N": none in progress, one can be started (installed and allowed by the access
     policy), and none was submitted in the last 7 local days, today included (3 days when the exam
     is 14 days away or fewer, today counting as 0). The window is judged as it stood at the start
     of today (submissions before today), so a submission today ticks the item rather than hiding
     it. N is the lowest startable simulation not yet completed, otherwise the lowest startable.
     When one was submitted today, N names that simulation. Opens its Intro.
  3. "Practise N questions in {domain}": the focus domain is the weakest by D56 (lowest mastery
     among domains with enough data, even if only one has data; ties go to the larger exam weight,
     then config order). With no domain having enough data, the largest exam weight (the config's
     `scored` count; ties in config order). N is the policy's daily practice limit for free users
     (the config's `freeTier.dailyPracticeQuestions`, 10 for the PTCE); with no limit (full
     access) 20, or 30 when the exam is 14 days away or fewer. Done when N practice answers were
     checked today, any domain (the Question of the Day does not count, as for the free limit).
     Opens a practice set of that domain: the smallest offered size (5, 10, 20) that covers what
     is left today, 20 at most, or 10 once done.
  4. "Review your due flashcards (x)": shown when any card the user may study was due at the start
     of today (each card's box worked out from reviews before today). x is that count, capped at 20. Done when every one of them has been reviewed today, or 20 reviews were given today. A new
     card first rated Again today is due now but was not due at the start of today, so it does not
     show the item. Opens the Flashcards tab.
- Since items 1 and 2 never show together, the card shows at most 3 items today; the cap of 4
  stays as the rule.
- When today's Question of the Day is unanswered, a small line under the items points to it ("Answer
  today's Question of the Day above."); it is not an item.
- Exam date: none set: the plan plus a "Set your exam date" text button to Settings. Passed: "Your
  exam date has passed. Update it in Settings." and the plan continues (with the 7-day rule and
  20 questions, as for no date). Upcoming: "Based on your exam date" (design/home).
- A read that fails hides the card; the rest of Home still shows.
- Rules: `src/engine/todayPlan.ts` (pure, constants `PLAN_*`); facts: `flashcards.dueToday`,
  `progress.simulationDays` (the last 100 submissions are scanned for the latest day before
  today), `practice.dailyUsage`, Home's mastery read and the simulation catalog.

## PROMPT 018 design differences

Status: approved by the owner on 2026-12-18 and in the reviewer's review of 2026-12-19 (done after
the merge). The review also approved the D59 rule choices: a simulation submitted today ticks the
Take item; the focus-domain tie rules; the flashcard item based on cards due at the start of
today; the smallest practice set size that covers what is left; at most 3 items in practice. The
report's open question (where the plan card goes) was decided in D60.

Home (`design/home/code.html`, "Today's plan"):

- As designed: the small accent ring with its value in text in the middle, "Today's plan" and a
  count on the right, "Based on your exam date" under the title.
- Different: the ring and count are items done ("1 of 3 done", ring "33%") instead of questions
  ("12 of 25 questions"), following the PROMPT 018 text.
- New, not in the design: the item rows under a hairline divider (an open circle, or a green tick
  with "Done" in words, then the text and a chevron; each row opens where the item is done); the
  "Set your exam date" text button and the passed-date note in place of "Based on your exam date";
  the Question of the Day line.
- Placement: after the Question of the Day card and before the readiness card, as in the design.
  The design puts the plan above the Continue hero card; the Continue card stays first, as built
  in PROMPT 013.

Progress (`design/progress/code.html`):

- The design's third stat returns: value "1 min 20 s" (the design shows "66 sec"; the format is
  the PROMPT 018 text) with the label "Avg pace per question" (design: "Avg pace"), or "Not enough
  data".
- New: under the stats row, "Exam pace: 1 min 13 s", and "Slower than exam pace" when it applies.

Exam picker (`design/exam_picker/code.html`): the hint "We'll set a daily study goal for you."
returns after "N days away.", as designed.

Diagnostics (developer only, no design): a new row "JSON functions (json_each) and SQLite version"
with PASS or FAIL and the version ("SQLite 3.x.y").

## A11. No Docker on the development PC: database tests run only in CI

- Date: 2026-12-19. Status: Approved (owner, PROMPT 019).
- Decision: Docker is not installed on the development PC, so `supabase start`, `supabase link`
  and `supabase db push` are never run there. The migrations and the pgTAP tests run in a GitHub
  Actions job, on a database created for that run.
- Reason: The PC has 7.9 GB of RAM and already runs short during the app's own checks.
- Consequence: database work is "expected, not verified" in a report until the owner confirms the
  CI job is green.
- Change (owner, 2026-12-19, before PROMPT 020): `supabase link` and `supabase db push` are allowed on
  the development PC, for `examtwin-dev` only. They need no Docker. `supabase start` is still never run
  there. Hosted commands need `--remote`: without it, CLI 3 targets a local database.

## A12. Sync writes tables directly, protected by RLS

- Date: 2026-12-19. Status: Approved (owner, PROMPT 019).
- Decision: The app syncs by writing the tables directly, under Row Level Security, with client
  UUIDs so a repeated write is harmless (D4). Edge Functions are only for privileged jobs (for
  example entitlements and account deletion).
- Reason: Fewer moving parts; the rules are enforced by the database for every caller.

## A13. M6 sign-in: anonymous accounts plus an email one-time code

- Date: 2026-12-19. Status: Approved (owner, PROMPT 019).
- Decision: M6 builds anonymous accounts and linking an email with a 6-digit code (D3). Sign in with
  Apple and Google move to M8.

## A14. Auth emails: Supabase's default sender first, Resend before the beta

- Date: 2026-12-19. Status: Approved (owner, PROMPT 019).
- Decision: Development uses Supabase's built-in email sender. Resend replaces it before the beta
  (M11).
- Change (owner, 2026-12-21): Resend is set up now, not in M11. Free Supabase projects created since
  3 June 2026 cannot change the email templates with the built-in sender, and it sends only to team
  members, 2 emails an hour. The owner is arranging the domain; the email smoke test waits for it.
- Now (owner, PROMPT 022): `examtwin-dev` uses Resend's free test sender (onboarding@resend.dev), which
  sends only to the owner's own address. The owner set it up in the dashboard; no key is in the
  repository. A real domain and sender are required before the beta (M11).

## A15. The Supabase CLI is a development dependency

- Date: 2026-12-19. Status: Approved (owner, PROMPT 019).
- Decision: The Supabase CLI is added as a dev dependency with an exact version. The app's own
  Supabase packages are added in PROMPT 020.
- Reason: The same CLI version creates the project files here and runs the database tests in CI.

## A16. Supabase region: US East (N. Virginia)

- Date: 2026-12-19. Status: Approved (owner, PROMPT 019).
- Decision: The Supabase projects (D8) are created in US East (N. Virginia).

## D60. Home order: Continue first during a simulation, otherwise Today's plan

- Date: 2026-12-19. Status: Approved (owner, PROMPT 019); built in PROMPT 019, step 1.
- Decision: While a simulation is in progress the Continue card is first on Home. Otherwise
  Today's plan is at the top. The plan's Question of the Day line does not depend on where that
  card is: it is a link, "Answer today's Question of the Day", that scrolls to the card.

## D61. An old revision is ignored, not refused

- Date: 2026-12-19. Status: Approved in the PROMPT 019 review, with a condition for PROMPT 021: when
  an update is ignored (no row comes back), the app fetches the server copy and reconciles. It never
  assumes its own copy won.
- Decision: `attempts` and `profiles` carry a `revision`. An update is stored only when its revision
  is higher than the stored one. An older or equal one is ignored: no error, no change, and no row
  comes back.
- Reason: A phone resends a change when it never got the answer to the first try. That is normal and
  must not look like a failure, or the row would stay in the outbox and block it. The app can still
  tell the difference: an ignored update returns no row, and the app then reads the stored one.
- Consequence for D4: settings no longer use last-write-wins on `updated_at`. The highest revision
  wins, so a phone with a wrong clock cannot win. `created_at` and `updated_at` on these two tables
  are always set by the server.

## D62. Only finished simulations sync in v1

- Date: 2026-12-19. Status: Approved (owner, PROMPT 020); built in PROMPT 021.
- Decision: A simulation syncs once it is submitted, expired or abandoned. A running exam cannot be
  continued on another phone. PROMPT 021 adds an `ended_at` column for abandoned attempts (a new
  migration that only adds). The score stays inside `result`.
- Reason: Two phones answering the same timed exam would need rules nobody has asked for.

## D63. The server records when a log row arrived

- Date: 2026-12-19. Status: Approved (owner, PROMPT 020); built in PROMPT 021.
- Decision: `practice_answers` and `flashcard_reviews` get `received_at`, set by the server (default
  `now()`) and never by the app. A phone asks for rows by `received_at`, starting a few minutes before
  its last pull; ids remove the duplicates.
- Reason: Asking by answer time would miss answers that another phone gave offline and sent late.

## D66. The server records when it last stored every row

- Date: 2026-12-21. Status: Approved (owner, PROMPT 021). It replaces D63's `received_at`, for every
  table instead of two.
- Decision: `profiles`, `attempts`, `practice_answers`, `flashcard_reviews` and `personal_cards` have
  `changed_at`. A trigger sets it to the server's time on every insert and update and overwrites whatever
  the client sends. A phone asks for rows by (`user_id`, `changed_at`, `id`), which is indexed.
- Reason: One rule downloads new and changed rows of every table, and no phone's clock matters.
- An update ignored by its revision (D61) and a repeated send of the same row do not move `changed_at`.
- `profiles` has no new index: a user has one row, found by its primary key.
- For PROMPT 022: `now()` is when the server's transaction began, so a slow write can appear with a time
  a little in the past. Ask again from a few minutes before the last download; ids remove duplicates.
- `attempts.ended_at` comes with the same migration (D62). It is never before `started_at` and, like
  every other time from a phone, never more than one day ahead of the server.

## D67. How each outbox event reaches the server

- Date: 2026-12-21. Status: Approved. The mapping is the owner's (PROMPT 021). The points marked (detail)
  were chosen while building and approved in the review of PROMPT 021.1.

| Event                  | Server write                                              | The same event sent twice    |
| ---------------------- | --------------------------------------------------------- | ---------------------------- |
| `practice.answer`      | insert into `practice_answers` (also Question of the Day) | ignored, same id             |
| `flashcard.review`     | insert into `flashcard_reviews`                           | ignored, same id             |
| `personal_card.add`    | upsert into `personal_cards`, an existing row is kept     | ignored, same id             |
| `personal_card.remove` | sets `deleted_at` where it is still empty                 | changes nothing              |
| `attempt.snapshot`     | upsert into `attempts` with revision, result, `ended_at`  | ignored, same revision (D61) |
| `profile.update`       | update of `profiles` with revision                        | ignored, same revision (D61) |

- `profile.update` is new: choosing an exam or changing the exam date queues it in the same transaction,
  with the revision one higher. Saving the same choice again queues nothing.
- Only finished simulations are sent (D62). One in progress stays in the outbox and is not counted.
- A removal always wins: a card whose add arrives after its removal is stored as already removed, and
  the app never sends an empty `deleted_at` over an existing row.
- When a revision was ignored, the server row is read. Higher: it replaces the local copy, with no new
  event. Equal: the event counts as sent. Lower or missing: a refusal (D68).
- (detail) An exam chosen before this version has no event. It is queued once when the sync starts.
- (detail) A simulation is read when it is sent, not from the event, because the event has no result.
- (detail) `attempts.answers` keeps the app's own form: names in camelCase and times in epoch ms.
- (detail) A server copy that does not fit the local simulation, or names an exam this app does not
  have, is not taken over. The event counts as refused.

## D68. When sending fails

- Date: 2026-12-21. Status: Approved. The rules are the owner's (PROMPT 021). The points marked (detail)
  were approved in the review of PROMPT 021.1.
- No connection, or a server error (5xx): the sender stops and tries again after 30 seconds, doubling to
  30 minutes. Nothing is counted against an event, and the app is never blocked.
- A refusal that will not change (a constraint, Row Level Security, an invalid payload): that event is
  tried 3 times, then marked `failed`. It stays on the phone and is tried again later (D69). The rest of
  the queue continues.
- If a request with several rows is refused, its rows are sent one by one, so one bad row does not
  hold back the others.
- An event that changes while it is being sent stays pending and is sent again: `markSent` needs the
  revision that was sent.
- A table or column the server does not know (PGRST204, PGRST205, 42703, 42P01) means that its migration
  is not applied yet. It is handled like a server error, and Diagnostics says "Backup paused: server
  update pending" (PROMPT 021.1).
- (detail) 401, 404, 408 and 429 count as "try later", not as refusals.
- (detail) Coming back to the foreground tries again at once after "no connection", but still waits
  after a server error.
- PROMPT 023.3: these waiting times also decide when the sync connects after the app was opened offline.
  The account's own waiting time is not added on top, and connecting makes one request per try (no hidden
  retry in the library).

## D69. Failed changes are never stuck

- Date: 2026-12-21. Status: Approved (reviewer, PROMPT 021.1), the points marked (detail) included.
- Three refusals are one round, and the change is then marked `failed`. It gets a new round when the app
  comes to the foreground (or starts) 24 hours or more after its last try, or at once when the app version
  is another one than the version that gave up.
- After 7 rounds nothing is tried automatically any more. The change is kept.
- Settings > Account shows "Try again" next to "Some changes could not be backed up (n)". It makes every
  failed change pending and sends now.
- Diagnostics lists each failed change: type, error code, rounds and next retry time. No payload.
- Reason: some refusals pass by themselves. A time from a phone whose clock was ahead is accepted once
  that time has come, and a new app version may send a corrected row.
- (detail) After 7 rounds a new app version does not try again either; only "Try again" does.
- (detail) "Try again" starts the count from zero, so 7 new rounds are possible.
- (detail) A failed profile change that a newer choice has replaced is removed from the queue when the
  next round starts: the newer change holds the whole choice.
- (detail) If the phone's clock is set back, waiting times from the wrong date are ignored.
- (detail) Diagnostics lists at most 50 failed changes; the counts are always complete.
- App database migration 0007 only adds `outbox.failed_rounds` and `outbox.failed_version`. It is a new
  file because 0006 was already pushed and may be on a phone.

## D70. A guest who signs in to an existing account: "replace" only

- Date: 2026-12-21. Status: Approved (owner, PROMPT 022).
- Decision: When a guest with progress on this phone signs in to an existing account, v1 offers one
  choice: the account's progress replaces the guest's, after a clear warning.
- ~~A "merge" is planned for PROMPT 024. It needs an Edge Function (PROMPT 023 set them up): only the
  server may move the guest's rows to another account.~~
- **Amended by D81 (owner, 2026-12-27, PROMPT 024.1):** the merge is built on the phone, with no Edge
  Function and no server change. The phone sends the guest's rows to the account again, under new ids, as
  the account's own user: the server never moves rows between users. For a guest, the choice comes after the
  code is checked and replaces this warning. Email or unknown owners keep this warning, D79 and D77.

## D71. attempts.answers says which form it has

- Date: 2026-12-21. Status: Approved (owner, PROMPT 022, "Option A").
- Decision: `attempts.answers` becomes `{ "schemaVersion": 2, "items": [...] }`. A plain list, as PROMPT 021
  sent it, is read as version 1. An app that meets a version it does not know keeps its own copy and shows
  nothing broken.
- **Exception to "additive only", approved by the owner:** the migration replaces the check
  `attempts_answers_type_check` with a wider one that accepts both forms. It changes no data and only
  widens what is accepted. Everything else is still refused: no `items` list, a version that is not a
  whole number, or more than 262,144 bytes.

## D72. How the phone downloads and restores

- Date: 2026-12-21. Status: Approved (owner, 2026-12-23, PROMPT 023.2 decision B; reviewer, PROMPT 022).
  Points marked "(detail)" were chosen while building and are approved with the rest.
- One sync run sends what is waiting and then downloads. It downloads when the app comes to the
  foreground, after a send, and until the first full download has worked.
- Full: every row of the user, finished simulations only, 500 per page, ordered by `changed_at` and id.
  Incremental: rows changed since the last cursor, with 5 minutes of overlap. IDs remove duplicates.
- Every row passes a zod schema before it is saved. An invalid row is skipped and counted. A download never
  creates an outbox event.
- The profile: the higher revision wins. (detail) At the same revision the server's copy is taken, unless
  a choice made here still waits to be sent.
- A personal card: a removal always wins. (detail) If two phones made a card from the same question, both
  keep the older one and the other is removed on the server. Its reviews stay in the log.
- (detail) After an app update, a phone that had skipped rows downloads everything once more, because the
  new version may be able to read them.
- (detail) A downloaded simulation whose questions are not on the phone counts in the score history and
  activity, and joins the mastery per domain once its content is there. The server does not send which
  questions are unscored, so that is read from the installed content.
- After a reset, or as a new guest, the phone looks at the server's profile before it sends its own. A
  choice made on the phone then gets a revision above the server's (note (a) of PROMPT 021.1).
- (detail) "Reset local data" (development builds) keeps the account, so its progress is downloaded again.

## D73. Whose data the phone holds: signing in and out

- Date: 2026-12-21. Status: Approved (owner, 2026-12-23, PROMPT 023.2 decision B; reviewer, PROMPT 022, with
  D70), "(detail)" points included.
- The phone stores the user id its data belongs to. Nothing is sent or saved for another account.
- Signing in with a right code clears the user's data, keeps content and app settings, and downloads the
  account's. Signing out clears the same data, ends the session on this phone and starts a new guest.
- (detail) If the app is closed between the code and the clearing, the next start finds that the data
  belongs to another account and clears it before anything is sent.
- (detail) If a guest account is lost and the phone makes a new one, the progress is kept and sent again
  under new ids (note (b) of PROMPT 021.1). A review of a personal card gets that card's new id.
  Accepted (2026-12-21): reviews of a card that was removed before keep the old card id, because no new
  one exists. They still count in the history and nothing breaks.
- The sign-in never says whether an email has an account. Only a wrongly written address, no connection and
  too many requests are shown, because these are decided before the server looks for the account.
  Everything else gets the same sentence and the same 60 seconds.
- (detail) A simulation in progress is not backed up (D62), so Sign out says that it will be lost. In the
  warning before a sign-in it counts as a simulation.
- (detail) Signing out ends the session of this phone only. It also works without a connection.
- Closed in PROMPT 023 (owner decision A, 2026-12-21): "Save your progress with email" no longer says whether
  an email has an account either (D75).

## D74. Deleting an account

- Date: 2026-12-21. Status: Proposed (PROMPT 023). The spec and the owner's decision B set the main points;
  points marked "(detail)" were chosen while building.
- Settings > Account: "Delete account" for an email account, "Delete my data" for a guest. A build without a
  backend, or a phone that never reached the server, shows neither: there is nothing on a server to delete.
- The screen says what is deleted (the account, all progress saved online, this phone's progress) and what
  is not (a subscription, with the spec's sentence). The user types DELETE, exactly. No email code.
- The app first stores a row in `deletion_requests`, then calls the Edge Function `delete-account` with
  the user's session. The function takes the user from the checked token only and deletes the sign-in user
  with the admin API. ON DELETE CASCADE removes every row of the user, the request included.
- Success: the app clears this phone's user data (as Sign out does), ends the session, and starts again as
  a new guest. Content and app settings stay.
- The request is stored, but the function failed: "We couldn't finish deleting your account. It will be
  completed within 30 days, or tap Try again." The phone keeps its data and keeps backing it up, because the
  account still exists.
- The request could not be stored: "We couldn't reach the server, so your account has not been deleted.
  Check your connection and try again." Nothing changes (owner decision B).
- The owner looks for unfinished requests weekly (DEPLOYMENT.md). Automating that is an M10 item.
- (detail) The phone notes that it asked (`sync_account.deletion_requested_at`, app migration 0009). If the
  account is gone at a later start, without the phone having heard it, the data is cleared and never sent
  again as a new guest's (the rule of D73 for a lost guest would otherwise upload it all again).
- (detail) Reopening the screen after a failure goes straight to "Try again". Trying again when the account
  is already gone counts as success: the server answers "deleted" for a token whose user no longer exists.
- (detail) The sync stops while the account is being deleted, as in D73, and starts again if nothing was
  deleted.
- (detail) If the user leaves the screen while it runs and the account is deleted, the app still starts
  again as a new guest. The button cannot be pressed twice.
- Another phone signed in to the deleted account: decided by D77 (PROMPT 023.1). Its copy is never sent to
  a new guest.
- Reviewed on 2026-12-21 (PROMPT 023 review): changes required, done in PROMPT 023.1 (D77). The answers to
  the report's risks 2 to 6 are recorded under "PROMPT 023 review decisions" below.

## D77. A deleted or refused email account is never sent again

- Date: 2026-12-21. Status: Approved (reviewer, PROMPT 023 review, and owner's answer of 2026-12-21).
  Points marked "(detail)" were chosen while building.
- The lost-guest rule of D73 (the data is sent again under new ids) applies only when the lost account was
  a guest. The phone stores whether its data's owner is a guest (`sync_account.owner_is_guest`, app
  migration 0010). An unknown owner (data from before 0010, until the next sync fills it in) never counts as
  a guest.
- Accepted (owner decision C, 2026-12-23): a guest's progress from before migration 0010 is not sent again if
  that guest's session is lost before the sync has run once on the new version. The new guest starts without
  it, as after an email account.
- **Confirmed deletion:** the server says that the email account's user no longer exists (`user_not_found`).
  The phone clears its user data (content and app settings stay), starts a new guest and shows once: "This
  account was deleted. Your progress has been removed from this phone." Nothing of the old account is sent
  anywhere. Since D78 (PROMPT 023.2), only when the data came from the configured project.
- **Refused session, deletion not confirmed** (`refresh_token_not_found` or similar once the access token
  has expired): nothing is cleared and no guest is made. The phone is "signed out": the app works with all
  its data, nothing is sent or downloaded, and changes wait in the outbox. Settings > Account says "You were
  signed out. Sign in to keep backing up your progress." with:
  - "Sign in": the existing sign-in. The same account (the same email) gets no replace warning: the waiting
    changes are sent and the download goes on. Another account gets the warning of D70. Since D79
    (PROMPT 023.4) the same account means the same user ID: if the email now belongs to another user ID,
    the warning of D79 comes after the code was checked, before anything changes.
  - "Start fresh as a guest": after "This removes this phone's progress. Anything not backed up will be
    lost.", the data is cleared and a new guest starts.
- No connection, or a sign-in server that is unavailable: nothing changes, as before.
- Why the split: Supabase answers a refresh for a deleted user with `refresh_token_not_found`, the same as
  for a session that ended for another reason (checked in the auth server's source, 2026-12-21, and live on examtwin-dev by the owner, 2026-12-23). Only while
  the access token is still valid can the server say `user_not_found`.
- So a deletion can be confirmed only while the access token is valid (up to an hour after its last
  refresh). A phone opened later shows "signed out" instead, with nothing cleared and nothing lost.
- (detail) When it is asked: at start-up for a stored email session, and each time the app comes to the
  foreground, at most once a minute (`GET /auth/v1/user` with the session's own token). supabase-js
  2.120.1 keeps a session whose refresh failed until the access token really expires, so this is when the
  answer can be had. A refusal found later is "not confirmed".
- (detail) The signed-out state is stored on the phone (encrypted, with the account's email, so that the same
  account can be recognised), so a restart makes no guest. It goes when the user signs in or starts fresh.
- (detail) A server error (HTTP 500) on refresh makes supabase-js drop the session once the token has
  expired. The phone then shows "signed out" too, although the account may be fine: nothing is cleared,
  sent or lost, and signing in again with the same email goes on where it was. A 502, 503 or 504 and no
  connection keep the session.
- (detail) Start fresh ends the session first and then clears. If ending it fails, nothing has changed and
  it says "Couldn't start fresh. Nothing on this phone was changed. Please try again." (owner decision A,
  PROMPT 023.2) If clearing fails afterwards, the new guest's first sync
  clears the data, because it belongs to an email account.
- (detail) The title of the Start fresh confirmation ("Start fresh as a guest?"), its buttons ("Start
  fresh", "Cancel") and the notice's "OK" were chosen while building. The notice shows on the exam picker,
  where the app opens after the clearing, and on Home until it is dismissed. No design exists for these.
  Approved by the owner, with the notice's places (decision A, 2026-12-23).

## D78. A deletion clears only data of the configured project

- Date: 2026-12-23. Status: Approved (reviewer, PROMPT 023.1 review, built in PROMPT 023.2). The two
  "(detail)" points: approved (reviewer, PROMPT 023.2 review), the second as narrowed in PROMPT 023.3.
- The phone stores which Supabase project its data belongs to, with the sync account
  (`sync_account.project`, app migration 0011). It is the host of the configured URL, for a hosted project
  "<project ref>.supabase.co". No key is stored or compared.
- It is written only after the configured project has answered as that user: when the sync has a working
  connection for the user (a profile request with the user's own session succeeded), for guests and email
  accounts. A stored project is never changed. Rows from before 0011 stay unknown until then.
- A confirmed deletion (`user_not_found`, D77) clears the phone only when the stored project is the
  configured one and the data's owner is the deleted user.
- A different or unknown project: nothing is cleared, no guest is made, nothing is sent, and the account is
  "signed out" (D77), until the user signs in again or starts fresh.
- (detail) Then the session leaves the phone, so the next start shows "signed out" again without asking the
  server. The progress stays.
- (detail) Signing in again after such a deletion shows the replace warning of D70, even for the same
  email: in another project the same email can be another user, whose sign-in would replace this phone's
  data.
- The replace warning is not shown for an ordinary refusal and the same account (D77), whether the
  project is stored or not known (a row from before 0011). Only a deletion kept by this rule warns
  (PROMPT 023.3).
- M11 (reviewer, 2026-12-23): settle the production Supabase URL before launch, because this rule compares
  its host.
  - Correction (PROMPT 023.4): a new production URL is a permanent mismatch for existing phones, not an
    unknown project until the next sync. A stored project is never changed, so those phones keep the old
    host. A confirmed deletion then never clears them: they show "signed out" instead. The earlier sentence
    ("unknown until the sync has run once") was wrong. Settle the URL before launch.
- The D73 rule for a lost guest is unchanged: a guest is never "deleted", so this rule never applies to it.

## D79. Signing in never replaces progress without the user agreeing

- Date: 2026-12-23. Status: the rule and the design: reviewer (PROMPT 023.3 review) and PROMPT 023.4. The
  warning's words: approved by the owner (PROMPT 023.4). Points marked "(detail)" were chosen while building.
- **The rule:** signing in never clears or replaces this phone's study rows or waiting changes for a
  different user ID unless the user agreed to a replace warning during that sign-in. An email match alone
  never counts as the same account.
- **The bug it fixes:** after a refused session (D77), Sign in with the phone's own email showed no warning,
  and the code was checked with the phone's own Supabase client, so the new session became the phone's at
  once. If that email now belonged to another user ID, every study row and waiting change was cleared without
  asking. Nothing was sent to the other user.
  - How it was found: the reviewer asked about it in the PROMPT 023.3 review. A temporary test (not
    committed; output in `.logs/question-0233-review.log`) showed it in all three cases: (a) the same project,
    the account deleted and made again; (b) a stored project different from the configured one; (c) a project
    not known. Each time: no warning, the rows and waiting changes cleared, nothing uploaded.
  - It came with D77 (PROMPT 023.1). Not seen on a phone.
- **How:** the code is checked with a temporary Supabase client. It saves nothing on the phone (its own
  storage key, no saved session, no refresh), and the sync cannot use it. Its user ID is compared with the
  owner of this phone's data (the signed-in user, or the user whose session ended).
  - The same user ID: the session is adopted. No warning, rows kept, waiting changes sent (D77).
  - A different user ID, the phone holds progress (study rows, or waiting or refused changes; unknown counts
    as yes), and the user has not agreed to a replace warning in this sign-in: nothing is cleared, nothing is
    sent, and the warning shows. Title "This is a different account". Text "This email now belongs to a
    different ExamTwin account. If you continue, the progress on this phone will be removed and replaced with
    that account's progress." Buttons as on the D70 warning: "Sign in and replace" and "Cancel".
    - Sign in and replace: the session is adopted and the phone's data replaced, without a second code.
    - Cancel: only the new session ends. The phone stays as it was, the D77 "signed out" state and the
      waiting changes included.
  - A different user ID and nothing to lose, or the user agreed to the D70 warning before the code: the
    session is adopted and the data replaced, as before.
- The session is kept only in memory while the warning is open, and never logged. Leaving the screen or
  closing the app ends it: the phone stays as it was.
- (detail) If adopting fails (no connection, or the server refuses), nothing changes and the warning stays,
  with the reason under its text. The code is used up, so "Sign in and replace" can be tried again without
  a new one. Leaving the screen while it runs, and it fails: that counts as Cancel.
- (detail) The reason line on the warning has no design: it is the code step's error text, under the message.
- (detail) While the warning is open the phone's sync is paused, a guest's too. It goes on after Cancel.
- (detail) Adopting needs a connection: supabase-js asks the server for the user before it saves the session.
  If the warning stays open longer than the access token lasts (an hour), it refreshes the token first, and
  without a connection that refresh retries for up to about 30 s of real time before it fails. Seen in a
  test with 1-second sessions; not checked on a phone.

## D82. Report a problem with a question

- Date: 2026-12-28. Status: Approved (owner, PROMPT 024.2: decisions 11 to 14; the part 1 design and
  recommendations a to h, with changes A to D). PRD F7. Points marked "(detail)" were chosen while building.
- **Where (decision 11):** the design's "⚑ Report a problem" link, under the explanation in answer review, in
  practice after Check answer, and on the Question of the Day once answered. Never during a simulation: the
  exam screen has no link, and a question in the simulation in progress has none anywhere.
- **The form (decision b, new UI outside /design):** a full screen. "Report a problem"; "What's wrong with
  this question?"; the reasons Wrong answer, Unclear, Typo, Other (decision 12), as a radio group; "Add a
  comment (optional)", up to 500 characters with a counter; "Please don't include personal information.";
  Send report (off until a reason is chosen) and Cancel. Wording approved (decision c).
- **After sending:** back on the question, the link reads "Issue flagged — thank you" (the design's) until the
  user leaves the question; with no connection it adds "It will be sent when you're back online." The same
  question may be reported again (decision h).
- **What is sent (decision 12):** the question, its exam, the reason, the comment and the question's version
  (`content_version`, decision d). Never the option chosen.
- **The limit (decisions 12 and a):** at most 20 reports in any 24 hours per user. The phone counts its own
  first: "You've sent 20 reports in the last 24 hours. Please try again later." (change D), and Send stays off.
  The server counts again, whatever the app says.
  - (A) The server refuses the 21st with SQLSTATE `PT400` and the fixed message `question_report_limit`, which
    PostgREST answers with HTTP 400. Only that code with that message is the limit. A report refused for it
    waits 30 minutes, again and again, until the server takes it (decision g): never counted as a failure, never
    "failed", and no other change waits for it.
  - Anything else the server refuses is handled like any other refused change (D69).
- **The table (`public.question_reports`):**
  - The app may only add a report: an insert of `id, exam_id, question_id, reason, comment, content_version`.
    It has no right to read, change or delete one.
  - (B) Plain inserts that return no row. A report the server already has is refused with `23505`, which the
    app takes as stored. `ON CONFLICT` would need the read right.
  - The server sets `user_id` (from the token), `created_at` and `resolved_at`. A per-user lock stops
    requests sent at once from passing the limit together. Only the owner resolves a report (`resolved_at`),
    and nothing else of it can change.
- **Accounts (decisions 13, e, f; change C):**
  - Deleting an account deletes its reports (`on delete cascade`).
  - Reports not yet sent move with the data to another account ("Add my progress", D81, and a lost guest,
    D73), each with a new id: the old one may already be stored under the old guest, which is then deleted.
    They are not among the merged rows that D81's rule A waits for.
  - Sign out, Delete account, "Don't add it" and "Sign in and replace" clear them with the phone's other data,
    and they are counted in the changes not backed up.
  - A guest's reports already sent are deleted with that guest (accepted, decision e).
- **Keeping (decision 14):** resolved reports are deleted after 12 months, by an M10 job. Until then the owner
  reads and resolves them each week (DEPLOYMENT.md).
- **Privacy:** the comment is the only text a user writes that is sent. It never appears in Diagnostics, logs
  or crash reports; the phone keeps it in the outbox until sent, and sent events go after 30 days (D76).
- (detail) Saving is a single local write, so the form shows no spinner.
- (detail) The link's screen-reader hint: "Opens a form to report a problem with this question".
- (detail) The limit counts every report made on this phone in the last 24 hours, sent or not.
- (detail) Only reports not yet sent move to another account, the failed ones too; they wait again from zero.

## D81. A guest who signs in to an existing account may add this phone's progress to it

- Date: 2026-12-27. Status: Approved (owner, PROMPT 024.1: design items 1 to 6, 9 and 15 as recommended; 7
  and 10 with changes A and B; 8 as an M10 item). Amends D70. Points marked "(detail)" were chosen while
  building; the owner approved them in PROMPT 024.1.1.
- **When:** a guest (`sync_account.owner_is_guest = 1`, no deletion requested) with study rows on the phone
  enters a right code for another user. The code is checked first (D79's checking client); nothing changes yet.
  - Title "Add this phone's progress to your account?". Text "This phone has guest progress: {counts}. Your
    account's own progress is safe either way." With a simulation running: "Your simulation in progress will
    continue in your account." Above the buttons: "If you don't add it, this phone's guest progress will be
    deleted." Buttons "Add my progress", "Don't add it", "Cancel". Zero counts are left out; one and many are
    written right.
  - After: "Restored: ..." (the account's own rows) and "Added from this phone: {counts}".
  - Email or unknown owners, and a guest whose deletion is under way, keep D70, D79 and D77.
- **Add my progress:**
  1. (C) Every card of the account is read through the checking client, page by page (500 per page, the
     download's order). If a page cannot be read, nothing changes and the question stays ("no connection").
  2. A mark is written before the session changes (app migration 0012): `sync_account.merge_into` (the
     account's id) and `merge_cards` (the guest's cards the account already has, guest card id to account card
     id).
  3. The account's session is adopted.
  4. One SQLite transaction moves the data: a guest card for a question the account has a card for is dropped
     and its reviews move to the account's card; every other guest row gets a new id and is queued again, as for
     a new guest (D73); the owner becomes the account and the mark is cleared. A running simulation keeps its id
     and continues in the account.
  5. The exam choice and date: the account's win. The guest's are used only if the account has none, with a
     revision above the server's (`sync_account.profile_from_account`, settled at the first look at the
     account's profile).
  6. The usual sync sends the rows and downloads the account's. Rows still waiting to be sent stay through
     the download.
- **If the app closes:** before the session changed, the next start (still the guest) drops the mark and
  keeps everything. After it changed and before the data moved, the next start, now the account, finds the
  mark and moves the data instead of clearing it. A mark is used only for the guest it was written for, and
  only by the account it names.
- **Deleting the old guest:**
  - (A) After "Add my progress", only once the server has confirmed every merged row (every one of their
    outbox events is sent). If one is refused for good (failed), the app closes first, the token has expired
    or the deletion fails, the guest stays, for the M10 clean-up. It is tried once.
  - After "Don't add it", only once the replacement on the phone has finished. If it did not, the guest stays.
  - (B) Through `delete-account` with the guest's own access token, kept in memory only from the question on,
    never stored or logged. Before the call the app checks that the token's user id equals the recorded guest
    id and differs from the account's id (and from the user signed in now). If any check fails, nothing is
    sent. The call never runs the code that clears the phone or signs the user out, and does not use the app's
    Supabase client, so it can carry no other token.
- **Question of the Day (D):** neither the phone nor the server has a unique rule on answers (only the id).
  If the guest and the account both answered today's question, both answers are kept and sent; the merge
  cannot fail or repeat because of it. Home shows the first answer of the day, and no other can be given.
  Both count in accuracy and in the days of the streak, as with two phones today.
- Accepted: today's guest answers count toward the free daily limit (design item 9).
- **A guest with nothing to lose (PROMPT 024.1.1, owner):** an exam choice or exam date alone is not
  progress. A guest with no study rows signs in with no question and no warning: the merge runs with nothing
  to move but the exam choice (the account's wins; the guest's only if the account has none, decision 3), and
  the old guest is then deleted under rules A and B. A guest never sees the D79 text "This email now belongs
  to a different ExamTwin account": it is only for an email account's data whose session ended, or an unknown
  owner's. Every state that reached D79 for a guest before this fix:
  - Waiting or refused changes without study rows: an exam choice (`profile.update`, kept by the merge);
    a card added and removed (its `personal_card.add` and `.remove`: the card is no longer on the phone);
    a simulation's change after its simulation was removed (only "reload content" in development builds does
    that, and the change could not be sent anyway). Nothing can be lost: no warning.
  - A guest whose deletion was asked for (D74, "requested"): the user chose to delete that data. Signing in
    replaces it, never adds it, with no warning, and the guest is deleted under A and B.
  - Data that cannot be read (the database fails): it cannot be told whether progress would be lost. Nothing
    is cleared or sent, the new session is ended, and the guest stays signed in. It says (owner approved,
    PROMPT 024.1.2): "We couldn't check this phone's progress, so nothing was changed. Close the app, open it
    again, and try once more." Only this case uses it; every other error keeps its text.
  - A guest's token that could not be kept: the question shows as usual; the old guest then stays for M10.
  - Before the fix, a guest whose exam choice was already sent signed in with no warning, but the replacement
    dropped the guest's exam even when the account had none, and the old guest was never deleted.
- (detail) Two cards of the account for one question: the oldest is the one kept, as when downloading (D72).
- (detail) The running simulation's waiting event is not one of the merged rows that (A) waits for: the guest's
  copy on the server never had it.
- (detail) "Restored" is the phone's total after the download less what was added from it.
- (detail) No new design screen: the question is a card like D79's warning, with the approved words.

## D80. Two domutils advisories accepted in the dependency audit, until 2027-03-31

- Date: 2026-12-24. Status: Approved (owner, option 5 of PROMPT 023.5). Review before beta (M11).
- Decision: CI's dependency audit (`npm audit --omit=dev --json`, through `scripts/audit-check.cjs`)
  accepts exactly GHSA-42h4-gpjh-8xhf and GHSA-67qx-9g9r-35qr, only in domutils, until 2027-03-31 (UTC).
  It fails on any other high or critical finding, on every run after that date, and when the audit errors,
  gives no result or cannot be read. It prints the reason and the expiry on every run. Moderate findings
  stay accepted, as before.
- Why the risk is not ExamTwin's: domutils 3.2.2 comes only through css-select 5.2.2, which only the CSS
  module of react-native-svg 15.16.0 (`react-native-svg/css`) imports. ExamTwin imports only `Svg` and
  `Circle` (`src/components/ProgressRing.tsx`), parses no SVG or CSS text, and takes none from outside.
  Even `SvgCss` gives css-select its own adapter, so domutils' functions never run on SVG data.
- Proof (PROMPT 023.5, 2026-12-24): the iOS and Android production bundles (`expo export`, Hermes) were
  exported outside the project. Their source maps list no file of css-select, css-what, domutils, css-tree
  or react-native-svg's CSS module, while react-native-svg (111 and 112 files) and ProgressRing are
  listed. Text found only in css-select, css-what and domutils is absent from both bytecode files; text of
  react-native-svg is present. The folder was deleted afterwards.
- Guard: `test/lint/svgBoundary.test.ts` fails if src imports `react-native-svg/css` or any other
  react-native-svg subpath, uses SvgCss, SvgXml, SvgUri, LocalSvg or the like, or imports an .svg file. Its
  message points here.
- Why not something else: no react-native-svg release uses a fixed css-select (15.16.2, the latest, still
  needs css-select 5). Forcing css-select 7, css-what 8 and domutils 4 by an npm override would be untested
  major versions, ESM-only, under the version Expo SDK 58 pins. Never `npm audit fix --force`.
- Review before beta (M11), or sooner if react-native-svg moves to css-select 7, or if the app ever needs
  to parse SVG or CSS text. On expiry the job fails until the exception is removed or renewed.

## PROMPT 023 review decisions (reviewer, 2026-12-21)

- The service_role key's retirement (early 2027): moving the functions to the new secret keys is an M10
  item.
- verify_jwt with asymmetric signing keys is not confirmed in Supabase's documentation: the function's own
  token check (`auth.getUser`) is what is relied on.
- A stored deletion request cannot be cancelled: accepted.
- D76: both "(detail)" choices approved: the newest sent event is kept, and a sent card removal is kept
  while an add of the same card waits.
- D72 and D73: their "(detail)" points are approved. D73's lost-guest point is narrowed by D77.
- The progressService performance guard is raised from 1,000 to 3,000 ms (TESTING.md).

## PROMPT 023.2 owner decisions (2026-12-23)

- A: the wording and places chosen in PROMPT 023.1 are approved: "Start fresh as a guest?", "Start fresh",
  "Cancel", the notice's "OK", and the notice on the exam picker and Home. The Start fresh failure says
  "Couldn't start fresh. Nothing on this phone was changed. Please try again."
- B: the owner approved D72, D73 and D76 personally.
- C: a guest's progress from before migration 0010 is not sent again if that guest's session is lost
  (D77). Accepted.

## D75. "Save your progress with email" says the same for every address

- Date: 2026-12-21. Status: Approved (owner decision A, PROMPT 023).
- The code step always opens with the same text and the same 60-second wait: "If this email can be used,
  we've sent a code. No code? Check the address. If you already have an account, use Sign in to an existing
  account." Only a wrongly written address, no connection and too many requests show an error, as in D73.
- Accepted trade-off: a person whose email already has an account waits for a code that never comes. The
  text points them to signing in.

## D76. Sent outbox events are deleted after 30 days

- Date: 2026-12-21. Status: Approved (owner, PROMPT 022 review, and with its "(detail)" points on 2026-12-23,
  PROMPT 023.2 decision B). The reviewer approved the "(detail)" points too (PROMPT 023 review).
- At start-up, at most once a day, the phone deletes outbox events that were sent more than 30 days ago.
  Waiting and failed events are never deleted, and no study data is touched.
- (detail) The newest sent event is kept, whatever its age, so that "Backed up" still has a time.
- (detail) A sent card removal is kept while an add of the same card still waits, so that the order of the
  two stays right on the server.
- (detail) The time of the last clean-up is stored in `sync_account.outbox_cleaned_at` (app migration 0009). A
  time in the future, after the phone's clock was changed, does not block the next clean-up.

## A19. Edge Functions on Deno, tested in CI only

- Date: 2026-12-21. Status: Approved (owner, PROMPT 023: "Deno and its test tools in CI are approved").
- The functions live in `supabase/functions` and import `npm:@supabase/supabase-js` at the app's exact
  version (a Jest test compares them). Deno is not installed on the PC: CI type-checks the functions and runs
  their tests (Deno 2.9.9, `denoland/setup-deno@v2`). Jest checks the files for keys and for reading the
  request body.
- The owner deploys them with `--use-api`, which needs no Docker (A11).

## A18. New packages need the owner's approval first

- Date: 2026-12-21. Status: Approved (reviewer and owner, PROMPT 021.1).
- `expo-localization` was added in PROMPT 021.1 without asking first. It was approved after the fact: it
  reads the phone's locale and its 12/24-hour setting.
- From now on, a new package is proposed with its reason and added only after the owner approves it.

## A17. expo-crypto and aes-js for the encrypted session

- Date: 2026-12-19. Status: Approved (owner, PROMPT 020).
- Decision: The sign-in session is encrypted on the phone with `aes-js`, using a key made by
  `expo-crypto` and kept in the phone's secure storage.
- Reason: A session is larger than the secure storage should hold, so only its key goes there.

## D64. How the sign-in session is stored on the phone

- Date: 2026-12-19. Status: Approved (owner, 2026-12-21); built in PROMPT 020.
- Decision: The session is encrypted with AES-256 (CTR mode) and kept in AsyncStorage. Its random
  256-bit key is made once by `expo-crypto` and kept in SecureStore, readable after the first unlock
  and on this phone only. Every write uses a new random starting value (IV), stored next to the data.
- Data that cannot be decrypted (for example after a backup was restored on another phone) counts as
  "no session" and is removed. If the phone's storage itself cannot be read, nothing is removed and no
  new guest is made: the app tries again later.
- Limit: CTR mode hides the session but does not detect a change to the stored bytes. A changed
  session is either unreadable or refused by the server, so this is accepted.

## D65. The app refuses a server key

- Date: 2026-12-19. Status: Approved (owner, 2026-12-21); built in PROMPT 020.
- Decision: If the configured key is a secret key (`sb_secret_`), an older token whose role is anything
  but `anon`, or a token whose role cannot be read, the backend stays off and Diagnostics shows
  "Server key detected: remove it". A missing address or key also turns it off, and the app works fully
  offline. The address must start with `https://`.
- Reason: A server key skips Row Level Security. The check stops its use, but a key that was in `.env`
  while the app was bundled is already in that bundle: replace it in the dashboard as well.
- M11 (owner, 2026-12-21): a release build must fail if any `EXPO_PUBLIC_` value looks like a server key.

## PROMPT 020 choices and design differences (approved with PROMPT 020)

- /design has no account screen and no text field. Settings gets an Account section in the existing
  row style, and a new field (`AccountField`) uses the existing tokens. While an email is being added,
  that card takes the place of the other settings, like the confirmations do.
- A failed guest sign-in is tried again when the app returns to the foreground, after 30 seconds at
  first and doubling up to 30 minutes. There is no timer while the app stays open.
- The first `profiles` row is added only if the server has none. An existing row is never changed.
- If the server refuses a stored session (for example, the account was deleted), the next try makes a
  new guest. Study data on the phone is not touched.
- The server gives the same answer for a wrong code and an expired one. The app says "expired" when the
  code is more than an hour old by the phone's clock, and "not right" otherwise.
- "Your progress is backed up" is the approved wording, but study data is first sent in PROMPT 021. Kept
  (owner, 2026-12-21): nothing ships to users before that.

## PROMPT 020.1 choices and design differences (approved with PROMPT 020.1, 2026-12-21)

- New messages, in the existing styles and never blocking:
  - Results, when exam changes were still unsaved as the simulation ended (D37's banner): "Your last
    changes could not be saved before the simulation ended. They are not in these results."
  - Settings > Account, while the profile row cannot be saved on the server: "Your exam choice is saved on
    this phone but not online yet. The app will try again." Being offline does not show it.
- Moved, because they could be scrolled out of sight: the failed-save messages in practice and flashcard
  study now sit above the buttons, and the one in My cards above the list.
- Diagnostics has its own connection, and raw `db.get(sql...)` is forbidden in `src` (ARCHITECTURE.md).

## PROMPT 021 choices and design differences (approved with PROMPT 021.1, 2026-12-21)

- One line under the account status, with the words approved in PROMPT 021.1: "Backed up just now",
  "Backed up today at 10:15 PM", "Backed up yesterday at 10:15 PM", "Backed up on Dec 20 at 10:15 PM".
- "Just now" means less than a minute ago. Time and date follow the phone's locale and its 12/24-hour
  setting. A date in another year also shows the year.
- New dependency `expo-localization` (PROMPT 021.1): JavaScript knows the locale but not the phone's own
  12/24-hour switch. It is part of Expo Go.
- One change is written "1 change waiting to back up".
- Which line is shown first: waiting or paused, then failed, then backed up. So failed changes are only
  mentioned once nothing else waits. Without a backend, or before anything was sent, there is no line.
- Guests read "You're using a guest account. Add your email to keep your progress if you change or lose
  your phone." (PROMPT 021.1). A build without a backend has no account and no email button, so it
  keeps "Guest: your progress is saved on this phone only", which is true there.
- App database migration 0006 was needed: without a stored revision the outbox cannot tell that an event
  changed while it was being sent, and the profile and attempt revisions had nowhere to live.
