# Roadmap

Milestones for the first release (Pharmacy app, PTCE). Work proceeds one numbered prompt at a time;
never start the next milestone early. Current status is in DEVELOPMENT_STATUS.md.

| #   | Milestone                                   | Scope                                                               |
| --- | ------------------------------------------- | ------------------------------------------------------------------- |
| M0  | Foundations                                 | Repo, tooling, CI, docs                                             |
| M1  | Domain and exam engine                      | Config schemas, exam builder, timer, scoring                        |
| M2  | Local data layer                            | Drizzle, repositories, outbox                                       |
| M3  | Design system and app shell                 | Components from `design/`, navigation, tabs                         |
| M4  | Exam experience                             | Picker, intro, question, review grid, results, answer review        |
| M5  | Study features                              | Practice, subtopics, flashcards, daily question, progress           |
| M6  | Backend and accounts                        | Supabase, RLS, sign-in, sync, account deletion                      |
| M7  | Content pipeline and gated premium delivery | Scripts, bank export, signed-URL delivery                           |
| M8  | Payments                                    | Stores, RevenueCat, paywall                                         |
| M9  | Website                                     | Legal, support, delete account, redeem                              |
| M10 | Hardening                                   | Threat model, security, E2E, accessibility, performance, monitoring |
| M11 | Staging and beta                            |                                                                     |
| M12 | Production readiness and launch             |                                                                     |
| M13 | Operations                                  |                                                                     |

Note: M0 lists CI, but CI workflows are not part of PROMPT 001 and come in a later M0 prompt.

## M4 Exam experience: prompts

| Prompt | Scope                                                                          |
| ------ | ------------------------------------------------------------------------------ |
| 011    | Development content on the device, Exams tab (S3), provisional exam intro (S4) |
| 012    | Question screen, timer, flags, calculator, review grid                         |
| 013    | Results, answer review, Home cards (continue an exam in progress, readiness)   |
| 014    | Full-journey Jest test, keep-awake (D44), polish, no picker step counter       |

M4 is complete: PROMPT 014 was approved and merged at f4d7470 on 2026-12-18.

## M5 Study features: prompts

| Prompt | Scope                                                                      |
| ------ | -------------------------------------------------------------------------- |
| 015    | Practice mode, Question of the Day, free daily limit, results entry points |
| 016    | Flashcards                                                                 |
| 017    | Progress tab and Home domain bars                                          |
| 018    | Today's plan (F13)                                                         |

PROMPT 015 was approved and merged at ab4a606 on 2026-12-18. PROMPT 016 (flashcards) was approved and merged
at 96f97b1 on 2026-12-18. PROMPT 017 (Progress, streak, Home domain bars) was approved and merged at 9d7c436 on 2026-12-18.
PROMPT 018 (Today's plan, Avg pace, M5 close) was approved and merged at 328787a on 2026-12-18.
M5 is complete: the owner's M5 phone check passed on 2026-12-18. The M5 owner phone check is done once,
at the end of the milestone (PROMPT 018), under the merge process of 2026-12-18 (CLAUDE.md). It
also re-confirms keep-awake on the exam screen in production mode.

Deferred from the PROMPT 015 review (owner, 2026-12-18): a 30-question practice set for premium
users (M8); the Question of the Day streak badge (PROMPT 017, with Progress). D50 (practice-only
questions in the real bank, free practice content kept apart from premium forms) is an M7 content
plan item.

## M7 Content pipeline and gated premium delivery: prompts (proposed, PROMPT 025)

The outline work comes first: the content format depends on it (owner, PROMPT 025.1). The scope of each prompt
is confirmed when it is given.

| Prompt | Scope                                                                                                                                                                                              |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 026    | The PTCE outline: subtopics mapped to PTCB's 24 knowledge areas (v1.4), config and dev content. Done on `prompt-026-ptce-topics`, not merged                                                       |
| 027    | Content format and tooling: the spreadsheet, review fields, `import-questions`, `validate-bank`                                                                                                    |
| 028    | Release builder: `export-bank`, free and premium releases, D43 and D55 checks, D50 separation. Unscored positions spread through each form (D14)                                                   |
| 029    | Server delivery: private bucket, releases table, the access-checked signed URL (D1, D2)                                                                                                            |
| 030    | App download of premium content, D43's answer review notice, the source link. A download that changes a simulation in progress waits quietly until it is finished: no error, never blocks it (D83) |
| 031    | A pilot of about 20 reviewed questions end to end, and the M7 phone check                                                                                                                          |

M7 content notes (owner, PROMPT 016 review):

- D55: each content release records superseded question IDs (old ID → new ID); the app moves
  personal cards and other per-question user data to the new ID.
- Real flashcards drill both brand → generic and generic → brand.
- Verify the current NDC format rule at review time (10-digit, and the FDA's move toward 12-digit).
- Decide whether real cards carry hints (stored since PROMPT 016, not shown yet).

## M6 Backend and accounts: prompts

| Prompt | Scope                                                                                |
| ------ | ------------------------------------------------------------------------------------ |
| 019    | Supabase schema, Row Level Security, database tests in CI; Home order (D60)          |
| 020    | Guest sign-in, saving progress with an email code, backend diagnostics (A13)         |
| 020.1  | The Diagnostics database failure                                                     |
| 021    | Upload sync: progress to the server (D61 to D63), the carried outbox revision number |
| 022    | Signing in on another phone, with restore, and signing out                           |
| 023    | Clean-ups, Edge Functions and account deletion                                       |
| 024    | Merging guest progress (D70), Report a problem, M6 phone check                       |

PROMPT 019 (662aa20), PROMPT 020 (a7c726a), PROMPT 020.1 (4c97261), PROMPT 021 with 021.1 (2b0ac34) and
PROMPT 022 (d4a0e0e) are merged. PROMPT 023 with 023.1 and 023.2 (9dac247), 023.3 to 023.5 (5258f2c), 024.1
with 024.1.1 and 024.1.2 (884cbe0) and 024.2 (d78303b) are merged. Adding guest progress (D81) needed no second
Edge Function: the old guest is deleted with `delete-account`.

M6 is complete: the owner closed it on 2026-12-28, after the M6 phone check (TESTING.md). The steps not done on
the phone moved to M10 and M11 (below).

Sign in with Apple and Google are in M8 (A13). Resend replaces the default auth emails now, not in M11
(A14, changed on 2026-12-21). M11 needs a real email domain and sender: today's sender reaches only the
owner.

"Today's plan" (F13, the daily study goal on Home) is M5. Maestro end-to-end tests moved from M4 to
M10 (owner decision, 2026-12-17); M4 closes with a full-journey Jest test.

## Items scheduled from the PROMPT 013 review (owner, 2026-12-17)

- M5: Practise this domain, Practise weakest subtopic, Retake wrong answers, Add to flashcards,
  per-domain mini bars on the Home readiness card.
- M6 (PROMPT 024): Report a problem: an insert-only table with a daily limit per user.
- M7: source link in answer review; the D43 release-to-release content check and the answer
  review notice when a question changed after the attempt.
- M8: Home upsell card for free users, with the real paywall.
- M10: Maestro end-to-end tests (moved from M4).
- M10 (owner, PROMPT 021): a server job that removes inactive anonymous accounts, for example after 30
  days with no activity. The rule is decided before the beta.
- M10 (owner, PROMPT 024.1, D81): an automated, tested clean-up of stale anonymous users, including old guests
  whose progress was added to an account but whose deletion did not happen (the app closed, the token expired,
  a row was refused or the call failed). No manual clean-up.
- M10 (owner, PROMPT 024.2, D82 decision 14): a scheduled, tested job that deletes question reports resolved
  more than 12 months ago.
- M10 (PROMPT 023): finish unfinished account deletions automatically (today the owner checks weekly,
  DEPLOYMENT.md), and move the functions to the new secret keys before `service_role` is retired in 2027.
- M10 (owner, PROMPT 025, from the M6 phone check): VoiceOver or TalkBack, and the largest text size, on the
  Report a problem form and link; the tab label cut to "Flashcar..." with larger text.
- M11 (owner, PROMPT 025, from the M6 phone check): "Sign in and replace" on a phone (D79), and opening the app
  while offline (PROMPT 023.3), on an installed build.
- v1.1: average time per question (per-question timing is not recorded).

Deferred to v1.1: Random Exam generator, study reminders, "Notify me", web app, tablet layouts.
