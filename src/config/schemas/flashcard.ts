import { z } from 'zod';

import { boundedText, contentIdSchema, findDuplicates, slugSchema } from './common';
import type { ExamConfig } from './examConfig';
import { contentIdPrefix, hasExamPrefix, QUESTION_TEXT_LIMITS } from './question';

/*
 * Flashcards (D6, D51): content cards with an id prefixed by the exam (D22), the exam's domain and
 * optionally one of its subtopics, a front, a back and an optional hint. Lengths match the
 * flashcard fields of a question, so every screen can lay the text out safely.
 */

export const FLASHCARD_STATUSES = ['draft', 'approved'] as const;
export type FlashcardStatus = (typeof FLASHCARD_STATUSES)[number];

/** Maximum lengths (in characters) of flashcard text. App-wide, never exam-specific. */
export const FLASHCARD_TEXT_LIMITS = {
  front: QUESTION_TEXT_LIMITS.flashcardFront,
  back: QUESTION_TEXT_LIMITS.flashcardBack,
  hint: QUESTION_TEXT_LIMITS.flashcardFront,
} as const;

/** Validates one flashcard (D51). */
export const flashcardSchema = z.strictObject({
  id: contentIdSchema,
  exam: slugSchema,
  domain: slugSchema,
  subtopic: slugSchema.optional(),
  front: boundedText('front', FLASHCARD_TEXT_LIMITS.front),
  back: boundedText('back', FLASHCARD_TEXT_LIMITS.back),
  hint: boundedText('hint', FLASHCARD_TEXT_LIMITS.hint).optional(),
  status: z.enum(FLASHCARD_STATUSES, `status must be one of: ${FLASHCARD_STATUSES.join(', ')}`),
});

export type Flashcard = z.infer<typeof flashcardSchema>;

export type FlashcardExamErrorCode =
  'exam_mismatch' | 'id_prefix' | 'unknown_domain' | 'unknown_subtopic' | 'duplicate_id';

export interface FlashcardExamError {
  readonly code: FlashcardExamErrorCode;
  readonly message: string;
}

export type FlashcardExamResult =
  | { readonly ok: true; readonly errors: readonly [] }
  | { readonly ok: false; readonly errors: readonly FlashcardExamError[] };

function cardErrors(card: Flashcard, exam: ExamConfig): FlashcardExamError[] {
  const errors: FlashcardExamError[] = [];
  const label = `flashcard "${card.id}"`;
  if (card.exam !== exam.id) {
    errors.push({
      code: 'exam_mismatch',
      message: `${label} belongs to exam "${card.exam}", not "${exam.id}"`,
    });
  }
  if (!hasExamPrefix(card.id, exam.id)) {
    errors.push({
      code: 'id_prefix',
      message: `${label} must start with "${contentIdPrefix(exam.id)}"`,
    });
  }
  const domain = exam.domains.find((d) => d.id === card.domain);
  if (domain === undefined) {
    errors.push({
      code: 'unknown_domain',
      message: `${label} uses domain "${card.domain}", which is not in exam "${exam.id}"`,
    });
  } else if (card.subtopic !== undefined && !domain.subtopics.some((s) => s.id === card.subtopic)) {
    errors.push({
      code: 'unknown_subtopic',
      message: `${label} uses subtopic "${card.subtopic}", which is not in domain "${domain.id}"`,
    });
  }
  return errors;
}

/**
 * Checks schema-valid flashcards against one exam's config: exam, id prefix, domain, subtopic and
 * unique ids. Never throws; messages name card ids only, never card text.
 */
export function validateFlashcardsForExam(
  cards: readonly Flashcard[],
  exam: ExamConfig,
): FlashcardExamResult {
  const errors = cards.flatMap((card) => cardErrors(card, exam));
  for (const id of findDuplicates(cards.map((card) => card.id))) {
    errors.push({ code: 'duplicate_id', message: `flashcard id "${id}" is used more than once` });
  }
  return errors.length === 0 ? { ok: true, errors: [] } : { ok: false, errors };
}
