import { z } from 'zod';

import { findDuplicates, nonEmptyText, positiveInt, slugSchema } from './common';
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

const questionObjectSchema = z.strictObject({
  id: nonEmptyText(),
  exam: slugSchema,
  domain: slugSchema,
  subtopic: slugSchema,
  question_type: z.enum(
    QUESTION_TYPES,
    `question_type must be one of: ${QUESTION_TYPES.join(', ')}`,
  ),
  stem: nonEmptyText('stem must not be empty'),
  options: z
    .array(nonEmptyText('options must not be empty'))
    .min(2, 'a question needs at least 2 options'),
  correct_index: z.number().int('must be a whole number').min(0, 'must be 0 or more'),
  explanation: nonEmptyText('explanation must not be empty: every answer needs grounded feedback'),
  source_ref: nonEmptyText('source_ref must not be empty: every fact needs a primary source'),
  flashcard: z.strictObject({ front: nonEmptyText(), back: nonEmptyText() }),
  difficulty: z.enum(QUESTION_DIFFICULTIES),
  status: z.enum(QUESTION_STATUSES),
  reviewed_by: z.string(),
  version: positiveInt,
});

type QuestionShape = z.infer<typeof questionObjectSchema>;

function checkOptions(question: QuestionShape, ctx: z.RefinementCtx): void {
  const normalised = question.options.map((option) => option.trim().toLowerCase());
  if (findDuplicates(normalised).length > 0) {
    ctx.addIssue({
      code: 'custom',
      path: ['options'],
      message: 'options must all be different (compared ignoring case and outer spaces)',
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
  'exam_mismatch' | 'unknown_domain' | 'unknown_subtopic' | 'option_count_mismatch';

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

  const domain = exam.domains.find((d) => d.id === question.domain);
  if (domain === undefined) {
    errors.push({
      code: 'unknown_domain',
      message: `${label} uses domain "${question.domain}", which is not in exam "${exam.id}"`,
    });
  }

  const subtopicPool =
    domain === undefined ? exam.domains.flatMap((d) => d.subtopics) : domain.subtopics;
  if (!subtopicPool.some((s) => s.id === question.subtopic)) {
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
