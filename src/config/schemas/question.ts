import { z } from 'zod';

import { boundedText, contentIdSchema, findDuplicates, positiveInt, slugSchema } from './common';
import type { ExamConfig } from './examConfig';

/**
 * Question types the engine supports. Others (for example select-all-that-apply)
 * are added here together with their scoring and screen handlers (PRD 7.1).
 */
export const QUESTION_TYPES = ['single_choice'] as const;
export const QUESTION_DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export const QUESTION_STATUSES = ['draft', 'reviewed', 'live', 'retired'] as const;

/** Statuses that require a named expert reviewer (PRD 9). */
const STATUSES_NEEDING_REVIEWER: ReadonlySet<string> = new Set(['reviewed', 'live']);

/**
 * Maximum lengths (in characters) of question text fields. These are app-wide limits so every
 * screen can lay the text out safely; they are not exam-specific.
 */
export const QUESTION_TEXT_LIMITS = {
  stem: 1000,
  option: 300,
  explanation: 3000,
  sourceRef: 300,
  flashcardFront: 200,
  flashcardBack: 500,
  reviewedBy: 100,
} as const;

const questionObjectSchema = z.strictObject({
  id: contentIdSchema,
  exam: slugSchema,
  domain: slugSchema,
  subtopic: slugSchema,
  question_type: z.enum(
    QUESTION_TYPES,
    `question_type must be one of: ${QUESTION_TYPES.join(', ')}`,
  ),
  stem: boundedText('stem', QUESTION_TEXT_LIMITS.stem),
  options: z
    .array(boundedText('option', QUESTION_TEXT_LIMITS.option, 'options must not be empty'))
    .min(2, 'a question needs at least 2 options'),
  correct_index: z.number().int('must be a whole number').min(0, 'must be 0 or more'),
  explanation: boundedText(
    'explanation',
    QUESTION_TEXT_LIMITS.explanation,
    'explanation must not be empty: every answer needs grounded feedback',
  ),
  source_ref: boundedText(
    'source_ref',
    QUESTION_TEXT_LIMITS.sourceRef,
    'source_ref must not be empty: every fact needs a primary source',
  ),
  flashcard: z.strictObject({
    front: boundedText('flashcard.front', QUESTION_TEXT_LIMITS.flashcardFront),
    back: boundedText('flashcard.back', QUESTION_TEXT_LIMITS.flashcardBack),
  }),
  difficulty: z.enum(QUESTION_DIFFICULTIES),
  status: z.enum(QUESTION_STATUSES),
  reviewed_by: z
    .string()
    .max(
      QUESTION_TEXT_LIMITS.reviewedBy,
      `reviewed_by must be at most ${QUESTION_TEXT_LIMITS.reviewedBy} characters`,
    ),
  version: positiveInt,
});

type QuestionShape = z.infer<typeof questionObjectSchema>;

/** Trims outer whitespace and collapses inner runs of whitespace to one space. */
export function normaliseOption(option: string): string {
  return option.trim().replace(/\s+/g, ' ');
}

function checkOptions(question: QuestionShape, ctx: z.RefinementCtx): void {
  // Letter case is kept: Tall Man pairs such as "hydrOXYzine" and "hydrALAZINE" are different.
  const normalised = question.options.map(normaliseOption);
  if (findDuplicates(normalised).length > 0) {
    ctx.addIssue({
      code: 'custom',
      path: ['options'],
      message:
        'options must all be different (compared after trimming and collapsing spaces; letter case counts)',
    });
  }
  if (
    question.question_type === 'single_choice' &&
    question.correct_index >= question.options.length
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['correct_index'],
      message: `correct_index ${question.correct_index} is out of range for ${question.options.length} options`,
    });
  }
}

function checkReviewer(question: QuestionShape, ctx: z.RefinementCtx): void {
  if (STATUSES_NEEDING_REVIEWER.has(question.status) && question.reviewed_by.trim() === '') {
    ctx.addIssue({
      code: 'custom',
      path: ['reviewed_by'],
      message: `reviewed_by must name the expert reviewer when status is "${question.status}"`,
    });
  }
}

/** Validates one question in the PRD section 5 format (D6). */
export const questionSchema = questionObjectSchema.superRefine((question, ctx) => {
  checkOptions(question, ctx);
  checkReviewer(question, ctx);
});

export type Question = z.infer<typeof questionSchema>;

export type QuestionExamErrorCode =
  'exam_mismatch' | 'id_prefix' | 'unknown_domain' | 'unknown_subtopic' | 'option_count_mismatch';

/**
 * Content ids (questions and exam forms) start with the exam id in uppercase followed by "-",
 * so ids from different exams can never collide (decision D22).
 */
export function contentIdPrefix(examId: string): string {
  return `${examId.toUpperCase()}-`;
}

/** True when the id carries the prefix for this exam and has something after it. */
export function hasExamPrefix(id: string, examId: string): boolean {
  const prefix = contentIdPrefix(examId);
  return id.length > prefix.length && id.startsWith(prefix);
}

export interface QuestionExamError {
  readonly code: QuestionExamErrorCode;
  readonly message: string;
}

export type QuestionExamResult =
  | { readonly ok: true; readonly errors: readonly [] }
  | { readonly ok: false; readonly errors: readonly QuestionExamError[] };

/**
 * Checks a schema-valid question against one exam's config. Never throws; returns every problem
 * found. Messages name the question id only, never question text.
 */
export function validateQuestionForExam(question: Question, exam: ExamConfig): QuestionExamResult {
  const errors: QuestionExamError[] = [];
  const label = `question "${question.id}"`;

  if (question.exam !== exam.id) {
    errors.push({
      code: 'exam_mismatch',
      message: `${label} belongs to exam "${question.exam}", not "${exam.id}"`,
    });
  }

  if (!hasExamPrefix(question.id, exam.id)) {
    errors.push({
      code: 'id_prefix',
      message: `${label} must start with "${contentIdPrefix(exam.id)}"`,
    });
  }

  const domain = exam.domains.find((d) => d.id === question.domain);
  if (domain === undefined) {
    errors.push({
      code: 'unknown_domain',
      message: `${label} uses domain "${question.domain}", which is not in exam "${exam.id}"`,
    });
  }

  const subtopicPool =
    domain === undefined ? exam.domains.flatMap((d) => d.subtopics) : domain.subtopics;
  // Content saved before a subtopic was split or renamed still reads: a former subtopic of its own
  // domain is accepted here (PROMPT 026). New content may not use one unless it is retired: that is
  // checked where content is written (the content repository).
  const formerOk =
    domain !== undefined && (domain.formerSubtopics ?? []).some((s) => s.id === question.subtopic);
  if (!formerOk && !subtopicPool.some((s) => s.id === question.subtopic)) {
    const where = domain === undefined ? `exam "${exam.id}"` : `domain "${domain.id}"`;
    errors.push({
      code: 'unknown_subtopic',
      message: `${label} uses subtopic "${question.subtopic}", which is not in ${where}`,
    });
  }

  if (question.options.length !== exam.optionsPerQuestion) {
    errors.push({
      code: 'option_count_mismatch',
      message: `${label} has ${question.options.length} options; exam "${exam.id}" requires ${exam.optionsPerQuestion}`,
    });
  }

  return errors.length === 0 ? { ok: true, errors: [] } : { ok: false, errors };
}
