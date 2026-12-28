# Development status

- Current milestone: M7 Content pipeline and gated premium delivery. PROMPT 026 (the 24 PTCE topics) is the
  first M7 prompt. M6 Backend and accounts (PROMPT 019 to 024) closed on 2026-12-28.
- PROMPT 026.1 (short names and one layout fix), on `prompt-026-ptce-topics` from 10fba55. Not merged. D83 (a), (b)
  and (c) approved; the CI retry accepted (owner).
  - Every screen shows the topics' short names; the longer wording stays in the config as `description`.
  - The "Practice by Domain" / "Current accuracy" row wraps (tested by style; not verified on a phone).
  - Recorded: content that installs by itself (PROMPT 030) waits quietly for a simulation in progress (D83); PTCB's
    guidebook facts (D14). The app never shows which questions are unscored during a simulation (tested).
  - Commits: the names, the heading and the unscored tests (3c2c7bb); these records. `npm run check`: exit 0,
    2,250 tests in 125 suites (`.logs/check-0261-commit1.log`). Not verified on a phone (M7 check, steps 5, 7, 8).
- PROMPT 026 (the 24 PTCE topics, D83), on `prompt-026-ptce-topics` from 46cbc8c (the head of
  `prompt-025-m7-plan`, not merged). Not merged. No new package, no app or server migration, nothing run against
  examtwin-dev.
  - The PTCE config has the 24 approved subtopics, each with its outline area, and `blueprintVerified: true`
    (D14). The "Provisional topics" labels no longer show for the PTCE; they still show for an unverified exam.
  - Development content: 31 questions and 3 REMS questions moved by hand to their areas, still drafts;
    PTCE-ORD-D013 moved to Patient Safety 3.3; PTCE-ORD-D015 and D019 retired and replaced by new drafts
    PTCE-ORD-D021 and D022; the HIPAA flashcard removed. Now 92 questions (90 drafts, 2 retired) and 89 cards.
    8 subtopics have no question yet and show "No questions yet".
  - Old data: results, Progress and practice read the old subtopic ids (D83). Tested with the real content and
    config from 46cbc8c (`test/data/oldSubtopics.test.ts`).
  - Commits: the config schema and subtopic helpers (abdad2a); the topics, content, old data and screens
    (cd6b5b9); these records. `npm run check`: exit 0, 2,243 tests in 125 suites (`.logs/check-026-commit2.log`).
  - Not verified on a phone: everything (the milestone phone check, TESTING.md). Practice setup at 320 pt and
    with large text was reviewed in code only.
  - Database CI failed once on 46cbc8c (run #81, attempt 1, at "Start Supabase": port 54322 already in use)
    and passed on attempts 2 and 3. Recorded in TESTING.md. In CI only, "Start Supabase" now stops, cleans up
    and tries once more (d674551, owner); the database tests are never retried.
- PROMPT 025 and 025.1 were merged to `main` by fast-forward at 46cbc8c on 2026-12-28, on the line "APPROVED TO
  MERGE 46cbc8c". The reviewer saw the log and the green result of CI run #81 on 46cbc8c (attempts 2 and 3).
  - `npm run check` on main before the push: exit 0, 2,192 tests in 121 suites (`.logs/check-main-46cbc8c.log`).
  - `prompt-025-m7-plan` is kept until the owner confirms CI on main.
- PROMPT 025 and 025.1 (close M6, plan M7, the outline facts), on `prompt-025-m7-plan` from main at d78303b.
  Merged at 46cbc8c (above).
  - Fix: Settings > Account says "Signed in as {email}: your progress is backed up" only when the app knows it: a
    send succeeded and nothing is waiting or failed. While changes wait, are paused or failed, and while there is
    nothing to say yet (nothing sent since this phone signed in, or the database could not be read), it says only
    "Signed in as {email}" (PROMPT 025.1, owner).
  - The PTCE outline check of 2026-12-28 is recorded under D14 (DECISIONS.md): the config's domains and
    weights match PTCB's outline v1.4. The 24 subtopics were proposed in the PROMPT 025.1 report.
    `blueprintVerified` stays `false` until the owner approves the subtopics.
  - M7 order (owner, PROMPT 025.1): the outline work comes first, before the content format (ROADMAP.md).
  - The M7 plan was given in the PROMPT 025 report, for the owner's decisions. No content was written.
- M6 closed on 2026-12-28 (owner). The M6 phone check (TESTING.md) is done, with the moves below.
  - Seen in screenshots on 2026-12-28: the report form with the keyboard, no report link in a simulation,
    "Backup paused", the sign-out warning, the centred "Not enough data" on Progress, and Diagnostics >
    Download with 0 rows left out.
  - Seen on 2026-12-27: "You were signed out" with the answers kept (PROMPT 023.1, step 3), and lowercase
    "delete" keeping the Delete account button off (PROMPT 023, step 3).
  - Moved to M11 (owner): "Sign in and replace" on a phone (PROMPT 023.4, step 5), and opening the app while
    offline (PROMPT 023.3; needs an installed build, since Expo Go loads the app from Metro).
  - Moved to M10 (owner): VoiceOver and the largest text size (PROMPT 024.2, steps 8 and 9), and the tab label
    cut to "Flashcar..." with larger text.
- PROMPT 024.2 was merged to `main` by fast-forward at d78303b on 2026-12-28, on the line "APPROVED TO MERGE
  d78303b". The reviewer saw the screenshot of CI run #78 on d78303b: green.
  - `npm run check` on main before the push: exit 0, 2,186 tests in 121 suites (`.logs/check-main-d78303b.log`).
  - CI run #79 on main (d78303b) was green, seen by the reviewer. `prompt-024-2-report-problem` was then deleted
    locally (`git branch -d`) and on origin.
  - `20261228120000_question_reports.sql` was applied to examtwin-dev on 2026-12-28 (owner).
  - Live check (`scripts/live-report-check.cjs`), run by the owner on 2026-12-28, all as expected: send 201;
    resend 409 `23505`; read 403 `42501`; another user_id 403 `42501`; the 21st report 400 `PT400` with its
    own message; the user deleted 200. VERIFIED.
  - Owner phone results, 2026-12-28: reports from practice, the Question of the Day, answer review and offline
    all reached the server. The owner sent the Question of the Day report at about 11:06. Not confirmed on the
    phone: the link being absent before answering and during a simulation (covered by tests; the simulation was
    later seen in a screenshot, above), VoiceOver and large text (moved to M10).
- PROMPT 024.2 (D82: Report a problem), on `prompt-024-2-report-problem` from main at 884cbe0. Merged at d78303b
  (above).
  - Design (part 1) approved with changes A to D: the limit answer is `PT400` with a fixed message (HTTP 400),
    and it delays no other change; plain inserts, with `23505` taken as stored; reports moved to another account
    get new ids; the owner's limit text.
  - Commits: the server migration and its database tests (8d2b2be); the data layer and the live check
    (e33162b); the screens and the Progress centring fix (191f4e3); these records.
  - Server migration `20261228120000_question_reports.sql`: applied to examtwin-dev on 2026-12-28 (above).
    The database tests run only in CI. The live check is VERIFIED (above). No app migration, no new package.
  - Phone results: above.
- PROMPT 024.1, 024.1.1 and 024.1.2 (D81) were merged to `main` by fast-forward at 884cbe0 on 2026-12-28, on
  the line "APPROVED TO MERGE 884cbe0". The reviewer saw the screenshot of CI run #76 on 884cbe0: green.
  - `npm run check` on main before the push: exit 0, 2,134 tests in 118 suites (`.logs/check-main-884cbe0.log`).
  - CI run #77 on main (884cbe0) was green, seen by the reviewer. `prompt-024-guest-merge` was then deleted
    locally (`git branch -d`) and on origin on 2026-12-28.
- Owner results of 2026-12-27 for PROMPT 024.1 (M6 phone check, TESTING.md): PASSED. Seen in screenshots: the
  question, "Restored" 4 and "Added from this phone" 3, 7 rows under one user, the account's exam date, and the
  old guest deleted. As stated by the owner: Cancel, airplane mode, the simulation answers kept, "Don't add
  it", and the new phone.
- The working rules now say (CLAUDE.md, owner, PROMPT 024.2): if the permission check blocks a command, stop,
  show the owner the command and the reason, and wait; never simply run it again.
- PROMPT 024.1 (D81: add guest progress to an account), on `prompt-024-guest-merge` from d1d1168. Merged at
  884cbe0 (above).
  - Design decisions (owner): items 1 to 6, 9 and 15 as recommended; 7 and 10 with changes A and B; 8 is an
    M10 item (automated, tested clean-up; no manual clean-up); 11 to 14 are decided with PROMPT 024.2 (Report a
    problem).
  - What it does: a guest who signs in to an existing account is asked, after the code, "Add this phone's
    progress to your account?". Add my progress sends the guest's rows to the account under new ids, drops a
    guest card the account already has (moving its reviews), keeps the account's exam choice, and continues a
    running simulation in the account. Don't add it replaces, as before. Then the old guest is deleted with its
    own token, after the server has every merged row (A, B). App migration 0012 (three empty columns in
    `sync_account`). No server change, no new package; nothing was run against examtwin-dev.
  - Choices made without a design are marked "(detail)" in D81. Not checked on a phone yet: the steps are in
    TESTING.md (M6 phone check).
- PROMPT 024.1.1 (a guest with nothing to lose), on `prompt-024-guest-merge` from e5448f5. Merged at 884cbe0.
  - A guest who only chose an exam saw D79's "This is a different account" while the choice waited to
    upload. Now a guest with no study rows signs in with no question and no warning; the account's exam wins
    (the guest's only if it has none), and the old guest is deleted under rules A and B. A guest never sees
    D79's text. Data that cannot be read clears nothing; PROMPT 024.1.2 gives it the owner's words: "We
    couldn't check this phone's progress, so nothing was changed. Close the app, open it again, and try once
    more."
- CI run #72 on main (5258f2c) was green on 2026-12-27, seen by the reviewer. `prompt-023-3-offline-sync` was
  deleted locally (`git branch -d`) and on origin on 2026-12-27; it had no commit that is not in main.
- PROMPT 023.3, 023.4 and 023.5 were merged to `main` by fast-forward at 5258f2c on 2026-12-27, on the line
  "APPROVED TO MERGE 5258f2c". The reviewer saw the screenshot of CI run #71 on 5258f2c: all five jobs green.
  - `npm run check` on main before the push: exit 0, 2,083 tests in 115 suites
    (`.logs/check-main-5258f2c.log`).
  - `prompt-023-3-offline-sync` was kept until CI on main was confirmed green (run #72), then deleted.
- Owner results of 2026-12-27 (M6 phone check, TESTING.md):
  - PROMPT 023 passed: Delete account, also offline; no code for an email already in use (as the owner
    stated); Delete my data, with the server rows and the user gone. Verify JWT accepted a real sign-in, so it
    stays on, and the function's keys are provided by Supabase.
  - PROMPT 023.1 passed. Step 1 was seen by the owner without a screenshot. Step 2 passed, with screenshots.
  - D79 (PROMPT 023.4) passed: the warning appeared and Cancel kept the progress. "Sign in and replace" was
    not tested on the phone.
  - Start fresh passed.
  - Restoring practice answers is shown on a phone: 1 simulation, 5 answers. Restoring flashcard reviews has
    not been shown on a phone: check it when flashcard content exists (M7).
- `delete-account` is deployed to examtwin-dev: version 1, 2026-12-27 18:12 UTC (owner). With no token, the
  gateway answers 401 "Missing authorization header".
- `20261222120000_answers_version.sql` is applied to examtwin-dev: the owner's dry run on 2026-12-23 said the
  remote database is up to date.
- The Progress layout fix ("Not enough data" above "Avg pace per question" not centred) is done in PROMPT
  024.2.
- PROMPT 023.5 (the dependency audit, D80), on `prompt-023-3-offline-sync` from 3840e4e, after PROMPT 023.4.
  Merged at 5258f2c (above).
  - Why: CI is RED since run #63. Runs #63 to #70 all fail at the audit step of "Typecheck, lint, format,
    test": two high domutils advisories, through css-select and react-native-svg. `npm run check` passes in
    them. The last green run was #62, on d4a0e0e (owner's screenshot, 2026-12-24).
  - What it does: the audit is its own job, "Dependency audit", run by `scripts/audit-check.cjs`. It accepts
    only those two advisories, in domutils, until 2027-03-31 (D80), and fails on anything else high or
    critical, after that date, and when the audit cannot be used. A guard test fails if src starts to parse
    SVG or CSS text. CI now has five jobs, all required for a merge.
  - Main was RED too (9dac247) until this merge.
- PROMPT 023.4 (D79: never replace progress without the user agreeing), on `prompt-023-3-offline-sync`
  from 39eccfa: f855297 and 3840e4e. Merged at 5258f2c (above).
  - What it does: a sign-in code is checked with a temporary Supabase client before it counts. The same user
    ID signs in at once (D77). Another user ID, on a phone with progress, gets the warning "This is a different
    account" first, with nothing cleared or sent until the user agrees. Cancel keeps everything.
  - Why: the PROMPT 023.3 review's question. A temporary test showed that a same-email sign-in after a refused
    session, with the email now another user ID's, cleared this phone without a warning (D79).
  - Also: the M11 note under D78 corrected (a new production URL is a permanent mismatch for existing phones).
  - **The branch's merge waits for:** the reviewer's "APPROVED TO MERGE" naming the commit, and green CI on
    it: all five jobs, seen by the reviewer in a screenshot of the run for that exact commit (CLAUDE.md).
- PROMPT 023.3 review (2026-12-23): APPROVED WITH CONDITIONS, do not merge. The condition was the reviewer's
  question, answered and fixed in PROMPT 023.4 on the same branch.
  - Correction (2026-12-24): CI on 39eccfa was RED (run #69), at the audit step, seen in the owner's
    screenshot on 2026-12-24. The earlier record "all four jobs: green" was mistaken.
- PROMPT 023.3 (sync after an offline start), on `prompt-023-3-offline-sync` from main at 9dac247.
  - What it does: after the app was opened offline, the sync goes on by itself once the connection is back,
    at once on return to the foreground and by its own retry (D68) while the app stays open. One full-path
    D77 test. The records below.
  - Cause (shown by tests): two things together. (1) The account's profile check on connecting
    (`ensureProfile`, from PROMPT 020, 5424f19) used postgrest-js's automatic retry, which waits 1, 2 and
    4 s of real time offline. (2) The sync asked for its connection without "hurry", so the account's own
    waiting time (30 s doubling to 30 min) was added to the sync's and a return to the foreground was held
    back by it (`serverPort()` from PROMPT 021, 433a951). Fix: `.retry(false)` on that check, and the
    sync always asks with "hurry", so only its own waiting times (D68, D69) apply.
  - Where it started: seen on 9dac247, d4a0e0e and 71f55f3. Not on 433a951 to ddbf5bc, but there the test
    helper could not share one server between two phones, so those runs show nothing. The commit that
    introduced it is not shown. It is older than PROMPT 023: the earlier "predates this prompt" stands.
  - Correction: the PROMPT 023.2 note said "for at least an hour of test time". That was partly the tests:
    they move a fake clock while the library's retry waits in real time. With that wait taken out, the tests show
    the sync going on only after its next waiting time (up to 30 minutes), and a return to the foreground
    making it later, not sooner. Not checked on a phone.
  - In the tests, closing and opening the app again online recovered: the waiting change was sent at once, with no
    second guest (on 9dac247 and d4a0e0e).
  - The three PROMPT 023.1 phone steps are for the M6 phone check. The restore test named in PROMPT 023.3 is
    the PROMPT 022 one, and it has passed (owner, 2026-12-23).
- PROMPT 023, 023.1 and 023.2: merged at 9dac247 before reviewer approval. Review verdict at the time:
  APPROVED WITH CONDITIONS, do not merge. Open at merge: the offline-start fix and the three PROMPT 023.1
  phone steps.
  - The merge was done on the owner's message of 2026-12-23: "Reviewer approved, CI green on 9dac247, restore
    test passed". `npm run check` on main before the push: exit 0, 2,003 tests in 112 suites.
  - Correction (2026-12-24): CI on 9dac247 was RED (runs #66 and #67), at the audit step, seen in the owner's
    screenshot on 2026-12-24. The "CI green on 9dac247" in that message was mistaken.
  - As the owner stated in PROMPT 023.3: the PROMPT 022 restore test on the phone passed.
  - Correction (2026-12-24): the same statement's "CI on 9dac247, all four jobs seen green in the Actions tab"
    was mistaken: runs #66 and #67 on 9dac247 were RED.
  - Since then, merging needs the reviewer's line "APPROVED TO MERGE" with the commit (CLAUDE.md).
  - Review (2026-12-21): changes required. PROMPT 023.1 on the same branch: D77 (a deleted or refused email
    account), the progress performance guard at 3,000 ms, and the review's decisions (DECISIONS.md). It then
    waited for the next review and the owner's PROMPT 022 restore test, which has since passed (PROMPT 023.3).
  - Review of PROMPT 023.1 (2026-12-23): conditions, done in PROMPT 023.2 on the same branch: D78 (a deletion
    clears only data of the configured project, app migration 0011), the live check script, the supabase-js
    console allowances narrowed, and the owner's decisions A to C (DECISIONS.md). Not merged.
  - Live check VERIFIED on examtwin-dev, run by the owner on 2026-12-23 with the access token still valid:
    `GET /auth/v1/user` returned 403 `user_not_found`; the token refresh returned 400 `refresh_token_not_found`.
    The app's behaviour on a real phone is still NOT VERIFIED (the PROMPT 023.1 phone steps, TESTING.md).
  - What it does: Save your progress never says whether an email has an account (D75); sent outbox events go
    after 30 days (D76); Edge Functions with Deno tests in CI (A19); Delete account (D74).
  - `delete-account` was deployed by the owner on 2026-12-27 (above). No db push in this prompt.
  - Not verified on this PC: the Deno tests (CI only), the pgTAP tests (CI only), the real function and the
    real deletion (the PROMPT 023 phone steps in TESTING.md).
- **Done (owner, stated 2026-12-21; corrected in PROMPT 025):** the Resend test sender is set up and reaches only
  the owner (A14); a real domain and sender are M11. The db push of
  `20261222120000_answers_version.sql` is done (dry run up to date, 2026-12-23). The PROMPT 022 restore test passed (owner,
  PROMPT 023.3).
- PROMPT 022 was approved by the reviewer and merged to `main` by fast-forward at d4a0e0e on 2026-12-21, after
  an extra test (d4a0e0e) proved that a lost guest's reviews point to the right card on the server too.
  - CI, as the owner stated: "CI on d4a0e0e, all three jobs including Database: GREEN."
  - `npm run check` on main before the push: exit 0, 1,906 tests in 107 suites.
  - D72 and D73 are approved with their "(detail)" points, and so are the wording and layout that had no
    design. The behaviour for a removed card (D73) is accepted.
- PROMPT 022, what it does: sign in to an existing account by email code, with a warning before guest
  progress is replaced; download everything and then what changed, so two phones stay in step; sign out;
  a Download section in Diagnostics. D71 to D73. Notes (a) and (b) below are done.
  - The server migration `20261222120000_answers_version.sql` is applied (owner's dry run, 2026-12-23).
  - Not tested: the real server, the real email and a real phone. The steps are in TESTING.md.
- PROMPT 021 and 021.1 (upload sync) were approved by the reviewer, including the 11 "(detail)" points in
  D67, D68 and D69, and merged to `main` by fast-forward at 2b0ac34 on 2026-12-21.
  - CI, as the owner stated: "CI on 2b0ac34: GREEN, all three jobs including Database. Go ahead with the
    merge."
  - `npm run check` on main before the push: the first run failed (exit 1, 27 tests) because the PC went to
    sleep three times during it. The second, on the same code: exit 0, 1,804 tests in 104 suites.
  - `expo-localization` was approved after the fact. New packages need approval first (A18).
  - The owner applied `20261221120000_sync_columns.sql` to `examtwin-dev`.
  - The owner's upload check on the iPhone: PASSED. `practice_answers`, `attempts` and `flashcard_reviews` rows
    uploaded; `profiles` at revision 3 with the new date; outbox 20 sent, 0 waiting, 0 failed. The airplane
    test moves to the M6 phone check.
- PROMPT 021, what it does: uploads practice answers, Question of the Day, flashcard reviews, My cards,
  finished simulations and the exam choice and date to `examtwin-dev`, for guests too. D66 to D68.
  - The review asked for changes (2026-12-21): PROMPT 021.1, on the same branch. Failed changes are tried
    again (D69), new words for guests and backup times, and the server before the app (DEPLOYMENT.md).
- Notes for PROMPT 022 (reviewer, PROMPT 021.1):
  - (a) After "Reset local data" or with a new guest account, the local profile revision must start above
    the server's: fetch the server's first. An older choice on the server must never replace a newer one
    on the phone.
  - (b) A lost guest account means a new guest ID. Changes already sent under the old ID must be uploaded
    again under the new one, or the restore rules must cover it.
- PROMPT 020 (guest sign-in, saving progress with an email, backend diagnostics) was approved and
  merged to `main` by fast-forward at a7c726a on 2026-12-19. The owner's words: "PROMPT 020 approved,
  CI green, merge it". `npm run check` on main before the push: exit 0, 1,644 tests in 98 suites.
  - Owner's smoke test on the iPhone against `examtwin-dev` (2026-12-21): guest sign-in works; there is
    one user (id starting 87a9cca9), the same after reopening the app; its `profiles` row exists.
  - The first try showed "address must start with https://": the owner's `.env` was missing "https:". The
    check worked as intended; no code change.
  - Not tested yet: the email steps. Resend's test sender is set up now and reaches only the owner (A14).
  - Decided by the owner: A14 changed (Resend now); "Your progress is backed up" stays, because nothing
    ships before PROMPT 021 makes it true; the Account section and text field, D64 and D65 approved.
- PROMPT 020.1 (the Diagnostics failure) was approved by the reviewer, including the two new and the
  three moved messages, and merged to `main` by fast-forward at 4c97261 on 2026-12-21.
  - CI, as the owner stated: "CI on 4c97261: GREEN, all three jobs passed."
  - `npm run check` on main before the push: exit 0, 1,688 tests in 101 suites (Jest 295 s).
  - The owner's phone check, as stated: "the 2-minute phone check (Diagnostics passes twice; a practice
    answer is still counted after reopening): PASSED".
- PROMPT 020.1, what it fixed (found by the owner on 2026-12-21). "Database opened" failed on a
  second Diagnostics run, while the app could still read its data.
  - Cause: the check of `PRAGMA journal_mode` read one row with Drizzle's raw `db.get` and never finished
    the statement. SQLite counts it as a write in progress and refuses every later `COMMIT` on that
    connection: "cannot commit transaction - SQL statements in progress".
  - expo-sqlite gives every caller that opens the same file the same connection, so Diagnostics was using
    the app's. After one Diagnostics run **the app could not save anything until it was restarted**.
    Failed saves were rolled back; nothing stored was lost or changed.
  - History: the unfinished read dates from PROMPT 008 (7ce7c25). It began to affect the app in PROMPT 010
    (d4ca3d6), when the app started to keep the database open. PROMPTs 018 and 020 did not cause it.
  - Evidence: reproduced on the PC with the real expo-sqlite JavaScript and Drizzle driver on a real file.
    The owner's phone matches: the second run failed at "Database opened"; after a restart every check
    passed except "Write and read round trip".
  - Not explained: the phone check of 2026-12-15 recorded all 7 checks as passed, but in the reproduction
    the round trip of that version fails too.
  - Fix: the reads are finished, Diagnostics has its own connection, a failed check shows the database's
    own message in development builds, and ESLint forbids the unfinished read.
  - Every save path was checked for silent failures. Two were silent and now have a message: exam changes
    still unsaved when time runs out, and the profile row on the server. Three messages that could be
    scrolled out of sight were moved. Starting a simulation no longer hangs if the database throws.
- PROMPT 019 (server schema, RLS, database tests, Home order) was approved by the reviewer and merged
  to `main` by fast-forward at 662aa20 on 2026-12-19.
  - CI, as the owner stated: "CI on 662aa20: GREEN. All three jobs passed, including Database with 191
    tests passing."
  - `npm run check` on main before the push: exit 0, 1,501 tests in 89 suites (Jest 165 s).
  - D61 approved, with a condition for PROMPT 021 (see DECISIONS.md).
  - Deviations approved: `config.toml` kept; email confirmation on; rules and tests in one commit;
    Home order Continue, Today's plan, Question of the Day, readiness; the highest revision wins
    instead of the newest `updated_at`.
- Owner setup before PROMPT 020, confirmed by the owner with "All six lines: YES": `examtwin-dev`
  exists in East US; the migrations are pushed and the 7 tables visible; anonymous sign-ins, the Email
  provider and Confirm email are on; `.env` exists and git does not list it; A17 approved; A11 changed
  to allow `supabase link` and `db push` on the PC for `examtwin-dev`.
- Moved by the owner (PROMPT 021): signing in to an existing account on another phone, with restore and
  sign out, to PROMPT 022; account deletion, "Report a problem" (an insert-only table with a daily
  limit per user) and the M6 phone check to PROMPT 023.
- M5 Study features (PROMPT 015 to 018) is complete: PROMPT 018 is merged and the owner's M5
  phone check passed on 2026-12-18. The M5 record (branch `prompt-018-m5-record`) was merged to
  `main` by fast-forward at 333553c on 2026-12-19. The owner's words, recorded exactly: "CI green
  on prompt-018-m5-record, merge it".
  - The first `npm run check` on main for that merge failed for memory (exit 1, 2 tests); after the
    owner restarted the PC the second passed (exit 0, 183 s, 1,489 tests in 87 suites) and main
    was pushed. Details in TESTING.md, "Parallel workers and memory".
- M5 phone check, step 3 (Diagnostics): closed on 2026-12-21. JSON functions PASS, SQLite 3.53.3.
- Not yet reported from the M5 phone check, and NOT recorded as passed (the owner will send them):
  step 23, the `npm run bench` lines.
- M5 phone check (TESTING.md, "M5 phone check", 25 steps), recorded exactly as the owner wrote
  it: "M5 phone check passed".
  - Not stated, so not recorded as checked step by step: which steps were run and the
    screenshots. The bench table in TESTING.md has no phone-check row until the owner sends the
    lines.
  - Keep-awake (steps 19 to 22, production mode): covered by "passed" as stated, so the PROMPT 014
    keep-awake record stands and needs no correction.
- PROMPT 018 (Today's plan, Avg pace, bench, Diagnostics JSON check) was approved and merged to
  `main` by fast-forward at 328787a. The owner's merge instruction, recorded exactly as written:
  "PROMPT 018 approved, CI green, merge it".
  - CI: green, as stated. The owner did not state the commit or the jobs.
  - `npm run check` on main before the push: exit 0, 201 s, 1,489 tests in 87 suites.
  - It was merged on the owner's approval, before the reviewer had reviewed its report. The
    reviewer reviewed it after the merge (2026-12-19): approved.
  - D58 and D59 (still provisional), the PROMPT 018 design differences and the D59 rule choices
    approved. The report's open question about the plan card's place was decided in D60.
- PROMPT 018 performance testing: precise timing moved to `npm run bench` (not in check or CI);
  the suite keeps 1,000 ms guards. Bench on the development PC: 72 / 26 / 22 ms (Progress /
  decks / session medians) at step 1; 164 / 56 / 43 ms on the branch head later the same day,
  when the step 1 code re-measured at the same time gave 175 / 91 / 67 ms, so the difference is
  the machine's state, not the code. Details in TESTING.md.
- PROMPT 017 (Progress, streak, Home domain bars) was approved and merged to `main` by
  fast-forward at 9d7c436. The owner's merge instruction, recorded exactly as written: "PROMPT 017
  approved, CI green, merge it".
  - CI: green, as stated. The owner did not state the commit or the jobs.
  - `npm run check` on main before the push: exit 0, 248 s, 1,436 tests in 85 suites.
  - No per-prompt phone check (milestone process; the M5 check follows PROMPT 018).
  - D56 and D57 approved, still provisional. The PROMPT 017 design differences approved (navy
    bars with "Weakest" in words; the new Progress sections and screens; Home mini bars only on
    the readiness card). The deviations approved (field-level reads for Leitner and Progress with
    the impossible-values test; unscored positions read in SQLite; `homeSummary`).
  - Avg pace returns in PROMPT 018 (Step 3) as a simulation-level average.
- PROMPT 017 test reliability (before step 1, owner decision 2026-12-18): the Step 0 check failed
  once (`examScreen.test.tsx` "restore (4c) › shows a finished attempt as results, not as
  questions", over the 20 s timeout). Three later checks passed. Cause found: memory. The
  development PC has 7.9 GB of RAM and 4 cores, and each heavy app test worker uses about 950 MB
  (mostly from loading `expo-router` and its testing library). Jest's default of 7 workers made
  the PC swap heavily. Fix: `maxWorkers: 4` (commit cf811de); details and measurements in
  TESTING.md. This is the most likely cause of the 3 failures on main after the PROMPT 016 merge.
  Two timing runs were spoiled by the PC sleeping, and one command later took about 2 hours with
  no explanation found (the tests inside it took 24 s); their logs are kept in `.logs/`.
- PROMPT 016 (flashcards) was approved and merged to `main` by fast-forward at 96f97b1. The
  owner's merge instruction, recorded exactly as written: "PROMPT 016 approved, CI green, merge
  it".
  - CI: green, as stated. The owner did not state the commit or the jobs.
  - No per-prompt phone check (milestone process; the M5 check is in PROMPT 018).
  - The reviewer checked all 90 development flashcards: accurate.
  - D51 to D54 and the PROMPT 016 design differences approved (three rating buttons, no Undo,
    study over the tabs, header progress, Show answer placement, new icons). D52's starting box
    confirmed: a new card counts as box 1. D55 added (superseded question IDs, M7).
- Process deviation at the PROMPT 016 merge: the first `npm run check` on `main` (96f97b1, the
  same commit that passed on the branch) failed with 3 failing tests in 3 suites (exit 1, 238 s).
  Claude deleted that log before reading it, so the failing tests and their errors are unknown.
  Jest alone then passed (1,375 tests in 81 suites), and a second full check passed (exit 0,
  243 s) before `main` was pushed. New rule in CLAUDE.md: never delete or overwrite a check's
  output before reading it; keep failing logs in `.logs/` (git-ignored). PROMPT 017 runs the full
  check three times before any code change to look for a repeat.
- PROMPT 015 (practice mode, Question of the Day, free daily limit, entry points) was approved by
  the owner on 2026-12-18 and merged to `main` by fast-forward at ab4a606 (1,293 tests in 76
  suites; `npm run check` passed on main, exit 0, 178 s). The owner's merge instruction, recorded
  exactly as written: "PROMPT 015 approved, CI green, iPhone check passed, merge it".
  - CI: green, as stated. The owner did not state the commit or the jobs.
  - iPhone check: passed, as stated. The owner did not list which of the report's steps were
    checked; no single step is recorded as checked beyond that statement.
- PROMPT 015 review answers (owner, 2026-12-18): D45 to D49 and the PROMPT 015 design differences
  approved. D46 confirmed as built: only the questions of simulations in progress are left out of
  practice and the Question of the Day (PROMPT 016 improves the Practice empty-state wording). The
  strict premium rule confirmed (D25): a question in a premium form the user cannot open is never
  offered to a free user. New D50 (content plan, M7). Deferred: a 30-question premium practice set
  (M8) and the Question of the Day streak badge (PROMPT 017).
- Keep-awake note: settled by the M5 phone check (passed on 2026-12-18, steps 19 to 22 included
  in the list): the PROMPT 014 record stands.
- New merge process (owner decision, 2026-12-18), in CLAUDE.md: a prompt branch merges when the
  reviewer has approved the report and the owner confirms green CI on the branch head. One
  thorough owner phone check happens at the end of each milestone (M5: PROMPT 018) instead of one
  per prompt. The safeguard stays: without the CI result in the merge instruction, stop and ask.
  Every report still lists phone-check steps, for the milestone check.
- M4 Exam experience is complete. PROMPT 014 (full-journey test, keep-awake, polish) was approved
  by the owner on 2026-12-18 and merged to `main` by fast-forward at f4d7470 (1226 tests in 71
  suites; `npm run check` passed on main). Owner verification of PROMPT 014 on main, recorded
  exactly as written:
  - CI on f4d7470 (Actions tab, both jobs): GREEN
  - iPhone check of PROMPT 014: PASSED (footer fits; See plans, Not downloaded once, fonts, Weakest
    tie rule, single dividers confirmed; keep-awake checked in production mode with npx expo start
    --no-dev --minify: screen stayed on during the exam and dimmed and locked on Home)

  Correction: these lines replace the owner's earlier message of 2026-12-18 that keep-awake "could
  not be verified on the phone" (Expo development mode keeps every screen awake) and was moved to
  the M11 test-build checklist. Keep-awake (D44) is verified on the phone in production mode
  (`--no-dev --minify`); a development build cannot test it.

- Commit `22f5b83` stays as recorded (owner decision, 2026-12-18): no amend, no force-push. See
  "Process (PROMPT 014)" under Known issues.
- Commit rule added to CLAUDE.md (PROMPT 015): commit only after seeing `npm run check` finish
  with exit code 0 in the same session for exactly the changes being committed; never while a
  check runs, after a failed check, or without reading its result. It follows `d937b1d` (PROMPT
  011, committed after only a Prettier check) and `22f5b83` (PROMPT 014, committed while its
  check was still running and had failed).
- M4 Exam experience (PROMPT 011 to 014). PROMPT 012 (question screen, timer,
  flags, calculator, review grid), PROMPT 012.1 (exit button, unsaved-exit warning, test timing)
  and PROMPT 012.2 (exam footer fit, migration data safety) were approved by the owner on
  2026-12-17 and merged to `main` by fast-forward at 1d3e969 (CI green, confirmed by the owner in
  the Actions tab). The owner's iPhone checks passed on 2026-12-17, including the footer fit.
  PROMPT 013 (results, answer review, retake, Home cards) was approved by the owner on 2026-12-17
  and merged to `main` by fast-forward at 376b216 (1188 tests in 66 suites). Process deviation:
  it was merged before CI and the phone check were confirmed. Both were done afterwards on main:
  the owner's iPhone check passed on 2026-12-17 (an older attempt's result worked out; 10 answers
  and 2 flags kept after closing and reopening Expo Go; results 2.5% = 2 of 80 with matching
  domain counts; answer review labels and explanation; Home readiness based on 2 simulations), and
  CI is green on 376b216 (both jobs, confirmed by the owner in the Actions tab). New merge
  safeguard (also in CLAUDE.md): if a merge instruction's owner confirmation is missing the CI
  result or the phone-check result, or has a blank, stop and ask instead of merging.
- PROMPT 013 approval (owner, 2026-12-17): D41 approved, still provisional; D42 approved; all
  "PROMPT 013 design differences" approved, including "Getting close", Back to Exams, the review
  list, Review plus Retake on completed rows and "Take Simulation 1" opening Simulation 1. The
  items left out are scheduled in ROADMAP. New decision D43 (content integrity, M7).
- PROMPT 014 (full-journey test, keep-awake, polish; closes M4) was approved and merged at
  f4d7470 on 2026-12-18 (see the top of this file). Owner decisions on 2026-12-17: keep-awake approved
  (D44); Maestro moves from M4 to M10, and M4 closes with a full-journey Jest test; the "Step 1 of
  2" counter is removed and the picker goes straight to Home.
- Owner's iPhone check of PROMPT 012.1 (2026-12-17, about 393 pt wide). Passed: the header fits on
  one row (X, "Question N of 90", timer, Flag); the Leave dialog; the calculator (0.1 + 0.2 = 0.3,
  timer keeps running); the review grid (dashed unanswered, current ring, legend, filters,
  counts); Submit leads to "Submitted" and Exams shows "Completed, 0%, Not ready yet"; the timer
  kept real time while away. Defect: the footer was wider than the screen, so the yellow Next
  button ran past the right edge.
- PROMPT 012.2 fix: the footer is sized as design/exam_question sizes it (the standard Button was
  wider), with equal 16 pt padding on both sides inside the bottom safe area. Previous and Next
  share the free width. Calculated from the bundled fonts: below 390 pt the Calculator and Review
  tabs show icons only; below 360 pt Previous and Next also hide their chevrons. The words
  Previous and Next always stay. See D40.
- PROMPT 012 review (owner, 2026-12-17): D35, D36, D37, S5 (provisional), the `scrim` token and the
  design-led choices approved; D38 (close button, escape gesture) and D39 (unsaved-exit warning)
  decided; keep-awake not approved yet (candidate for PROMPT 014).
- PROMPT 012 approval (owner, 2026-12-17): D35, D36, D37, D38, D39 and D40 approved, D40 including
  hiding the Previous and Next arrows below 360 pt; S5 approved as provisional; the `scrim`
  token, the `destructive` Button variant and the escape gesture returning from the grid or the
  calculator to the question approved. Keep-awake is still pending owner approval.
- PROMPT 011 (development content on the device, Exams tab and exam intro) was approved on
  2026-12-17 and merged to `main` by fast-forward at a9a538c (964 tests in 49 suites; CI green,
  confirmed by the owner in the Actions tab). The owner's phone check passed on 2026-12-17: with development content loaded, Simulation 1
  available, 2 not downloaded, 3 to 40 locked; Intro, Start and the placeholder; back on Exams,
  Simulation 1 in progress and Resume opening the same attempt; no DateTimePicker warning in
  Metro.
- M3 Design system and app shell is complete: the gallery check and the app-shell phone checks
  passed on 2026-12-15.
- PROMPT 010 (app shell) and PROMPT 010.1 (broken tab bar icons) were approved and merged to
  `main` by fast-forward on 2026-12-15 (`main` at 5cb13cf, CI green on both jobs, 835 tests in 41
  suites). The owner's re-check on the phone loaded the fixed build (Metro: "iOS Bundled 30390ms").
- M2 Local data layer is complete (owner device check passed on 2026-12-15: all 7 Diagnostics
  checks PASS in Expo Go).
- PROMPT 009 and 009.1 were approved and merged to `main` by fast-forward (2026-12-15). The
  owner's gallery check passed on the phone on 2026-12-15: the M3 design system is confirmed on a
  device.
- PROMPT 008 (exam session service, outbox and device proof) was approved with conditions (see
  "Carried items from reviews") and merged to `main` by fast-forward.
- PROMPT 007 (local database foundation) was approved with conditions (carried into PROMPT 008,
  now done) and merged to `main` by fast-forward.
- PROMPT 006 (engine completion and development content) was approved with conditions and merged
  to `main` by fast-forward.
- PROMPT 005 (exam engine) was approved with conditions (carried into PROMPT 006, now done) and
  merged to `main` by fast-forward.
- PROMPT 004 (config and question schemas) was approved with conditions (see "Carried items from
  reviews") and merged to `main`.
- M0 repository setup: complete (Expo app skeleton, tooling, CI, secret scan, Dependabot, LF line
  endings, branch-per-prompt workflow).
- M0 owner phone test in Expo Go: passed (PROMPT 008 device check, 2026-12-15).
- Next: PROMPT 022 (signing in on another phone, restore, sign out), after the PROMPT 021 review. M5 is complete (2026-12-18).
- Scope moves (owner, PROMPT 011): the Home content cards (continue an exam in progress, readiness)
  move to PROMPT 013; the study-plan content ("Today's plan", F13) moves to M5.
- Last updated: 2026-12-21

## State

- Expo SDK 58 app with Expo Router (`src/app`), TypeScript strict plus `noUncheckedIndexedAccess`,
  `@/*` alias to `src/*`.
- App shell (PROMPT 010): start-up sequence (splash, fonts, config, database, service container)
  with fatal-config and database-error screens; `useServices()`; first-run routing to the exam
  picker (S16); five tabs (Home header built, other content placeholders); Settings (S14,
  provisional) with a developer section (Diagnostics, component gallery, Reset local data) only in
  development builds. Single clock source enforced by lint (D29). No backend.
- PROMPT 011 (M4): development content can be loaded onto a development build from Settings >
  Developer (D33: bundle-time alias `@dev-content` plus a `__DEV__` guard; drafts only; Remove
  too). The Exams tab (S3) lists every simulation of the current exam with one state each (D34: in
  progress, completed, available, not downloaded, locked), a Go Premium card and loading, empty and
  error states. The Exam Intro (`/simulation/[number]`, S4, provisional) starts or resumes through
  `startSimulation`; `/paywall` is a
  placeholder until M8. Carried fixes: the exam selection and its date are saved in one
  transaction; `brandIcon` accepts only icon names; the Home countdown recomputes when the app
  returns to the foreground; `startSimulation` resumes a running simulation and auto-submits an
  expired one; the exam date field uses the DateTimePicker 9 API.
- PROMPT 012 (M4): one simulation at a time with Resume, End and start, or Cancel (D35). The
  question screen `/exam/[attemptId]` (design/exam_question): header with the question number, the
  timer and a Flag toggle; stem, options and Clear answer; Previous, Calculator (only when the
  config allows it), Review and Next. Every action is saved at once with the current question
  (D37, migration 0002 `attempts.current_position`); a failed save stays in memory with a banner
  and is sent again with the next action. Timer from the clock (D36): warnings with an icon at 10
  and 5 minutes, a banner at 5, screen-reader announcements at 10/5/1, auto-submit exactly once at
  zero. Android back asks "Leave the simulation?"; the iOS back swipe is off. Review grid
  (design/review_grid) with counts, filters and Submit; provisional four-function calculator (S5).
- PROMPT 013 (M4): an immutable result summary saved at submit (D42, migration 0003
  `attempts.result_json`, computed once for older attempts). Results screen (score to one decimal,
  readiness, the scored/unscored note, domains, subtopic breakdown, summary, Review, Retake, Back
  to Exams). Read-only answer review `/review/[attemptId]` with filters. Exams completed rows with
  Review and Retake, and in-progress minutes left and progress. Home Continue and readiness cards
  (D41, provisional). One project-wide Jest timeout (20 s).
- Design system (PROMPT 009): semantic colour tokens, type scale, spacing, radii, elevation and
  motion (`src/theme`, D26), one light theme with `ThemeProvider` and `useTheme()`; bundled fonts
  Red Hat Text, Instrument Sans and Spline Sans Mono loaded behind the splash screen with a
  system-font fallback (D27); Material icons behind semantic names; the core components with all UI
  states (`src/components`); automated contrast checks (D28).
- `app.json` sets `userInterfaceStyle: "light"`: light mode only in v1 (A9, approved 2026-12-15);
  dark mode is planned for v1.1.
- Exam engine (PROMPT 005 and 006, `src/engine`): exam form schema and validation, immutable exam
  session (answers, flags, submit, auto-submit at `endsAt`, abandon), timer helpers, scoring with
  readiness bands, and JSON save and restore with `restoreSession` (D17). Pure TypeScript; time is
  always passed in (D15); integer-maths percentages (D16). Not used by any screen yet.
- Exam-prefixed ids (PROMPT 008, D22): question and form ids start with the exam id in uppercase
  and "-" (`PTCE-MED-D001`, `PTCE-DEV-1`).
- Question rules (PROMPT 006): content id pattern `^[A-Z0-9][A-Z0-9_-]{0,63}$` for questions and
  forms, and text length limits (stem 1000, option 300, explanation 3000, source_ref 300, flashcard
  front 200 and back 500, reviewed_by 100).
- PROMPT 017 (M5): the Progress tab (readiness with a trend of up to 10 scores, Questions done,
  days to the exam, domain mastery with a weakest domain and each domain's provisional topics, the
  last 7 days, the streak and the flashcard totals), Home's domain mini bars and the QOTD streak
  badge. All derived from stored activity (`progressService`), nothing new stored, no migration.
  My cards list and Remove in a My cards session; the load message names flashcards.
- PROMPT 016 (M5): the Flashcards tab (a deck per domain and My cards, counts in text, locked
  cards with See plans, D53), study sessions `/flashcards/study` (up to 20 cards, reveal, Again,
  Good or Easy, summary, leave confirmation, no resume, no keep-awake, no flip with Reduce Motion),
  Leitner scheduling derived from the review log (D52, provisional), the flashcard schema (D51)
  and Add to flashcards in answer review and practice feedback (D54). Migration 0005 adds three
  tables. The Practice empty state names the simulation in progress.
- Development content (PROMPT 006, D18): 90 AI-drafted, unreviewed PTCE questions and one
  development form (`PTCE-DEV-1`) in `exams/ptce/dev/` (and, since PROMPT 016, 90 draft
  flashcards), guarded by tests as draft-only and never
  imported directly by app code (only through the `@dev-content` alias, D33).
- Config system (PROMPT 004): zod schemas for exam, field and question configs
  (`src/config/schemas`), the PTCE exam config, the Pharmacy field config, static registries and
  the `loadActiveField` loader (`EXPO_PUBLIC_FIELD_ID`, default `pharmacy`). Path aliases `@/*`,
  `@exams/*`, `@fields/*`. Only the Diagnostics screen calls the loader so far.
- Tooling in place: ESLint (Expo config), Prettier, Jest (`jest-expo`) and React Native Testing
  Library (used by `test/app`; `render` and `fireEvent` are async in version 14). Tests import Jest functions from `@jest/globals`;
  app code cannot see Jest globals. `npm run check` runs typecheck, lint, format check and tests.
- Documentation set complete (see docs/README.md).
- Private GitHub repository connected; `main` is pushed and tracks `origin/main`. The repository
  is private as of 2026-12-17: the owner confirms CI from the Actions tab, and Claude does not read
  CI through GitHub's API.
- `git push` uses the Git credential helper already on the owner's PC. Claude may push branches
  that way, and never reads, prints, copies or reuses those credentials for anything else (no API
  calls, no `gh auth`, no tokens). Also in CLAUDE.md.
- GitHub Actions CI runs five jobs on every push and on pull requests to `main`: `npm run check`, a
  gitleaks secret scan, the database tests, the Edge Function tests and the dependency audit (D80). gitleaks scans the new commits on push and pull request runs, and the full history on the
  weekly (Mondays 04:00 UTC, from `main` only) and manual runs. Dependabot covers GitHub Actions
  only.
- Line endings are LF (`.gitattributes`). `tsconfig.json` is stable under Expo tooling (typed routes are off).
- Local database (PROMPT 007, `src/data`): expo-sqlite with Drizzle ORM, seven tables in migration
  `0000_init` (content versions, questions, forms, form items, attempts, user exams, outbox),
  and content, attempt and user exam repositories that validate every write and read. Tested in
  Jest on sql.js with the real migrations (D19). Only `src/data` may import storage modules (D20,
  lint). The app does not open the database yet.
- PROMPT 008 (`src/data`): migration `0001_outbox_dedupe` (outbox `dedupe_key`,
  `next_attempt_at`, `sent_at`, partial unique index on pending dedupe keys); the outbox repository
  (versioned `attempt.snapshot` events, coalescing, retry backoff; no sending until M6); the exam
  session service (start, resume, answer, clear, flag, submit, abandon, getResult) with atomic
  attempt plus outbox writes (D23), the effectiveNow clock policy (D24) and the default-deny
  access policy (D25); and `runDiagnostics`, which only the developer Diagnostics screen opens the
  database for. No exam screen uses the service yet (M3).
- PROMPT 020 (M6): `src/data/backend` signs every user in as a guest in the background, adds the first
  `profiles` row, and lets the user add an email with a 6-digit code in Settings > Account. The session is
  encrypted on the phone (D64) and a server key is refused (D65). Without `.env` settings the app works
  as before, with no backend. Study data is not sent yet. Diagnostics has a Backend section.
- Not set up yet: EAS, RevenueCat, Sentry, PostHog, Zustand, Maestro, sync.

## Known issues

- Process (PROMPT 014): commit `22f5b83` (the picker step counter test) was made while its full
  check was still running, and that check had failed: the new test did not typecheck. It does not
  pass `npm run check` on its own; `8fb7842` fixes it. Not amended, because history is only
  rewritten with the owner's approval. Do not repeat: commit only after reading the finished
  check's exit code.
- Development PC memory (PROMPT 014): with about 1 to 2 GB free, `npm run check` crashed Jest
  workers ("Jest worker ran out of memory") at Jest's default worker count. The checks for PROMPT
  014 ran the same four steps (typecheck, lint, format check, tests) with
  `npx jest --maxWorkers=3`. Nothing failed for a code reason. CI is unaffected.
- Slow synchronous tests: fixed in PROMPT 015. Three tests in `test/data/attemptResult.test.ts`
  (PROMPT 013) took 15 to 27 s each in PROMPT 014's full runs because they answered 90 questions
  with 90 separate saves. They now save all answers with one `applyActions` call (assertions
  unchanged): 2.2 s, 1.6 s and 0.7 s in a full run (0.4 s or less alone; the file 8.9 s alone, was
  44.5 s).
- The full-journey test (PROMPT 014) takes about 9 s alone and 11 s in a full run, under the
  20 s limit but the longest app test.

- PROMPT 010: Settings strings (including "Reset local data") are in the production bundle, like
  the gallery's; the features are unreachable there (`resetLocalData` is null and the section is
  hidden when `__DEV__` is false). Removing dev code from release builds is an M11 item.

- Contrast (D28): the owner decided the three failing design pairs on 2026-12-15 (radio icon uses
  `onSurfaceVariant`; yellow progress only with a visible value; hairline borders decorative). See
  D28. Meaningful borders, such as the review grid's unanswered state in M4, must reach 3:1 or have
  a second cue.
- The designs use Material Symbols Outlined; the bundled icon font is Material Icons, which has a
  slightly different (filled) look. Outline variants are used where they exist (`outlined-flag`,
  `lock-outline`, `info-outline`, `warning-amber`). Check the look in the gallery.
- The gallery and Diagnostics screens redirect home in production builds, but their code and text
  are still in the production bundle. Removing dev routes from release builds is an M11 item.
- Commit `dd01565` (components) does not pass its own tests on its own: its updated diagnostics
  test expects the gallery link added in the next commit (`8f57526`). The branch head passes.
  From PROMPT 009.1 every commit must pass `npm run check` on its own (CLAUDE.md).
- Flaky test (fixed in PROMPT 009.1): the first rendering test in a file paid React Native's
  lazy component loading inside its 5 s timeout; on a busy machine the first diagnostics test timed
  out and its late render then failed the next test. Components are now preloaded at file load
  (`test/helpers/preloadReactNative.ts`) and unexpected console errors or warnings fail tests
  (`test/setup/consoleGuard.ts`). See docs/TESTING.md.
- `npm audit` (2026-12-14): 22 moderate in total, 20 in runtime dependencies; none high or
  critical (minimatch/glob in Jest and Expo build tools). Accepted. CI fails only on high or
  critical findings in runtime dependencies. Recheck at each milestone and never use
  `npm audit fix --force`.
  - 2026-12-24: 22 moderate and 2 high (domutils, through css-select in react-native-svg). The two high
    domutils advisories are accepted until 2027-03-31 (D80); anything else high or critical still fails.
    The moderate jest findings appear in an audit without dev packages because expo-router lists
    @testing-library/react-native as an optional peer, which lists jest as one, so npm keeps them.
- The app icon and splash image are Expo template placeholders and must be replaced with ExamTwin
  artwork before any store build.
- `react-dom` is installed because Expo Router lists it as an optional peer; the web version is
  deferred (13.1) and not used.
- `react` and `react-dom` and `react-test-renderer` are pinned to 19.3.0 to match the SDK; newer
  patch releases need a matching SDK.
- Not yet run on a real phone by the agent; the owner verifies in Expo Go.
- CI and EAS must use Node 26 (see `.nvmrc`). CI already does.
- `supabase/functions` must be excluded from `tsconfig.json` in M6.
- Placeholder icons and the unused `expo-status-bar` dependency are to be handled in M3.
- PTCE subtopics are provisional (taken from the designs); `blueprintVerified` is `false` (D14). The domain
  weights and scored counts were checked against PTCB's outline v1.4 on 2026-12-28 and match (D14). The
  subtopics wait for the 24-area mapping (first M7 prompt).
- `supportEmail` in the Pharmacy field config (`support@examtwin.com`) is a placeholder until the
  domain is confirmed.
- The development questions in `exams/ptce/dev/` are AI-drafted and have not been checked by a
  pharmacist or CPhT. They must never be used for study or shipped (D18).
- `restoreSession` does not reject a stored session whose `startedAt` is later than `now`. The
  session service never passes such a time: it uses effectiveNow (D24), so a clock set back is
  lifted to the session's latest recorded time. Code that calls the engine directly must do the
  same.
- Typed routes (`experiments.typedRoutes` in `app.json`) are off. If they are turned on, `expo start`
  will add `.expo/types/**/*.ts` and `expo-env.d.ts` back to `tsconfig.json#include` and generate
  `expo-env.d.ts`. That change is expected and must be committed; `expo-env.d.ts` itself stays
  git-ignored, as Expo recommends. While typed routes are off, Expo removes those entries, which is
  why `tsconfig.json` does not list them.

- Question ids are a primary key across all exams. Ids carry the exam prefix (D22), and importing
  an exam whose question ids are already used by another exam is still refused (nothing is
  written). An exam id that is itself a prefix of another (`fake` and `fake-two`) can still
  produce the same id; the import check catches that case.
- `attempts.form_id` has no foreign key, so re-importing content never deletes attempt history.
  Restoring an attempt whose form is no longer installed returns `content_missing`.
- Drizzle is pinned to the stable releases (drizzle-orm 0.45.4, drizzle-kit 0.31.11), per D21. The
  Drizzle Expo docs now install the 1.0 release candidate (`@rc`). Before any 1.0 upgrade, test that
  existing on-device databases migrate cleanly.
- Process (PROMPT 011 review): commit `d937b1d` was made after only a Prettier check, against the
  rule that every commit passes `npm run check`. Later full checks covered the same files. No
  history rewrite. Do not repeat: run the full `npm run check` before every commit.
- Question screen header (PROMPT 012.1): Jest has no layout engine, so the header's fit is checked
  with a width budget (390 pt and 375 pt). On a 320 pt phone (iPhone SE 1st generation) the title
  would have very little room. Check on a real small phone.
- If saving keeps failing until the time runs out, the changes still waiting in memory cannot be
  applied after the end time: the attempt is submitted with what was saved. The banner was shown
  the whole time.
- The 5-minute banner is shown once per attempt while the app runs (PROMPT 012.1); after the app
  restarts it can show once more for the same attempt (the session format is unchanged).
- Keep-awake (D44) is approved and built in PROMPT 014.
- Exams tab against design/exams (PROMPT 011): the in-progress card has no "minutes left",
  answered count or progress bar yet (PROMPT 012 and 013); completed rows have no "Review" button
  or time taken (results and review, PROMPT 013); the header's "Premium" badge for premium users
  waits for M8. The Go Premium card follows design/home_free_user's upsell card. Rows are in
  number order (the design's mixed order is sample data).
- Outbox sending (M6) must not lose a coalesced update: if a pending row is coalesced after
  `listDue` read it and before `markSent`, the newer payload would be marked sent unsent. The M6
  sender must check the payload it sent is still the stored one (for example by comparing it in
  the same transaction as `markSent`).
- The Diagnostics screen restores the `user_exams` rows exactly after its round trip and writes
  no other table. Opening it creates the on-device database file (`examtwin.db`) if it does not
  exist yet, which is expected.

## Carried items from reviews

From the PROMPT 004 review (approved with conditions):

- Question id pattern and text length limits in the question schema: done in PROMPT 006.

From the PROMPT 005 review (approved with conditions), done in PROMPT 006:

- An "abandoned" session status (PRD F1): `abandon`.
- JSON-safe sessions with a strict restore schema: `restoreSession`, `storedSessionSchema` (D17).
- Question id pattern and text length limits (also carried from PROMPT 004).

From the PROMPT 006 review (approved with conditions):

- Duplicate-option rule must keep letter case (Tall Man pairs such as hydrOXYzine and hydrALAZINE
  must be valid): done in PROMPT 007.
- Policy for a phone clock set back before a session's `startedAt`: PROMPT 008.
- Content style guide and a "correct option is the longest" check: M7.
- Confirm dilution calculations are in the 2026 PTCE outline: blueprint check (D14).
- Sample FED-D010's stem must ask which count method the DEA permits, not which is "required":
  fixed in the dev content in this review commit.

From the PROMPT 007 review: PROMPT 007 approved with conditions. Carried into PROMPT 008:

- Exam-prefixed question ids: done in PROMPT 008 (D22).
- On-device database proof: passed on 2026-12-15 (owner device check, all 7 Diagnostics checks
  PASS). M2 complete.

From the PROMPT 008 review: PROMPT 008 approved with conditions. Carried items:

- (a) M6, MANDATORY, DONE in PROMPT 021 (D61; recorded in PROMPT 025): outbox rows get a revision number, and
  `markSent` succeeds only if the revision matches, so an unsent newer snapshot is never marked as sent.
- (b) M4, DONE in PROMPT 011: `startSimulation` auto-submits an expired active session before
  starting, and returns a running one instead of refusing.
- (c) M10: the engine rejects a `startedAt` in the future when called directly.
- (d) A9 (light mode only for v1): DONE, approved by the owner on 2026-12-15 (docs/DECISIONS.md).

From the PROMPT 010 and 010.1 reviews: both approved (2026-12-15). Carried items:

- PROMPT 011, DONE: the DateTimePicker warning "`onChange` is deprecated" (seen in Metro): the exam
  date field now uses `onValueChange` and `onDismiss` (checked with the real library in Jest, and absent from
  the Metro log in the owner's phone check on 2026-12-17).
- PROMPT 014 polish: the tab pill uses the design's 4 pt vertical padding (`py-gutter-xs`; 2 pt
  today).
- PROMPT 014 polish (owner's iPhone check, 2026-12-17): the Go Premium card says "Go Premium"
  twice (its button should say something like "See plans"); Simulation 2 shows "Not downloaded"
  twice (badge and subtitle); Settings > Developer has a double divider between "Component
  gallery" and "Load development content".
- PROMPT 013 note (owner, 2026-12-17): completed simulation rows on Exams have no action yet;
  PROMPT 013 adds both Review and Retake.
- PROMPT 014 polish: Settings trailing values use the body font for text; monospace only for
  numbers and for dates written in numeric form.
- PROMPT 014 polish (PROMPT 012 approval, 2026-12-17): replace the exam footer's fixed width
  thresholds (390 and 360 pt) with an `onLayout` measurement of the real row, because at 390 pt
  the calculated margin is only 0.3 pt.
- PROMPT 014 polish list, in full: footer `onLayout` measurement; "Go Premium" said twice; "Not
  downloaded" said twice; the double divider in Settings > Developer; the tab pill's 4 pt
  padding; Settings trailing value fonts; the "Step 2 of 2" decision. All done in PROMPT 014,
  plus the "Weakest" tie rule and a Back to Exams button for a simulation not on the device.
- M11 beta: check the tab icons on an Android device (only iOS was checked).

From the PROMPT 006 review, the policy for a phone clock set back is done in PROMPT 008 (D24).

Still open:

- Production builds must fail if `EXPO_PUBLIC_FIELD_ID` is unset: M11 release checklist.
- Call the config loader at app startup: done in PROMPT 010 (the start-up sequence).

## Open risks

- Node 26 is new; some native or Expo tooling may lag. `.nvmrc` pins 26 and `engines` requires >=26.
- PRD open questions still unresolved: PTCE domain counts vs. the official PTCB outline, store
  prices, and whether the app name may include "PTCB" (trademark advice needed before launch).
- The `ExamTwin` brand and `com.examtwin.pharmacy` identifiers must be available in both stores.
- Branch protection on `main` is not enabled (decision A10: no paid GitHub plan for now). The
  branch-per-prompt rule and CI are the safeguard; revisit when a second developer joins.

## Pending owner decisions

- PROMPT 022's questions: decided on 2026-12-21. The details, words and layout are approved; "Save your progress
  with email" becomes enumeration-safe and old sent events go after 30 days (both PROMPT 023).
- PROMPT 020 decisions (A14, D64, D65, the Account section, the "backed up" wording): decided on
  2026-12-21. The owner is arranging the domain for Resend.
- PROMPT 018 decisions (D58, D59, rule choices, design differences): approved by the owner on
  2026-12-18 and by the reviewer on 2026-12-19. The plan card's place: decided in D60.
- PROMPT 017 decisions (D56, D57, design differences, deviations): approved on 2026-12-18.

- PROMPT 016 decisions (D51 to D54, design differences): approved on 2026-12-18. Whether real
  cards carry hints is decided in M7.
- "Step 1 of 2" in the exam picker design (PROMPT 010 report, section 9): decided on 2026-12-17:
  removed; the picker goes straight to Home (PROMPT 014).
- D29 to D31 (PROMPT 010): approved on 2026-12-16 (recorded in the PROMPT 011 review).
- D33 and D34 (PROMPT 011): approved on 2026-12-17. S4 (Exam Intro) approved as provisional;
  revisit in PROMPT 014.
- Decided by the owner for PROMPT 012 (PROMPT 011 review, 2026-12-17): only one simulation runs at
  a time, with Resume, End and start, or Cancel. Implemented in PROMPT 012 and recorded as D35.
- PROMPT 012: D35, D36, D37, S5 (provisional), the `scrim` token and the design-led choices were
  approved on 2026-12-17. D38 and D39 decided the same day (built in PROMPT 012.1).
- D40's hiding of the Previous and Next chevrons below 360 pt, the `destructive` Button variant
  and the escape gesture returning from the grid or calculator to the question: approved on
  2026-12-17 (PROMPT 012 approval).
- Keep-awake during a simulation: approved on 2026-12-17 (D44), built in PROMPT 014.
- PROMPT 010 additions to confirm: the exam body line on each picker card (PRD 170), the back
  button in the picker's change mode, the exam `fullName` and field `brandIcon` config keys, and
  Settings' provisional layout.
- The picker's "We'll set a daily study goal for you" sentence: resolved by the owner in PROMPT 011. It returned with F13 "Today's plan" in PROMPT 018.
