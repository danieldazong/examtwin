# exams/ptce/dev

**DEVELOPMENT CONTENT. AI-drafted, NOT reviewed. Never shipped to users. Replaced by the reviewed
bank in M7.**

- `dev-questions.json`: 90 draft PTCE-style questions (31 Medications, 22 Patient Safety, 20 Order
  Entry, 17 Federal Requirements), all with `status: "draft"` and an empty `reviewed_by`.
- `dev-form-1.json`: one full development simulation (`PTCE-DEV-1`) that uses all 90 questions,
  with 80 scored items in the config's domain mix and 10 pretest items.
- `dev-flashcards.json` (PROMPT 016): 90 draft flashcards. Medications has 60, one brand and
  generic name pair each, so the free limit of 50 per deck can be seen. Patient Safety, Order
  Entry and Federal Requirements have 10 each, with simple well-established facts. All have
  `status: "draft"`.

Purpose: exercise the exam engine and, later, the screens with realistic text lengths and
calculation questions. These questions have not been checked by a pharmacist or CPhT. Do not
use them to study, and never set them to `reviewed` or `live`.

Rules, enforced by `test/content/devContent.test.ts`:

- Every question passes the question schema and fits the PTCE config.
- Every flashcard passes the flashcard schema, fits the PTCE config and is a draft.
- The form passes `validateExamForm` against the PTCE config.
- No question is `reviewed` or `live`, and none has a `reviewed_by` value.
- Ids and stems are unique.
- No app code (`src/`) imports anything from this folder.

How it reaches a development build (PROMPT 011, decision D33): `exams/dev-content.ts` imports these
files under the alias `@dev-content`, which Metro resolves to them only when
`EXPO_PUBLIC_DEV_CONTENT=1` is set at bundle time (otherwise to `exams/dev-content.stub.ts`, which
exports `null`). Only `src/data/devContent.ts` may import the alias (ESLint), and it loads the
content only in development builds, from Settings > Developer. See the root README.
