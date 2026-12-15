# Medical Exam Prep App: Product Requirements Document

Dec 2, 2026 · @Nouvrix Global

## 1. Overview

We are building a medical exam prep app for iPhone and Android. Users pick the exam they are studying for, practise it under real exam conditions, and get grounded feedback: every answer is explained, backed by a source and checked by an expert.

One codebase is released as a few apps, one per field, each holding several related exams:

- **Pharmacy app** (first release): PTCE at launch, then ExCPT. Companion app to the book *PTCB Exam Prep 2027–2028*.
- **Nursing app** (second release): NCLEX-RN first, then NCLEX-PN, ATI TEAS and HESI A2. Companion app to the NCLEX-RN book.
- More fields later (for example allied health) with no new code.

The rest of this document describes the engine and the Pharmacy app with the PTCE. Any exam-specific detail below (90 questions, 110 minutes, four domains) is the PTCE's config, not app code.

**Problem.** Candidates study from books but never feel the real exam: a fixed set of questions on a strict clock, with no feedback until the end. They walk in without knowing their pace or their weak domains.

**Goals**

1. Give a realistic exam experience for every exam we carry: same question count, timer, navigation and review flow as the real test.
2. Show users exactly where they are weak, by domain and subtopic, after every attempt.
3. Sell the books: each field app is the companion to our books for that field.
4. Keep users for years: people in one field take related exams one after another (TEAS, then NCLEX), and the field app grows with them.
5. Run every exam and every field app from one engine, so a new exam is a new question bank and config, not new code.

**Target users**

- Pharmacy technician students and working technicians in the US preparing for the PTCE (Pharmacy app).
- Nursing students and graduates preparing for entrance exams and the NCLEX (Nursing app, second release).
- Book buyers who want to practise on a screen instead of paper.
- Most users are ages 18–35 and study on their phones in short sessions.

**Success metrics (first 6 months)**

| Metric | Target |
| --- | --- |
| Book buyers who unlock the app | 30% or more |
| Users who finish at least one full simulation | 50% of sign-ups |
| Average simulations finished per active user | 5 or more |
| App store rating | 4.5 or higher |
| Content error reports per 1,000 questions answered | under 1 |

**Out of scope for the first release:** the Nursing app, AI tutor chat and social features. The engine is still built for many exams and fields from day one (section 7.1), so the Nursing app needs content and the NCLEX engine extensions, not a rebuild.

**Open question:** the brand. Pick one family name for all field apps (for example "\[Brand\] Pharmacy" and "\[Brand\] Nursing"), and keep the exam name first in each store title so it ranks in search (section 8.5).

## 2. Exam rules: PTCE (first exam)

Every exam the app carries gets its own copy of this section, written into its config file before its question bank is built. The PTCE is the first.

Every full simulation copies the PTCE format that took effect on January 6, 2026: 90 multiple-choice questions in 110 minutes, across four knowledge domains. Store all of these values in one config file so they can change without new code.

| Rule | Value in the app |
| --- | --- |
| Questions per simulation | 90 (80 scored + 10 unscored "pretest" items) |
| Time limit | 110 minutes, one countdown for the whole exam |
| Question type | Multiple choice, 4 options, one correct answer |
| Navigation | Move freely back and forth, flag questions, review screen before submit |
| Feedback during the exam | None. Answers and explanations show only after submit |
| Time runs out | Exam submits automatically |
| Calculator | Basic on-screen calculator available on every question |
| Pass mark shown to user | "Ready" band at 75% correct or higher (configurable estimate, not an official score) |

**Domain mix per simulation (80 scored questions)**

| Domain | Scored questions | Share |
| --- | --- | --- |
| Medications | 28 | 35% |
| Patient Safety and Quality Assurance | 19 | 24% |
| Order Entry and Processing | 18 | 22.5% |
| Federal Requirements | 15 | 19% |

The 10 unscored items are drawn from any domain and hidden among the 90. They are left out of the score, the same way the real exam works. The results screen tells the user which ones they were.

**Content changes in the 2026 outline:** new questions on the Drug Supply Chain Security Act (DSCSA) and more weight on Federal Requirements. The question bank must follow the 2026 outline only.

**Do not build** hot-spot, drag-and-drop or case-study question types. Some study sites claim the 2026 exam added them, but the PTCE is still all multiple choice.

**Open question:** the domain counts above come from third-party prep sites, and they do not all agree. Check them against PTCB's official PTCE Content Outline before loading the question bank, and update the config if they differ. PTCB does not publish how raw scores convert to its 1,000–1,600 scaled score, so the app must never show a fake scaled score.

## 3. Features

Version 1 has twelve features. The exam picker (F12) wraps all the others: every feature works on the exam the user has selected. P0 must ship at launch, P1 ships at launch if time allows, P2 waits for version 1.1.

| # | Feature | Priority | What it does |
| --- | --- | --- | --- |
| F12 | Exam picker | P0 | Choose an exam at onboarding, switch exams any time, progress kept separately per exam |
| F1 | Full Simulation mode | P0 | Fixed full-length exams (40 for the PTCE), timed and scored at the end |
| F2 | Practice mode | P0 | Untimed questions by domain, answer and explanation shown right after each one |
| F3 | Results and review | P0 | Score, per-domain breakdown, full answer review with explanations and sources |
| F4 | Unlock and paywall | P0 | Free tier, then full access by book redemption or a field subscription |
| F11 | Practice by subtopic | P0 | Practise one subtopic, such as Brand/Generic Names or Drug Interactions |
| F5 | Progress dashboard | P1 | Score history, weakest domains, readiness band |
| F6 | Random Exam generator | P1 | Deferred to v1.1. A new full-length exam built from the bank using the exam's domain mix |
| F7 | Report a problem | P1 | Button on every question to flag a wrong answer or typo |
| F9 | Question of the Day | P1 | One new question on the Home screen every day, with a daily streak |
| F10 | Flashcards | P1 | Flip cards built from each question's key fact, with "Got it" and "Again" piles |
| F8 | Study reminders | P2 | Deferred to v1.1. Daily push notification at a time the user picks |
| F13 | Today's plan | P1 | Ships in M5. A daily study goal on Home: a suggested number of practice questions and the next simulation, from the exam date and progress |

### F1. Full Simulation mode

- The user picks a simulation from the list (Simulation 1 to 40 for the PTCE; the count is set per exam). Each one always has the same 90 questions in the same order, so the book and the app match ("Simulation 12, question 34").
- Header shows question number ("34 of 90"), countdown timer and a Flag button.
- Bottom bar has Previous, Next and Review.
- Tapping an option selects it. Tapping another changes it. No right or wrong colour is shown during the exam.
- Review screen shows a 90-cell grid: answered, unanswered and flagged, each with its own icon and colour. Tap a cell to jump to that question.
- Submit asks for confirmation and warns how many are unanswered.
- At 10 minutes and 1 minute left, show a small banner.
- If the user leaves the app, the exam is saved and the timer keeps running. Reopening resumes where they left off.
- The user can quit a simulation. A quit attempt is saved as "Abandoned" and not scored.

### F2. Practice mode

- The user picks one domain or "All", and a set size of 10, 25 or 50.
- After each answer: green tick or red cross, the correct option highlighted, and the step-by-step explanation.
- Extra filters: "Only questions I got wrong", "Only flagged", "Only new".
- Practice uses the question pool outside the 40 fixed simulations first, so full exams stay fresh.

### F3. Results and review

- Top: percent correct on the 80 scored questions, the readiness band (Not ready, Getting close, Ready), and time used.
- A bar for each of the 4 domains with percent correct.
- A list of all 90 questions, filterable by Wrong, Flagged and Unscored. Each opens the question with the user's answer, the correct answer and the explanation.
- Button: "Retake my wrong answers" starts a practice set of only those questions.

### F4. Unlock and paywall

- Free, for every exam: 10 practice questions a day, Question of the Day, the first 2 simulations and 50 flashcards per domain.
- Locked items show a lock icon. Tapping one opens the paywall with the field plans and a note for book owners. Details are in section 8.

### F5. Progress dashboard

- Line of scores across all finished simulations.
- Weakest domain highlighted with a "Practise this domain" button.
- Counts: simulations finished, questions answered, average time per question against the real exam's pace of about 73 seconds.

### F6. Random Exam generator

- Builds a 90-question exam using the domain mix in section 2, avoiding questions the user has seen most recently.
- Shuffles answer options. Fixed simulations never shuffle.

### F7. Report a problem

- A flag icon on every question in review and practice opens a short form: reason (wrong answer, unclear, typo, other) and a comment box.
- Reports are saved to the database with the question ID for the content team.

### F9. Question of the Day

- A card on Home shows one question per day. Everyone gets the same question that day, picked from the live bank by date, so it can be shared on social media.
- Answering shows the explanation at once. Free users get it too, which brings them back daily.
- A streak counter ("5 days in a row") sits on the card. Missing a day resets it.
- The push reminder (F8) can say "Today's question is ready."

### F10. Flashcards

- Every question has a short flashcard: the front is a prompt ("Lipitor: generic name?") and the back is the answer with one line of context. Cards are written with the question, not generated in the app.
- Decks by domain and subtopic. Swipe or tap "Got it" or "Again".
- "Again" cards come back sooner in the same session and the next day. "Got it" cards come back after 3 days, then 7, then 21.
- Free users get 50 cards per domain. Full access unlocks all.

### F11. Practice by subtopic

- Practice setup (S9) lets the user pick a domain, then one or more subtopics inside it.
- Subtopics come from the exam config (section 7.1), for example under Medications: Brand/Generic Names, Therapeutic Equivalence, Interactions and Contraindications, Strengths and Dosage, Side Effects.
- The results screen and progress dashboard also show percent correct by subtopic, so users see exactly what to study.

### F13. Today's plan

Owner-approved (PROMPT 011). Ships in M5.

- A daily study goal shown on Home: a suggested number of practice questions for today and the next simulation to take.
- Worked out from the exam date (if one is set) and the user's progress on the current exam.
- When F13 ships, the exam picker's hint "We'll set a daily study goal for you" returns (it was dropped in PROMPT 010 because no such feature existed yet).

### F12. Exam picker

- Onboarding asks "Which exam are you studying for?" and lists the exams in this field app, each with its full name, a one-line description and its exam body (for example "PTCE · Pharmacy Technician Certification Exam").
- An exam marked "Coming soon" can be shown, with a "Notify me" button that saves the user's interest.
- Home shows the current exam's name at the top. Tapping it opens the picker to switch.
- Each exam has its own progress, attempts, flashcard schedule, streak and readiness band. Switching never mixes them.
- The picker also asks for the user's exam date (optional). Home then shows "23 days to your exam" and a suggested pace.
- A field app with one exam still shows the picker, so adding the second exam needs no redesign.

## 4. User flows and screens

A new user reaches their first question in under a minute: onboarding, then straight into Simulation 1, with sign-up asked only when they want to save results or unlock more.

&#91;embedded content: main user flow · install to results\]

Locked simulations route through the paywall first. Every exam ends at Results, where the user can review answers or retake only the ones they missed.

**Screen list**

| # | Screen | Main contents |
| --- | --- | --- |
| S1 | Splash and onboarding | 3 swipe cards: what the app does, how exams work, free vs full access. Then the exam picker (S16) |
| S16 | Exam picker | List of exams in this field app with name, description, exam body and "Coming soon" tags. Optional exam date |
| S2 | Home | Current exam name (tap to switch), days to exam, Question of the Day card with streak, next recommended simulation, readiness band, Continue button for an exam in progress, profile icon to Settings |
| S3 | Simulations list | Simulations for the current exam with status (Not started, In progress, Score %), lock icon on locked ones |
| S4 | Exam intro | The current exam's rules (for the PTCE: 90 questions, 110 minutes, no feedback until the end). Start button |
| S5 | Question screen | Question, options, timer, Flag, Previous, Next, Review, Calculator |
| S6 | Review grid | One cell per question with answered, unanswered and flagged states. Submit button |
| S7 | Results | Score, readiness band, domain and subtopic bars, "Review answers", "Retake wrong answers" |
| S8 | Answer review | One question at a time with user's answer, correct answer, explanation, source, Report button |
| S9 | Practice setup | Domain, subtopics, set size, filters |
| S10 | Practice question | Question with instant feedback, explanation and source |
| S11 | Progress | Score history line, domain and subtopic strengths, counts, streak, for the current exam |
| S12 | Paywall | Field plans (1, 3 and 12 months), what they cover, restore purchases, note for book owners |
| S13 | Book unlock (website only) | Choose the book, then the book challenge question and an input field |
| S14 | Account and settings | Sign in or out, current exam, exam date, reminders, text size, privacy policy, delete account |
| S15 | Flashcards | Deck list by domain and subtopic, then one card at a time with flip, "Got it" and "Again" |

**Bottom tabs:** Home, Simulations, Practice, Flashcards, Progress. Settings opens from the profile icon on Home.

**Sign-in:** email one-time code, Sign in with Apple and Google. A guest can take Simulation 1 without an account. Results are kept on the device and moved to the account when they sign up.

## 5. Data model

All content lives in a single question bank, and the 40 simulations are just ordered lists of question IDs pointing into it. Fixing a typo in one question fixes it everywhere.

### Question format (JSON, one object per question)

```json
{
  "id": "MED-0142",
  "exam": "ptce",
  "domain": "medications",
  "subtopic": "brand-generic",
  "question_type": "single_choice",
  "stem": "Which of the following is the generic name for Lipitor?",
  "options": ["Simvastatin", "Atorvastatin", "Rosuvastatin", "Pravastatin"],
  "correct_index": 1,
  "explanation": "Lipitor is atorvastatin, an HMG-CoA reductase inhibitor (statin) used to lower cholesterol. Statin generic names all end in -statin, so learn the brand pairs: Zocor = simvastatin, Crestor = rosuvastatin, Pravachol = pravastatin.",
  "flashcard": {
    "front": "Lipitor: generic name?",
    "back": "Atorvastatin. A statin that lowers cholesterol."
  },
  "difficulty": "easy",
  "source_ref": "FDA label, atorvastatin",
  "reviewed_by": "",
  "status": "draft",
  "version": 1
}
```

- `domain` is one of: `medications`, `federal_requirements`, `patient_safety`, `order_entry`.
- `status` is one of: `draft`, `reviewed`, `live`, `retired`. Only `live` questions appear in the app.
- Questions are written in batches and imported from a JSON or CSV file with a script, never typed into the database by hand.

### Database tables (Supabase Postgres)

| Table | Key columns | Purpose |
| --- | --- | --- |
| `fields` | id (pharmacy, nursing), name | One row per field app |
| `exams` | id (e.g. ptce, nclex\_rn), field\_id, name, exam\_body, status (live, coming\_soon), config\_version | One row per exam the engine supports |
| `questions` | id, exam\_id, domain, subtopic, question\_type, stem, options (jsonb), correct\_index, explanation, source\_ref, flashcard\_front, flashcard\_back, difficulty, status, version | The question bank |
| `exam_forms` | id, exam\_id, number, title, is\_free | The fixed simulations for each exam |
| `exam_form_items` | form\_id, position, question\_id, is\_pretest | Which question sits where in each simulation |
| `profiles` | user\_id, display\_name, created\_at, reminder\_time | One row per user |
| `user_exams` | user\_id, exam\_id, exam\_date, streak\_count, streak\_last\_date, is\_current | The exams each user studies, with their own date and streak |
| `entitlements` | user\_id, scope (field or exam), scope\_id, type (book, subscription), granted\_at, expires\_at (null for book), source\_ref | Who has full access, to what, and until when |
| `attempts` | id, user\_id, exam\_id, form\_id or null, mode (simulation, random, practice), started\_at, ends\_at, submitted\_at, status, score\_pct | One row per exam or practice session |
| `attempt_answers` | attempt\_id, question\_id, position, selected\_index, is\_flagged, is\_correct, answered\_at | Every answer the user gives |
| `daily_answers` | user\_id, exam\_id, date, question\_id, is\_correct | Question of the Day answers |
| `flashcard_reviews` | user\_id, question\_id, box (1–4), next\_due\_at, last\_result | Where each card sits in the review schedule |
| `exam_interest` | user\_id, exam\_id, created\_at | "Notify me" taps on coming-soon exams |
| `question_reports` | id, user\_id, question\_id, reason, comment, created\_at, resolved | Error reports from users |
| `book_challenges` | id, exam\_id, page, line, word\_number, answer, active | Questions used to prove book ownership |

`question_type` is `single_choice` for every PTCE question. The column exists so the Nursing app can add other types (section 7.1) without changing the table.

**Security rules:** turn on Row Level Security for every table. Users can only read and write their own `user_exams`, `exam_interest`, `daily_answers`, `flashcard_reviews`, `profiles`, `entitlements`, `attempts`, `attempt_answers` and `question_reports`. The `book_challenges.answer` column is never sent to the app; checking happens in a server function.

## 6. Exam engine logic

The engine is pure TypeScript with no UI code, so it can be unit-tested on its own before any screen exists. It has four jobs: build the exam, run the clock, save answers, score.

### 6.1 Building an exam

**Fixed simulation:** load the 90 rows of `exam_form_items` for that form, in `position` order. Options keep their stored order.

**Random exam:**

1. For each domain, pick the number of scored questions from the config (section 2).
2. Within a domain, prefer questions the user has never seen, then the ones seen longest ago. Never repeat a question inside one exam.
3. Pick 10 extra questions from any domain and mark them `is_pretest`.
4. Shuffle all 90 together, then shuffle the options of each question and store the new `correct_index` on the attempt.
5. If a domain does not have enough questions, show an error to the developer log and fill from the nearest domain. Never build an exam with fewer than 90.

### 6.2 The clock

- On start, save `started_at` and `ends_at = started_at + 110 minutes` to the attempt, on the device and the server.
- The timer shown is always `ends_at - now`. Never count down with a running counter, because phones pause apps in the background.
- When `now >= ends_at`, submit the attempt automatically, even if the app was closed. On next open, any in-progress attempt past its `ends_at` is submitted first.

### 6.3 Saving answers

- Every tap on an option or the Flag button writes to local storage at once.
- Sync to the server in the background every 15 seconds and on submit. If offline, keep a queue and sync when back online.
- On submit, lock the attempt. No changes after `submitted_at`.

### 6.4 Scoring

```text
scored_items = items where is_pretest = false        (80 items)
correct      = scored_items where selected_index = correct_index
score_pct    = correct / 80 * 100, rounded to 1 decimal
unanswered   = counted as wrong

for each domain:
    domain_pct = correct in domain / scored items in domain * 100

readiness band:
    score_pct >= 75          -> "Ready"
    65 <= score_pct < 75     -> "Getting close"
    score_pct < 65           -> "Not ready yet"
```

The band limits (75 and 65) live in the config file. Label the band "Estimated readiness" and never call it a scaled score or a PTCE score.

**Practice mode** uses the same scoring but has no pretest items, no clock and shows feedback after each answer.

### 6.5 Required unit tests

- A random exam always has 90 unique questions with the right count per domain.
- Pretest items never change the score.
- An unanswered question counts as wrong.
- Shuffled options still score correctly.
- An attempt with `ends_at` in the past is auto-submitted on load.
- Score for all correct = 100, all wrong = 0, 60 of 80 correct = 75.0.

## 7. Tech stack and architecture

One Expo (React Native) codebase ships to iPhone, Android and the web. The question bank lives on the phone so exams work offline, and Supabase handles accounts, sync and unlocks.

| Layer | Choice | Why |
| --- | --- | --- |
| App framework | Expo SDK (latest), React Native, TypeScript | One codebase for iOS, Android and web |
| Navigation | Expo Router | File-based screens, simple tabs |
| State | Zustand | Small and easy for the exam session state |
| Local storage | expo-sqlite | Holds the question bank and in-progress attempts offline |
| Backend | Supabase (Postgres, Auth, Edge Functions, Storage) | Accounts, sync, unlock checks, content updates |
| Payments | RevenueCat with Apple and Google in-app purchases | One API for both stores, handles restore purchases |
| Analytics | PostHog or Firebase Analytics | Funnel from install to first finished simulation |
| Crash reports | Sentry | Catch bugs after launch |
| Push | Expo Notifications | Study reminders (P2) |
| Builds | EAS Build and EAS Submit | Build and send to the stores from the command line |

**How content reaches the phone**

1. The content team marks questions `live` in Supabase.
2. A script exports all live questions and simulation forms into one versioned file (for example `bank-v12.json`) and uploads it to Supabase Storage.
3. On launch, the app checks the latest bank version. If newer, it downloads the file and loads it into SQLite.
4. Only the free content ships inside the app, so it works on first open without internet. The premium bank is downloaded after an access check (section 13, D1).

**Folder structure**

```text
/app                 Expo Router screens (tabs, exam, results, paywall)
/src/engine          exam builder, timer, scoring (pure TypeScript + tests)
/src/data            SQLite access, sync queue, Supabase client
/src/store           Zustand stores
/src/components      QuestionCard, OptionButton, Timer, ReviewGrid, DomainBar
/src/config          loads the active exam from /exams (section 7.1)
/exams               one folder per exam: config and first bank
/fields              one folder per field app: branding, products, exam list
/supabase            migrations, RLS policies, edge functions
/scripts             import-questions.ts, export-bank.ts, validate-bank.ts
```

### 7.1 One engine, many exams, a few field apps

Nothing about any exam or field is written into the app code. Exams live in `/exams`, one folder each. Field apps live in `/fields`, one folder each, and simply list which exams they carry. The same code builds every field app.

```text
/exams/ptce/
    exam.config.ts      name, exam body, questions, minutes, domains, subtopics, band limits
    bank-v1.json        first question bank shipped inside the app
/exams/nclex_rn/        (Nursing app, second release)
/fields/pharmacy/
    field.config.ts     app name, bundle ID, icon, colours, store IDs,
                        RevenueCat products, exams: ["ptce"]
/fields/nursing/
    field.config.ts     exams: ["nclex_rn", "nclex_pn", "teas", "hesi_a2"]
```

**Example config**

```ts
export const examConfig = {
  id: "ptce",
  field: "pharmacy",
  format: "fixed",
  examBody: "Pharmacy Technician Certification Board",
  name: "PTCE",
  totalQuestions: 90,
  unscoredQuestions: 10,
  minutes: 110,
  optionsPerQuestion: 4,
  freeSimulations: [1, 2],
  readinessBands: { ready: 75, close: 65 },
  domains: [
    { id: "medications", name: "Medications", scored: 28,
      subtopics: ["brand-generic", "therapeutic-equivalence", "interactions", "strengths-dosage", "side-effects"] },
    { id: "patient_safety", name: "Patient Safety and Quality Assurance", scored: 19, subtopics: [] },
    { id: "order_entry", name: "Order Entry and Processing", scored: 18, subtopics: [] },
    { id: "federal_requirements", name: "Federal Requirements", scored: 15, subtopics: [] }
  ]
};
```

Fill in the empty subtopic lists from the PTCB content outline.

**Exam styles the engine must support.** The PTCE is a fixed-length test of single-choice questions, and that is all the first release needs. The NCLEX-RN works differently: the test length changes with how the user answers, and it uses other question types such as select-all-that-apply. Build the engine so these can be added without a rewrite:

- Every question carries `question_type`. Scoring and the question screen look up a handler per type. Launch with `single_choice` only.
- Every exam config carries `format`: `fixed` for the PTCE. The exam builder and timer read it. An `adaptive` format for the NCLEX is a planned engine extension in Phase 7, not a launch feature.
- Do not promise NCLEX simulations until Phase 7 is built and tested.

**Rules for the build**

- The engine, screens and scoring read every exam value from the selected exam's config. A search for "90", "110" or "PTCE" in `/src` should find nothing.
- Each field app is its own store listing, built with its own EAS build profile (`eas build --profile pharmacy`), with its own name, icon and screenshots.
- One Supabase project serves all field apps. Every exam-specific row carries `exam_id`, and access is checked per exam and per field.
- The exam picker (F12) shows only the exams listed in the current field config.

## 8. Monetization and the book unlock

Book buyers redeem their access on the website, not inside the iOS or Android app, and then sign in to the app with the same account. Apple's rule 3.1.1 forbids apps from using their own mechanisms such as license keys or QR codes to unlock content, and App Review has rejected apps that let users type a code to unlock content.

### 8.1 Access levels

| Level | What the user gets | How they get it |
| --- | --- | --- |
| Free | For every exam in the app: 10 practice questions a day, Question of the Day, the first 2 simulations, 50 flashcards per domain, results and review | Install the app. No credit card |
| Book access | Everything for the one exam the book covers, permanently | Book redemption on the website |
| Field plan | Everything for every exam in this field app, while the plan is active | 1-month, 3-month or 12-month subscription |

| Plan | Type | Who it suits |
| --- | --- | --- |
| 1 month | Auto-renewing subscription | Users with an exam date coming up soon |
| 3 months | Auto-renewing subscription, lower price per month | The typical study period. Mark it "Most popular" and select it by default |
| 12 months | Auto-renewing subscription, lowest price per month | Users taking several exams in the field, such as TEAS then NCLEX |

This copies what works in the market. The leading single-exam apps sell 1-, 3- and 12-month plans per exam (for example, one HESI A2 app charges $9.49, $23.99 and $59.99), and give 10 free questions a day with no credit card. Pocket Prep bundled its exams by industry and sells one subscription per industry app. A field plan does the same: one price covers every exam in that app. Each field app has its own RevenueCat entitlement (`pharmacy_full`, `nursing_full`).

**Open question:** the prices. Check what the top PTCB apps charge in both stores, then set prices in RevenueCat so they can change without a new build.

### 8.2 Book redemption flow (website)

Amazon KDP prints identical copies, so each book cannot carry its own unique code. Proof of ownership uses a "book challenge" instead.

1. The book's opening pages print a short web address (for example `yoursite.com/redeem`) and a line telling the reader to keep the book nearby.
2. The redeem page asks the user to sign up or sign in, then to choose their book from a list (each book unlocks one exam).
3. It then shows one random challenge from `book_challenges`, such as "Type the 3rd word of line 5 on page 147."
4. A Supabase Edge Function checks the answer, ignoring capital letters and extra spaces. On success it adds an `entitlements` row with `type = book`.
5. The page says "Done. Open the app and sign in with this email."
6. Limits: 5 wrong answers per hour per account, and one book redemption per account.
7. Keep at least 50 active challenges. Change them for each new edition of the book.

### 8.3 In-app purchase flow

- The paywall (S12) shows the three plans through RevenueCat, with the 3-month plan selected by default, plus "Restore purchases".
- On purchase, RevenueCat calls a Supabase webhook that adds an `entitlements` row with `type = subscription` (with `expires_at`) for that field.
- The app checks access with one function, `hasFullAccess(user)`, which returns true if the user has an entitlement for the current exam, or for the field that exam belongs to, where expires\_at is empty or in the future. When a subscription renews or is cancelled, the RevenueCat webhook updates expires\_at. Every locked screen uses this single check.

### 8.4 What the app may say about the book

- In the store apps, the paywall can say "Already own the book? Sign in with the account you used to redeem it." It should not show a code box or a redeem link. Confirm the exact wording against the current App Store and Google Play rules before submitting.
- The web version of the app can show the redeem page directly.

**Open question:** Google Play has its own payment rules. Check them before launch, and use the same website-redemption approach on Android to stay safe.

### 8.5 Store listings

Store search leans heavily on the app's name, which is why the single-exam apps rank well. Each field app keeps the main exam name first in its title and puts the other exams in the subtitle and keywords.

| Field app | Store title (example) | Subtitle (example) |
| --- | --- | --- |
| Pharmacy | PTCB PTCE Prep 2027: \[Brand\] | Pharmacy Tech Practice Exams |
| Nursing | NCLEX RN Prep 2027: \[Brand\] | NCLEX-PN, TEAS, HESI A2 Practice |

- Screenshots: one bold headline per screen ("40 Full-Length Exams", "Real Exam Timer", "Score by Domain", "Expert-Reviewed Answers").
- Update the year in the title every autumn, as competitors do.
- Each listing carries the disclaimer for the exam bodies it names (section 9).

## 9. Content and legal requirements

The app is only as good as its questions, and a wrong drug fact in a pharmacy app is a real harm. No question goes `live` until a qualified person has checked it.

**Content rules**

- Every question is original. Never copy or rebuild questions from the real PTCE, from PTCB's official practice exam or from other prep books.
- Every question maps to one domain and one subtopic of the 2026 PTCE Content Outline.
- Every explanation says why the right answer is right and why the most tempting wrong answer is wrong.
- Drug facts (brand and generic names, classes, schedules, doses) are checked against a primary source, such as the FDA label or the DEA schedule list, and the source is saved in `source_ref`.
- A qualified expert in the exam's field reviews every question before it is set to `live`, and their name goes in `reviewed_by`.
- AI can draft questions, but AI-drafted questions follow the same review rule with no exceptions.
- Run `validate-bank.ts` before every export. It checks: 4 options, one `correct_index` between 0 and 3, no duplicate stems, no empty explanation, domain counts per simulation match the config.

**Who reviews each exam:** a pharmacist or certified pharmacy technician (CPhT) for pharmacy exams, and a registered nurse for nursing exams. "Expert-reviewed" is a promise in the store listing, so an exam whose questions are not reviewed stays "Coming soon".

**Wording to use and avoid (app, store listing, book cover)**

| Avoid | Use instead |
| --- | --- |
| "Real exam questions" | "Realistic exam-style practice questions" |
| "Guaranteed pass" | "Practise under real exam conditions" |
| "PTCE score" or "scaled score" | "Estimated readiness" |
| "Official" anything | No claim of being official |

**Disclaimer** (in onboarding, Settings, store listing and the book):

> PTCB, PTCE and CPhT are trademarks of the Pharmacy Technician Certification Board. This app is not affiliated with or endorsed by PTCB. Practice questions are original and are not actual exam questions. Results are estimates and do not predict your official score.

Each exam needs its own version of this disclaimer naming its exam body and trademarks (for example NCSBN for the NCLEX). Store them in the exam config and show the right one for the selected exam.

**Other legal items**

- Privacy policy and terms of use, linked in Settings and the store listing.
- "Delete my account" in Settings, which removes all the user's data. Apple requires this for apps with accounts.
- No ads, and no selling of user data.

**Open questions:** whether the app name can include "PTCB" (the stores may reject trademarked names, so a safer name is something like "Pharmacy Tech Test Simulator"). Get legal advice on trademark use before launch.

## 10. Non-functional requirements

The exam must never lose a user's answers, even if the phone dies or goes offline mid-test.

| Area | Requirement |
| --- | --- |
| Offline | Simulations, practice, results and review all work with no internet. Sync happens when the connection returns |
| Reliability | Every answer saved locally within 100 ms of the tap. Zero lost answers on app crash or force-close |
| Speed | App opens to Home in under 2 seconds on a mid-range phone. Moving between questions feels instant (under 100 ms) |
| Devices | iOS 16+ and Android 10+, phones first. Works on tablets in portrait. Web version for desktop study |
| Accessibility | Supports system text size up to 200%, screen readers (VoiceOver, TalkBack). Light mode only in v1; dark mode is planned for v1.1 (A9). Right and wrong are shown with icons (tick and cross), not colour alone. Tap targets at least 44 x 44 points |
| Security | Supabase Row Level Security on every table. Book challenge answers checked only on the server. No secrets in the app bundle |
| Privacy | Collect only email, name and study data. No ads, no tracking across apps |
| Content updates | New or fixed questions reach users without an app store update (section 7) |
| Monitoring | Sentry for crashes, analytics events for: install, first question, first simulation finished, paywall viewed, purchase, book redeemed |

## 11. Build phases

Build in six phases, each finished and tested before the next starts. The exam engine comes first because everything else depends on it.

1. **Phase 1: Project setup and exam engine**
   - Expo project with TypeScript, Expo Router, folder structure from section 7.
   - `/exams/ptce/exam.config.ts` and `/fields/pharmacy/field.config.ts` (section 7.1). The engine reads everything from the selected exam's config, with a handler per `question_type` and per `format`.
   - The engine in `/src/engine`, and 50 sample PTCE questions (with flashcards) in a local JSON file. Add a second fake exam with 20 questions and a different question count and timer, used only in tests.
   - Done when: all unit tests in section 6.5 pass for both exams, with no exam values in `/src`.
2. **Phase 2: Exam picker and exam screens**
   - Exam picker S16 and the current-exam switcher on Home.
   - Screens S4 to S8: exam intro, question screen, review grid, results, answer review.
   - Local SQLite saving and resume, with progress stored per exam.
   - Done when: a user can pick an exam, take a full simulation, leave mid-way, resume, and see a score, all offline. Switching exams shows separate progress.
3. **Phase 3: Practice, flashcards, daily question and progress**
   - Screens S1 to S3, S9 to S11 and S15, plus bottom tabs.
   - Subtopic practice (F11), Question of the Day with streak (F9), flashcards with the review schedule (F10), 10 free questions a day.
   - Done when: practice works by domain and subtopic, flashcards come back on schedule, the daily question changes at midnight local time, and the progress screen shows real data for the current exam.
4. **Phase 4: Accounts, sync and content pipeline**
   - Supabase tables, RLS policies, sign-in (S14), background sync queue.
   - Scripts: `import-questions.ts`, `validate-bank.ts`, `export-bank.ts` (per exam), and bank download on launch.
   - Done when: a guest's results move to their new account, and a fixed question reaches the app without a new build.
5. **Phase 5: Paywall, field plans and book redemption**
   - RevenueCat with 1-, 3- and 12-month products for the Pharmacy app, restore, webhook to `entitlements` with `expires_at`, paywall S12, website redeem page and edge function.
   - Done when: each sandbox plan unlocks every exam in the field app, an expired subscription locks them again, and a book challenge unlocks only that book's exam.
6. **Phase 6: Pharmacy app launch**
   - Load the reviewed PTCE bank and build its 40 simulation forms.
   - Test on 3 real phones (one older Android, one recent Android, one iPhone).
   - Store listings (section 8.5), screenshots, privacy policy, disclaimer.
   - Done when: `validate-bank.ts` passes, 10 beta users each finish a simulation with no crash, and the Pharmacy app passes store review.
7. **Phase 7: Nursing app**
   - Engine extensions: select-all-that-apply and other NCLEX question types, and the `adaptive` exam format.
   - `/fields/nursing/` config, NCLEX-RN config and reviewed bank, its own store listing and RevenueCat products.
   - Done when: an NCLEX-RN simulation runs end to end with the new question types, the PTCE tests still pass, and the Nursing app passes store review.

## 12. Claude Code prompts

Save this PRD as `PRD.md` in the project root, then paste one prompt per phase. Each prompt points Claude Code back to the PRD so it builds to the spec, not from memory.

**Phase 1**

```text
Read PRD.md fully. Set up a new Expo app with TypeScript and Expo Router using the folder structure in section 7. Create /exams/ptce/exam.config.ts and /fields/pharmacy/field.config.ts as described in section 7.1, using the PTCE values from section 2. Build the exam engine in src/engine exactly as described in section 6 (exam builder, timer based on ends_at, scoring, readiness band), with a handler per question_type and per exam format. Only single_choice and fixed are needed now, but the structure must allow more. The engine must read every exam value from the selected exam's config: no hard-coded 90, 110 or PTCE anywhere in src. Create 50 sample PTCE questions with flashcards in the JSON format from section 5, plus a second fake test exam with 20 questions, 30 minutes and 2 domains. Write unit tests for every case in section 6.5, run them against both exams and make them pass. Do not build any screens yet.
```

**Phase 2**

```text
Read PRD.md sections 3 (F1, F3, F12), 4 and 10. Build the exam picker S16 (showing only exams in the current field config) and a current-exam switcher on Home. Then build screens S4 to S8 using the engine from phase 1. Save every answer and flag to expo-sqlite immediately, stored per exam. If the app is closed mid-exam, it must resume on reopen, and an exam past its ends_at must auto-submit. Use icons as well as colour for answer states. Show me how to test a full simulation on my phone, and how to check that switching exams keeps progress separate.
```

**Phase 3**

```text
Read PRD.md sections 3 (F2, F4, F5, F6, F9, F10, F11) and 4. Build screens S1 to S3, S9 to S11 and S15, and the bottom tabs. Everything works on the currently selected exam. Practice mode works by domain and subtopic and shows feedback and the source after each answer. Free users get 10 practice questions a day per exam. Add Question of the Day on Home with a streak counter per exam, picked from that exam's bank by date so everyone gets the same question. Add flashcards with Got it / Again and the review schedule in F10. The progress screen reads real attempts from SQLite. Add the Random Exam generator from section 6.1 with tests.
```

**Phase 4**

```text
Read PRD.md sections 5, 7 and 10. Create Supabase migrations for every table in section 5 with Row Level Security. Add sign-in (email one-time code, Apple, Google), a background sync queue, and moving guest results to a new account. Write scripts/import-questions.ts, validate-bank.ts and export-bank.ts, and make the app download a newer bank file on launch.
```

**Phase 5**

```text
Read PRD.md section 8 carefully, including the App Store rule about unlock codes. Add RevenueCat with three subscriptions for the Pharmacy field app (1 month, 3 months, 12 months) that all unlock one entitlement called pharmacy_full, read from /fields/pharmacy/field.config.ts, plus restore purchases. Add a webhook that writes field-scoped rows to entitlements with expires_at. Add a single hasFullAccess(user, exam) check that returns true for an active field plan covering the exam or a book entitlement for that exam, and use it on every locked screen. Build the paywall with the 3-month plan selected by default. Build the website redeem page (choose your book, then the book challenge) and a Supabase Edge Function with the rate limits in 8.2. Do not add a code-entry box inside the iOS or Android app.
```

**Phase 6**

```text
Read PRD.md sections 8.5, 9 and 11. Import the reviewed PTCE question bank, run validate-bank.ts and fix every error it reports. Build the 40 PTCE simulation forms with the domain counts from the config and mark Simulations 1 and 2 as free. Add the PTCE disclaimer from section 9 to onboarding and Settings. Prepare the EAS build profile "pharmacy" for iOS and Android and give me a launch checklist, including the store title and subtitle from section 8.5.
```

**Phase 7**

```text
Read PRD.md sections 7.1 and 11 (Phase 7). Extend the engine for the NCLEX-RN: add a select_all_that_apply question type (all-or-nothing scoring unless the config says otherwise), its question screen with checkboxes, and an adaptive exam format as a new handler, without changing how the PTCE works. Create /fields/nursing/field.config.ts and /exams/nclex_rn/exam.config.ts. Run the full test suite for every exam. Prepare the EAS build profile "nursing" and its RevenueCat products.
```

## 13. Engineering decisions (senior review)

These decisions come from an architecture review of sections 1–12. **Where this section conflicts with an earlier section, this section wins.**

| # | Decision | Why |
| --- | --- | --- |
| D1 | Only free content ships inside the app. The premium bank is downloaded after a server-side access check, through a short-lived signed URL from a private Supabase Storage bucket, and stored in the app's private storage (no on-device encryption: the key would have to live on the phone, so it adds complexity without real protection). It is deleted from the phone when access ends | A bank shipped in the app bundle can be unzipped and copied by anyone. The questions are the product |
| D2 | The server is the source of truth for access. RevenueCat decides store subscriptions; a verified webhook writes them to `entitlements`. Book access is written only by the redemption edge function. The app can read `entitlements` but never write it | A check that lives only in the app can be bypassed |
| D3 | Every user gets a Supabase anonymous account on first launch. Signing in later (email one-time code, Apple or Google) links to that same account. No magic links | Guests sync from day one and nothing is lost at sign-up. Magic links depend on deep links that often break on phones; a 6-digit code does not |
| D4 | Offline-first sync: the phone's SQLite database is the working copy. Every change goes into a local outbox with a client-generated UUID and is sent with idempotent upserts. Answers are append-only; settings use last-write-wins on `updated_at` | Exams must work offline, and retries must never create duplicates |
| D5 | One Git repository: the Expo app at the root with all code in `/src` (routes in `/src/app`), plus `/exams`, `/fields`, `/supabase`, `/website`, `/scripts`, `/design`. Database types are generated with `supabase gen types` | One place for everything, and the app's types always match the database |
| D6 | All exam configs, field configs and question files are checked with `zod` schemas, at import time and when the app loads them | A typo in a config must fail loudly in testing, not silently in a user's exam |
| D7 | Security baseline: only public keys in the app (`EXPO_PUBLIC_` variables: Supabase anon key, RevenueCat public keys, PostHog key, Sentry DSN). The service role key lives only in edge function secrets. Row Level Security on every table, denying by default. Webhooks check a shared secret. Edge functions validate all input with `zod`. No personal data or question text sent to analytics; Sentry scrubs emails | Standard protection for user data and payments |
| D8 | Two Supabase projects: `examtwin-dev` (free, separate organization) and `examtwin-prod` (Pro). EAS build profiles point to the right one | Testing never touches real users' data. Supabase cannot mix free and paid projects in one organization |
| D9 | Testing: Jest unit tests for the engine and data layer, React Native Testing Library for key screens, Maestro end-to-end flows (take an exam, resume after closing, review answers), and SQL tests for the security rules. GitHub Actions runs type checks, lint and tests on every push | Catches breakage before it reaches a build |
| D10 | Releases: EAS Update channels per profile, with `runtimeVersion` set by fingerprint so over-the-air updates only reach compatible builds. Version numbers follow semver | Prevents an update from crashing older installs |
| D11 | State: Zustand holds only screen and session state. All saved data goes through a repository layer over SQLite. All user-facing text lives in one strings file | Clear separation, easier tests, and ready for other languages later |
| D12 | Dependencies are added with `npx expo install` so versions match the Expo SDK. No new package without a reason stated to the owner | Fewer broken builds and smaller security risk |

### 13.1 Approved scope and additions (owner approval, 11 Dec 2026)

**Stack additions:** Drizzle ORM over expo-sqlite for typed local queries and local migrations; Astro (static) on Cloudflare Pages for the website; Resend as Supabase's SMTP provider for auth emails. Package manager: npm.

**Deferred to v1.1 (not built in the first release):** Random Exam generator (F6), study reminders (F8), the "Notify me" button and `exam_interest` table, dark mode (A9), a web version of the app, tablet layouts. The app is phone-only at launch (iOS `supportsTablet: false`).

**Identity:** brand ExamTwin. Pharmacy app bundle ID and package name `com.examtwin.pharmacy`. Store accounts are business (organization) accounts under Nouvrix Med Publishers.

**Launch content:** all 40 PTCE simulations reviewed and live at launch, as the book promises.

**Infrastructure:** `examtwin-prod` on Supabase Pro ($25/month) and `examtwin-dev` on a free plan in a separate organization.

**Documentation:** the PRD lives at `docs/PRD.md`. The repository also keeps `README.md`, `CLAUDE.md`, `CHANGELOG.md`, `.env.example` and `docs/ARCHITECTURE.md`, `ROADMAP.md`, `DEVELOPMENT_STATUS.md`, `SECURITY.md`, `DECISIONS.md`, `TESTING.md`, `DEPLOYMENT.md`. All prompts that say "PRD.md" mean `docs/PRD.md`.

**Added requirements:**

- Every data-driven screen has loading, empty, error, offline and (for premium content) downloading states.
- Day boundaries (daily question, streaks, the 10-a-day free limit) use the user's local midnight. All stored timestamps are UTC.
- Subscription lifecycle: billing grace periods, refunds and revocations arrive through the RevenueCat webhook. When access ends, premium content is removed from the phone.
- Account deletion: one server function deletes all user rows and the auth user, reachable from the app and the website, completed within 30 days of the request.
- Retention: resolved error reports kept 12 months; analytics contain no personal data.
- Content operations: the question spreadsheet is the master source; error reports are triaged weekly in the Supabase dashboard. No admin app in the first release.

## Sources

- [PTCE 2026 blueprint changes and format](https://open-exam-prep.com/blog/ptce-2026-blueprint-dscsa-new-question-formats.md)
- [2026 PTCE domain question counts](https://open-exam-prep.com/blog/ptce-2026-changes-new-blueprint)
- [PTCE 2026 update overview](https://uniontestprep.com/ptcb-exam)
- [Apple App Store Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
- [Apple guideline update on license keys and QR codes (3.1.1)](https://apple.co/3z61NuT)
- [App Review rejection for code-based unlocks](https://developer.apple.com/forums/thread/120693)

* [Pocket Prep: consolidating 100+ exam apps into industry apps](https://www.pocketprep.com/posts/pocket-prep-launches-new-app-experience/)
* [Higher Learning Technologies app portfolio (AppBrain)](https://www.appbrain.com/dev/Higher+Learning+Technologies+Inc/)
* [HESI A2 Mastery: plan prices](https://apps.apple.com/us/app/id990746244)
* [ATI TEAS Mastery: free daily questions](https://apps.apple.com/us/app/teas-mastery-test-version-6/id911128301)
