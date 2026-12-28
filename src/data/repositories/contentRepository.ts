import { and, asc, eq, inArray, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';

import {
  contentIdSchema,
  findDuplicates,
  formatZodIssues,
  positiveInt,
  slugSchema,
} from '@/config/schemas/common';
import { examConfigSchema, type ExamConfig } from '@/config/schemas/examConfig';
import { examFormSchema, type ExamForm } from '@/config/schemas/examForm';
import { questionSchema, validateQuestionForExam, type Question } from '@/config/schemas/question';
import { validateExamForm } from '@/engine';

import type { AppDatabase } from '../db/database';
import { contentVersions, examFormItems, examForms, questions } from '../db/schema';
import {
  chunk,
  DATABASE_ERROR_MESSAGE,
  failure,
  isEpochMs,
  parseJson,
  type Clock,
  type Failure,
} from './shared';

export const CONTENT_TIERS = ['free', 'premium'] as const;
export type ContentTier = (typeof CONTENT_TIERS)[number];

export type ContentErrorCode =
  | 'invalid_input'
  | 'unknown_exam'
  | 'invalid_exam_config'
  | 'invalid_content'
  | 'database_error'
  | 'invalid_stored_data';

export type ContentFailure = Failure<ContentErrorCode>;

/** A full question bank for one exam: every question and every fixed form. Untrusted. */
export interface ExamContent {
  readonly questions: readonly unknown[];
  readonly forms: readonly unknown[];
}

export interface ContentVersion {
  readonly examId: string;
  readonly bankVersion: number;
  readonly tier: ContentTier;
  readonly installedAt: number;
}

export interface FormSummary {
  readonly id: string;
  readonly examId: string;
  readonly number: number;
  readonly isFree: boolean;
}

/** One question of an exam as practice sees it: ids only, no text (PROMPT 015). */
export interface QuestionIndexEntry {
  readonly id: string;
  readonly domainId: string;
  readonly subtopicId: string;
  /** The ids of the forms the question is in (empty if it is in none). */
  readonly formIds: readonly string[];
  /**
   * Retired (replaced under a new id, D43): kept so old answers and results still read it, never
   * offered again (PROMPT 026).
   */
  readonly retired: boolean;
}

export interface InvalidStoredQuestion {
  readonly id: string;
  readonly problems: readonly string[];
}

export interface QuestionsReadResult {
  readonly ok: true;
  /** Valid questions, in the order requested (duplicates removed). */
  readonly questions: readonly Question[];
  /** Requested ids with no stored row (or not a valid id). */
  readonly missing: readonly string[];
  /** Stored rows that failed validation. They are reported here and never returned as questions. */
  readonly invalid: readonly InvalidStoredQuestion[];
}

export interface ContentRepository {
  /**
   * Validates the whole bank (every question and every form against the exam config), then
   * replaces the exam's questions, forms and content version in one transaction. On any problem it
   * writes nothing and lists every problem.
   */
  replaceExamContent(
    examId: string,
    content: ExamContent,
    bankVersion: number,
    tier: ContentTier,
  ):
    | { readonly ok: true; readonly questionCount: number; readonly formCount: number }
    | ContentFailure;
  /**
   * Development content only (D18, D33): validates the questions and forms exactly as
   * replaceExamContent does, requires every question to be a draft (or a retired draft in no form,
   * PROMPT 026), then inserts or updates them
   * by id in one transaction. Other questions and forms of the exam, and the content version, are
   * left alone. Loading the same content twice gives the same rows.
   */
  upsertDraftContent(
    examId: string,
    content: ExamContent,
  ):
    | { readonly ok: true; readonly questionCount: number; readonly formCount: number }
    | ContentFailure;
  /**
   * Development content only: deletes every draft question and retired draft (any exam, PROMPT 026)
   * and every form that uses one,
   * in one transaction. Returns the deleted form ids so their attempts can be deleted too.
   */
  deleteDraftContent():
    | {
        readonly ok: true;
        readonly questionCount: number;
        readonly formIds: readonly string[];
      }
    | ContentFailure;
  getQuestionsByIds(ids: readonly string[]): QuestionsReadResult;
  getForm(
    examId: string,
    number: number,
  ): { readonly ok: true; readonly form: ExamForm | null } | ContentFailure;
  getFormById(
    formId: string,
  ): { readonly ok: true; readonly form: ExamForm | null } | ContentFailure;
  listForms(
    examId: string,
  ): { readonly ok: true; readonly forms: readonly FormSummary[] } | ContentFailure;
  getContentVersion(
    examId: string,
  ): { readonly ok: true; readonly version: ContentVersion | null } | ContentFailure;
  /**
   * Every question of an exam with its domain, subtopic and forms, sorted by id (PROMPT 015:
   * practice selection). Ids only: question text is read with getQuestionsByIds when needed.
   */
  listQuestionIndex(
    examId: string,
  ): { readonly ok: true; readonly questions: readonly QuestionIndexEntry[] } | ContentFailure;
}

export interface ContentRepositoryDeps {
  readonly db: AppDatabase;
  readonly clock: Clock;
  /** Returns the (untrusted) config of an exam id, or undefined if the exam is unknown. */
  readonly getExamConfig: (examId: string) => unknown;
}

type QuestionRow = typeof questions.$inferSelect;
type FormRow = typeof examForms.$inferSelect;

function questionToRow(question: Question): typeof questions.$inferInsert {
  return {
    id: question.id,
    examId: question.exam,
    domain: question.domain,
    subtopic: question.subtopic,
    questionType: question.question_type,
    stem: question.stem,
    optionsJson: JSON.stringify(question.options),
    correctIndex: question.correct_index,
    explanation: question.explanation,
    sourceRef: question.source_ref,
    flashcardFront: question.flashcard.front,
    flashcardBack: question.flashcard.back,
    difficulty: question.difficulty,
    status: question.status,
    reviewedBy: question.reviewed_by,
    version: question.version,
  };
}

/** Rebuilds and re-validates a question from its row. Problems never include question text. */
function rowToQuestion(
  row: QuestionRow,
): { ok: true; question: Question } | { ok: false; problems: string[] } {
  const options = parseJson(row.optionsJson);
  if (!options.ok) return { ok: false, problems: ['options_json: is not valid JSON'] };
  const parsed = questionSchema.safeParse({
    id: row.id,
    exam: row.examId,
    domain: row.domain,
    subtopic: row.subtopic,
    question_type: row.questionType,
    stem: row.stem,
    options: options.value,
    correct_index: row.correctIndex,
    explanation: row.explanation,
    source_ref: row.sourceRef,
    flashcard: { front: row.flashcardFront, back: row.flashcardBack },
    difficulty: row.difficulty,
    status: row.status,
    reviewed_by: row.reviewedBy,
    version: row.version,
  });
  return parsed.success
    ? { ok: true, question: parsed.data }
    : { ok: false, problems: formatZodIssues(parsed.error) };
}

const importArgsSchema = z.object({
  examId: slugSchema,
  bankVersion: positiveInt,
  tier: z.enum(CONTENT_TIERS),
  content: z.object({
    questions: z.array(z.unknown()).min(1, 'the bank needs at least one question'),
    forms: z.array(z.unknown()),
  }),
});

interface ValidatedImport {
  readonly questions: readonly Question[];
  readonly forms: readonly ExamForm[];
}

/** Label for a question in a problem line: its id when valid, otherwise its index. */
function questionLabel(raw: unknown, index: number): string {
  const id = contentIdSchema.safeParse((raw as { id?: unknown } | null)?.id);
  return id.success ? `question "${id.data}"` : `question #${index + 1}`;
}

/**
 * New content uses today's subtopics: only a retired question keeps a former one (PROMPT 026).
 * Reading accepts a former subtopic, so content installed before the change still opens.
 */
function formerSubtopicProblem(question: Question, exam: ExamConfig): string | null {
  if (question.status === 'retired') return null;
  const domain = exam.domains.find((d) => d.id === question.domain);
  if (domain === undefined || domain.subtopics.some((s) => s.id === question.subtopic)) return null;
  return `question "${question.id}" uses former subtopic "${question.subtopic}": only a retired question may keep one`;
}

function validateQuestions(
  raw: readonly unknown[],
  exam: ExamConfig,
): { questions: Question[]; problems: string[] } {
  const valid: Question[] = [];
  const problems: string[] = [];
  raw.forEach((candidate, index) => {
    const label = questionLabel(candidate, index);
    const parsed = questionSchema.safeParse(candidate);
    if (!parsed.success) {
      problems.push(...formatZodIssues(parsed.error).map((line) => `${label}: ${line}`));
      return;
    }
    const fit = validateQuestionForExam(parsed.data, exam);
    if (!fit.ok) {
      problems.push(...fit.errors.map((e) => e.message));
      return;
    }
    const former = formerSubtopicProblem(parsed.data, exam);
    if (former !== null) {
      problems.push(former);
      return;
    }
    valid.push(parsed.data);
  });
  for (const id of findDuplicates(valid.map((q) => q.id))) {
    problems.push(`question "${id}" appears more than once`);
  }
  return { questions: valid, problems };
}

function validateForms(
  raw: readonly unknown[],
  exam: ExamConfig,
  bank: ReadonlyMap<string, Question>,
): { forms: ExamForm[]; problems: string[] } {
  const valid: ExamForm[] = [];
  const problems: string[] = [];
  raw.forEach((candidate, index) => {
    const checked = validateExamForm(candidate, exam, bank);
    if (checked.ok) valid.push(checked.form);
    else problems.push(...checked.errors.map((e) => `form #${index + 1}: ${e.message}`));
  });
  for (const id of findDuplicates(valid.map((f) => f.id))) {
    problems.push(`form "${id}" appears more than once`);
  }
  for (const number of findDuplicates(valid.map((f) => f.number))) {
    problems.push(`form number ${number} appears more than once`);
  }
  return { forms: valid, problems };
}

function validateImport(
  deps: ContentRepositoryDeps,
  args: unknown,
):
  | { ok: true; examId: string; bankVersion: number; tier: ContentTier; bank: ValidatedImport }
  | ContentFailure {
  const parsedArgs = importArgsSchema.safeParse(args);
  if (!parsedArgs.success) {
    return failure(
      'invalid_input',
      'the import arguments are not valid',
      formatZodIssues(parsedArgs.error),
    );
  }
  const { examId, bankVersion, tier, content } = parsedArgs.data;
  const checked = validateBank(deps, examId, content);
  return checked.ok ? { ok: true, examId, bankVersion, tier, bank: checked.bank } : checked;
}

/** Validates a bank against its exam's config: every question, every form, no duplicates. */
function validateBank(
  deps: ContentRepositoryDeps,
  examId: string,
  content: { readonly questions: readonly unknown[]; readonly forms: readonly unknown[] },
): { ok: true; bank: ValidatedImport } | ContentFailure {
  const rawConfig = deps.getExamConfig(examId);
  if (rawConfig === undefined) return failure('unknown_exam', `exam "${examId}" is not configured`);
  const config = examConfigSchema.safeParse(rawConfig);
  if (!config.success) {
    return failure(
      'invalid_exam_config',
      `exam "${examId}" has an invalid config`,
      formatZodIssues(config.error),
    );
  }
  if (config.data.id !== examId) {
    return failure('invalid_exam_config', `the config for "${examId}" has id "${config.data.id}"`);
  }
  const checkedQuestions = validateQuestions(content.questions, config.data);
  const bankMap = new Map(checkedQuestions.questions.map((q) => [q.id, q] as const));
  const checkedForms = validateForms(content.forms, config.data, bankMap);
  const problems = [...checkedQuestions.problems, ...checkedForms.problems];
  if (problems.length > 0) {
    return failure(
      'invalid_content',
      `the content has ${problems.length} problem(s); nothing was written`,
      problems,
    );
  }
  return { ok: true, bank: { questions: checkedQuestions.questions, forms: checkedForms.forms } };
}

const draftArgsSchema = z.object({
  examId: slugSchema,
  content: z.object({
    questions: z.array(z.unknown()).min(1, 'the content needs at least one question'),
    forms: z.array(z.unknown()),
  }),
});

/**
 * Development content: a question no one reviewed. A draft, or a retired draft (replaced under a new
 * id, D43, PROMPT 026): never reviewed or live, and never with a reviewer.
 */
const DEVELOPMENT_QUESTION = or(
  eq(questions.status, 'draft'),
  and(eq(questions.status, 'retired'), sql`trim(${questions.reviewedBy}) = ''`),
);

/**
 * Validates development content: the full bank checks, every question a draft or a retired draft
 * with no reviewer, and no retired question in a form.
 */
function validateDraft(
  deps: ContentRepositoryDeps,
  args: unknown,
): { ok: true; examId: string; bank: ValidatedImport } | ContentFailure {
  const parsedArgs = draftArgsSchema.safeParse(args);
  if (!parsedArgs.success) {
    return failure(
      'invalid_input',
      'the development content arguments are not valid',
      formatZodIssues(parsedArgs.error),
    );
  }
  const { examId, content } = parsedArgs.data;
  const checked = validateBank(deps, examId, content);
  if (!checked.ok) return checked;
  const inForms = new Set(checked.bank.forms.flatMap((f) => f.items.map((i) => i.questionId)));
  const notDrafts = checked.bank.questions.flatMap((q) => {
    if (q.status === 'draft') return [];
    if (q.status === 'retired' && q.reviewed_by.trim() === '') {
      return inForms.has(q.id) ? [`question "${q.id}" is retired but is in a form`] : [];
    }
    return [
      `question "${q.id}" is "${q.status}"; development content must be "draft" or a retired draft (D18)`,
    ];
  });
  if (notDrafts.length > 0) {
    return failure(
      'invalid_content',
      `the content has ${notDrafts.length} problem(s); nothing was written`,
      notDrafts,
    );
  }
  return { ok: true, examId, bank: checked.bank };
}

/** Questions whose id is already used by another exam. */
function takenByOtherExam(tx: AppDatabase, examId: string, ids: readonly string[]): string[] {
  return chunk(ids).flatMap((part) =>
    tx
      .select({ id: questions.id })
      .from(questions)
      .where(and(inArray(questions.id, part), ne(questions.examId, examId)))
      .all()
      .map((row) => `question "${row.id}" already belongs to another exam`),
  );
}

function insertFormWithItems(tx: AppDatabase, examId: string, form: ExamForm): void {
  tx.insert(examForms)
    .values({ id: form.id, examId, number: form.number, isFree: form.isFree })
    .run();
  for (const item of form.items) {
    tx.insert(examFormItems)
      .values({
        formId: form.id,
        position: item.position,
        questionId: item.questionId,
        isPretest: item.isPretest,
      })
      .run();
  }
}

function writeDraft(db: AppDatabase, examId: string, bank: ValidatedImport): void {
  db.transaction((tx) => {
    const taken = takenByOtherExam(
      tx,
      examId,
      bank.questions.map((q) => q.id),
    );
    if (taken.length > 0) throw new ImportConflict(taken);
    for (const question of bank.questions) {
      const row = questionToRow(question);
      tx.insert(questions).values(row).onConflictDoUpdate({ target: questions.id, set: row }).run();
    }
    for (const form of bank.forms) {
      // Replace the form by id (its items cascade), so a reload gives exactly the same rows.
      tx.delete(examForms).where(eq(examForms.id, form.id)).run();
      insertFormWithItems(tx, examId, form);
    }
  });
}

/** Thrown inside the import transaction to roll it back with a typed reason. */
class ImportConflict extends Error {
  constructor(readonly problems: string[]) {
    super('import conflict');
  }
}

function writeImport(
  db: AppDatabase,
  examId: string,
  bank: ValidatedImport,
  version: ContentVersion,
): void {
  db.transaction((tx) => {
    const taken = takenByOtherExam(
      tx,
      examId,
      bank.questions.map((q) => q.id),
    );
    if (taken.length > 0) throw new ImportConflict(taken);
    tx.delete(examForms).where(eq(examForms.examId, examId)).run(); // items cascade
    tx.delete(questions).where(eq(questions.examId, examId)).run();
    for (const question of bank.questions)
      tx.insert(questions).values(questionToRow(question)).run();
    for (const form of bank.forms) insertFormWithItems(tx, examId, form);
    tx.insert(contentVersions)
      .values(version)
      .onConflictDoUpdate({
        target: contentVersions.examId,
        set: {
          bankVersion: version.bankVersion,
          tier: version.tier,
          installedAt: version.installedAt,
        },
      })
      .run();
  });
}

const formRowSchema = z.object({
  id: contentIdSchema,
  examId: slugSchema,
  number: positiveInt,
  isFree: z.boolean(),
});

/** Reads one form and its items, and validates them. */
function readForm(
  db: AppDatabase,
  row: FormRow | undefined,
): { ok: true; form: ExamForm | null } | ContentFailure {
  if (row === undefined) return { ok: true, form: null };
  const items = db
    .select()
    .from(examFormItems)
    .where(eq(examFormItems.formId, row.id))
    .orderBy(asc(examFormItems.position))
    .all();
  const parsed = examFormSchema.safeParse({
    id: row.id,
    exam: row.examId,
    number: row.number,
    isFree: row.isFree,
    items: items.map((item) => ({
      position: item.position,
      questionId: item.questionId,
      isPretest: item.isPretest,
    })),
  });
  return parsed.success
    ? { ok: true, form: parsed.data }
    : failure('invalid_stored_data', 'a stored form is not valid', formatZodIssues(parsed.error));
}

export function createContentRepository(deps: ContentRepositoryDeps): ContentRepository {
  const { db } = deps;

  return {
    replaceExamContent(examId, content, bankVersion, tier) {
      const now = deps.clock();
      if (!isEpochMs(now)) return failure('invalid_input', 'the clock returned an invalid time');
      const checked = validateImport(deps, { examId, content, bankVersion, tier });
      if (!checked.ok) return checked;
      try {
        writeImport(db, checked.examId, checked.bank, {
          examId: checked.examId,
          bankVersion: checked.bankVersion,
          tier: checked.tier,
          installedAt: now,
        });
      } catch (error) {
        if (error instanceof ImportConflict) {
          return failure(
            'invalid_content',
            'question ids clash with another exam; nothing was written',
            error.problems,
          );
        }
        return failure('database_error', DATABASE_ERROR_MESSAGE);
      }
      return {
        ok: true,
        questionCount: checked.bank.questions.length,
        formCount: checked.bank.forms.length,
      };
    },

    upsertDraftContent(examId, content) {
      const checked = validateDraft(deps, { examId, content });
      if (!checked.ok) return checked;
      try {
        writeDraft(db, checked.examId, checked.bank);
      } catch (error) {
        if (error instanceof ImportConflict) {
          return failure(
            'invalid_content',
            'question ids clash with another exam; nothing was written',
            error.problems,
          );
        }
        return failure('database_error', DATABASE_ERROR_MESSAGE);
      }
      return {
        ok: true,
        questionCount: checked.bank.questions.length,
        formCount: checked.bank.forms.length,
      };
    },

    deleteDraftContent() {
      try {
        return db.transaction((tx) => {
          const draftIds = tx
            .select({ id: questions.id })
            .from(questions)
            .where(DEVELOPMENT_QUESTION)
            .all()
            .map((row) => row.id);
          const formIds = [
            ...new Set(
              chunk(draftIds).flatMap((part) =>
                tx
                  .select({ formId: examFormItems.formId })
                  .from(examFormItems)
                  .where(inArray(examFormItems.questionId, part))
                  .all()
                  .map((row) => row.formId),
              ),
            ),
          ].sort();
          for (const part of chunk(formIds)) {
            tx.delete(examForms).where(inArray(examForms.id, part)).run(); // items cascade
          }
          tx.delete(questions).where(DEVELOPMENT_QUESTION).run();
          return { ok: true, questionCount: draftIds.length, formIds } as const;
        });
      } catch {
        return failure('database_error', DATABASE_ERROR_MESSAGE);
      }
    },

    getQuestionsByIds(ids) {
      const unique = [...new Set(ids)];
      const validIds = unique.filter((id) => contentIdSchema.safeParse(id).success);
      const rows = chunk(validIds).flatMap((part) =>
        db.select().from(questions).where(inArray(questions.id, part)).all(),
      );
      const byId = new Map(rows.map((row) => [row.id, row] as const));
      const found: Question[] = [];
      const missing: string[] = [];
      const invalid: InvalidStoredQuestion[] = [];
      for (const id of unique) {
        const row = byId.get(id);
        if (row === undefined) {
          missing.push(id);
          continue;
        }
        const rebuilt = rowToQuestion(row);
        if (rebuilt.ok) found.push(rebuilt.question);
        else invalid.push({ id, problems: rebuilt.problems });
      }
      return { ok: true, questions: found, missing, invalid };
    },

    getForm(examId, number) {
      const row = db
        .select()
        .from(examForms)
        .where(and(eq(examForms.examId, examId), eq(examForms.number, number)))
        .get();
      return readForm(db, row);
    },

    getFormById(formId) {
      return readForm(db, db.select().from(examForms).where(eq(examForms.id, formId)).get());
    },

    listForms(examId) {
      const rows = db
        .select()
        .from(examForms)
        .where(eq(examForms.examId, examId))
        .orderBy(asc(examForms.number))
        .all();
      const forms: FormSummary[] = [];
      for (const row of rows) {
        const parsed = formRowSchema.safeParse(row);
        if (!parsed.success) {
          return failure(
            'invalid_stored_data',
            'a stored form is not valid',
            formatZodIssues(parsed.error),
          );
        }
        forms.push(parsed.data);
      }
      return { ok: true, forms };
    },

    getContentVersion(examId) {
      const row = db.select().from(contentVersions).where(eq(contentVersions.examId, examId)).get();
      if (row === undefined) return { ok: true, version: null };
      const parsed = z
        .object({
          examId: slugSchema,
          bankVersion: positiveInt,
          tier: z.enum(CONTENT_TIERS),
          installedAt: z.number().refine(isEpochMs),
        })
        .safeParse(row);
      return parsed.success
        ? { ok: true, version: parsed.data }
        : failure(
            'invalid_stored_data',
            'the stored content version is not valid',
            formatZodIssues(parsed.error),
          );
    },

    listQuestionIndex(examId) {
      const rows = db
        .select({
          id: questions.id,
          domainId: questions.domain,
          subtopicId: questions.subtopic,
          status: questions.status,
        })
        .from(questions)
        .where(eq(questions.examId, examId))
        .orderBy(asc(questions.id))
        .all();
      const memberships = db
        .select({ questionId: examFormItems.questionId, formId: examFormItems.formId })
        .from(examFormItems)
        .innerJoin(examForms, eq(examForms.id, examFormItems.formId))
        .where(eq(examForms.examId, examId))
        .all();
      const formsOf = new Map<string, string[]>();
      for (const { questionId, formId } of memberships) {
        const list = formsOf.get(questionId) ?? [];
        list.push(formId);
        formsOf.set(questionId, list);
      }
      const entry = z.object({ id: contentIdSchema, domainId: slugSchema, subtopicId: slugSchema });
      const result: QuestionIndexEntry[] = [];
      for (const row of rows) {
        const parsed = entry.safeParse({
          id: row.id,
          domainId: row.domainId,
          subtopicId: row.subtopicId,
        });
        if (!parsed.success) {
          return failure(
            'invalid_stored_data',
            'a stored question is not valid',
            formatZodIssues(parsed.error),
          );
        }
        result.push({
          ...parsed.data,
          formIds: (formsOf.get(row.id) ?? []).sort(),
          retired: row.status === 'retired',
        });
      }
      return { ok: true, questions: result };
    },
  };
}
