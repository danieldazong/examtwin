# exams/ptce/dev

**DEVELOPMENT CONTENT. AI-drafted, NOT reviewed. Never shipped to users. Replaced by the reviewed
bank in M7.**

- `dev-questions.json`: 92 PTCE-style questions with an empty `reviewed_by`. 90 are drafts (31
  Medications, 23 Patient Safety, 19 Order Entry, 17 Federal Requirements). 2 are retired drafts,
  PTCE-ORD-D015 and PTCE-ORD-D019 (PROMPT 026, D83): replaced under new ids (D43) and in no form, kept
  only so old answers still show the question they answered. Each question uses one of the 24 outline
  subtopics; only the retired ones keep a former subtopic (`rx-intake`).
- `dev-form-1.json`: one full development simulation (`PTCE-DEV-1`) that uses the 90 drafts, with 80
  scored items in the config's domain mix and 10 pretest items.
- `dev-flashcards.json` (PROMPT 016): 89 draft flashcards. Medications has 60, one brand and
  generic name pair each, so the free limit of 50 per deck can be seen. Patient Safety and Order
  Entry have 10 each and Federal Requirements 9 (the HIPAA card was removed in PROMPT 026), with
  simple well-established facts. All have `status: "draft"`.
- 8 of the 24 subtopics have no question yet (listed in `test/content/devContent.test.ts`); the app
  shows them as "No questions yet".

Purpose: exercise the exam engine and, later, the screens with realistic text lengths and
calculation questions. These questions have not been checked by a pharmacist or CPhT. Do not
use them to study, and never set them to `reviewed` or `live`.

Rules, enforced by `test/content/devContent.test.ts`:

- Every question passes the question schema and fits the PTCE config.
- Every flashcard passes the flashcard schema, fits the PTCE config and is a draft.
- The form passes `validateExamForm` against the PTCE config.
- No question is `reviewed` or `live`, and none has a `reviewed_by` value. Retired questions are in
  no form.
- Ids and stems are unique.
- No app code (`src/`) imports anything from this folder.

How it reaches a development build (PROMPT 011, decision D33): `exams/dev-content.ts` imports these
files under the alias `@dev-content`, which Metro resolves to them only when
`EXPO_PUBLIC_DEV_CONTENT=1` is set at bundle time (otherwise to `exams/dev-content.stub.ts`, which
exports `null`). Only `src/data/devContent.ts` may import the alias (ESLint), and it loads the
content only in development builds, from Settings > Developer. See the root README.
