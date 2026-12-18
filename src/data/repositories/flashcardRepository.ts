import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import { z } from 'zod';

import {
  CONTENT_ID_PATTERN,
  contentIdSchema,
  formatZodIssues,
  slugSchema,
} from '@/config/schemas/common';
import type { ExamConfig } from '@/config/schemas/examConfig';
import {
  flashcardSchema,
  validateFlashcardsForExam,
  type Flashcard,
} from '@/config/schemas/flashcard';

import type { CardReview } from '@/engine';

import type { AppDatabase } from '../db/database';
import {
  FLASHCARD_RATINGS,
  FLASHCARD_REVIEW_SOURCES,
  flashcardReviews,
  flashcards,
  personalCards,
} from '../db/schema';
import { chunk, DATABASE_ERROR_MESSAGE, failure, isEpochMs, type Failure } from './shared';

/*
 * Flashcards on the device (PROMPT 016): content cards (D51), the review log (one row per rating,
 * only ever added; D52) and personal cards made from questions (D54). Writes that need an outbox
 * event run inside the flashcard service's transaction (D23). Messages never contain card text.
 */

export type FlashcardReviewSource = (typeof FLASHCARD_REVIEW_SOURCES)[number];
export type StoredRating = (typeof FLASHCARD_RATINGS)[number];

export type FlashcardRepoErrorCode =
  'invalid_input' | 'invalid_content' | 'database_error' | 'invalid_stored_data';
export type FlashcardRepoFailure = Failure<FlashcardRepoErrorCode>;

/** A content card and its place in the exam's content (0-based). */
export interface StoredFlashcard {
  readonly card: Flashcard;
  readonly position: number;
}

export interface FlashcardReview {
  readonly id: string;
  readonly examId: string;
  readonly cardId: string;
  readonly rating: StoredRating;
  /** UTC epoch milliseconds. */
  readonly reviewedAt: number;
  readonly source: FlashcardReviewSource;
}

export interface PersonalCard {
  readonly id: string;
  readonly examId: string;
  readonly questionId: string;
  readonly createdAt: number;
}

const epochMs = z.number().refine(isEpochMs, 'must be epoch milliseconds');

/** The same UUID rule as z.uuid() (listCardReviews checks without building a zod object). */
const UUID_PATTERN = z.regexes.uuid();
const RATINGS: ReadonlySet<string> = new Set(FLASHCARD_RATINGS);

export const flashcardReviewSchema = z.strictObject({
  id: z.uuid('must be a UUID'),
  examId: slugSchema,
  cardId: z.union([contentIdSchema, z.uuid()]),
  rating: z.enum(FLASHCARD_RATINGS),
  reviewedAt: epochMs,
  source: z.enum(FLASHCARD_REVIEW_SOURCES),
});

export const personalCardSchema = z.strictObject({
  id: z.uuid('must be a UUID'),
  examId: slugSchema,
  questionId: contentIdSchema,
  createdAt: epochMs,
});

type Ok<T> = { readonly ok: true } & T;

export interface FlashcardRepository {
  /**
   * Validates development cards for an exam (D51, all drafts) and replaces that exam's draft cards
   * with them, in content order. Call inside a transaction.
   */
  upsertDraftCards(
    exam: ExamConfig,
    cards: readonly unknown[],
  ): Ok<{ readonly cardCount: number }> | FlashcardRepoFailure;
  /** Deletes every draft card of every exam. */
  deleteDraftCards(): Ok<{ readonly cardCount: number }> | FlashcardRepoFailure;
  /** An exam's content cards in content order (rows that fail validation are reported). */
  listCards(
    examId: string,
  ): Ok<{ readonly cards: readonly StoredFlashcard[] }> | FlashcardRepoFailure;
  insertReview(review: FlashcardReview): Ok<object> | FlashcardRepoFailure;
  /** Every review of an exam, oldest first. */
  listReviews(
    examId: string,
  ): Ok<{ readonly reviews: readonly FlashcardReview[] }> | FlashcardRepoFailure;
  /**
   * The card, rating and time of every review of an exam, oldest first: what Leitner scheduling
   * reads (D52). Checks just those fields, faster than listReviews (PROMPT 017, 2g).
   */
  listCardReviews(
    examId: string,
  ): Ok<{ readonly reviews: readonly CardReview[] }> | FlashcardRepoFailure;
  /**
   * When each review of an exam was given (epoch ms), oldest first (PROMPT 017: Progress
   * activity and streak, which need nothing else).
   */
  listReviewTimes(examId: string): Ok<{ readonly times: readonly number[] }> | FlashcardRepoFailure;
  insertPersonalCard(card: PersonalCard): Ok<object> | FlashcardRepoFailure;
  /** Deletes one personal card of an exam; `deleted` is false when there was none. */
  deletePersonalCard(
    examId: string,
    cardId: string,
  ): Ok<{ readonly deleted: boolean }> | FlashcardRepoFailure;
  /** The personal card made from a question, or null. */
  findPersonalCard(
    examId: string,
    questionId: string,
  ): Ok<{ readonly card: PersonalCard | null }> | FlashcardRepoFailure;
  /** An exam's personal cards, oldest first (the My cards deck order). */
  listPersonalCards(
    examId: string,
  ): Ok<{ readonly cards: readonly PersonalCard[] }> | FlashcardRepoFailure;
}

function validateDraftCards(
  exam: ExamConfig,
  raw: readonly unknown[],
): Flashcard[] | FlashcardRepoFailure {
  const problems: string[] = [];
  const cards: Flashcard[] = [];
  raw.forEach((value, index) => {
    const parsed = flashcardSchema.safeParse(value);
    if (!parsed.success) {
      problems.push(...formatZodIssues(parsed.error).map((p) => `flashcards.${index}.${p}`));
    } else if (parsed.data.status !== 'draft') {
      problems.push(`flashcard "${parsed.data.id}" must be a draft`);
    } else {
      cards.push(parsed.data);
    }
  });
  const checked = validateFlashcardsForExam(cards, exam);
  if (!checked.ok) problems.push(...checked.errors.map((e) => e.message));
  return problems.length === 0
    ? cards
    : failure('invalid_content', 'the development flashcards are not valid', problems);
}

function rowToCard(row: typeof flashcards.$inferSelect): StoredFlashcard | null {
  const parsed = flashcardSchema.safeParse({
    id: row.id,
    exam: row.examId,
    domain: row.domain,
    ...(row.subtopic === null ? {} : { subtopic: row.subtopic }),
    front: row.front,
    back: row.back,
    ...(row.hint === null ? {} : { hint: row.hint }),
    status: row.status,
  });
  return parsed.success ? { card: parsed.data, position: row.position } : null;
}

export function createFlashcardRepository({ db }: { db: AppDatabase }): FlashcardRepository {
  const guarded = <T>(work: () => T): T | FlashcardRepoFailure => {
    try {
      return work();
    } catch {
      return failure('database_error', DATABASE_ERROR_MESSAGE);
    }
  };

  return {
    upsertDraftCards(exam, raw) {
      const cards = validateDraftCards(exam, raw);
      if (!Array.isArray(cards)) return cards;
      // An exam with no development cards leaves the table alone.
      if (cards.length === 0) return { ok: true, cardCount: 0 };
      const ids = cards.map((card) => card.id);
      const taken = chunk(ids).flatMap((part) =>
        db
          .select({ id: flashcards.id })
          .from(flashcards)
          .where(and(inArray(flashcards.id, part), ne(flashcards.status, 'draft')))
          .all()
          .map((row) => row.id),
      );
      if (taken.length > 0) {
        return failure(
          'invalid_content',
          'development flashcard ids clash with approved cards; nothing was written',
          taken.map((id) => `flashcard "${id}" already exists`),
        );
      }
      return guarded(() => {
        db.delete(flashcards)
          .where(and(eq(flashcards.examId, exam.id), eq(flashcards.status, 'draft')))
          .run();
        cards.forEach((card, position) => {
          db.insert(flashcards)
            .values({
              id: card.id,
              examId: card.exam,
              domain: card.domain,
              subtopic: card.subtopic ?? null,
              front: card.front,
              back: card.back,
              hint: card.hint ?? null,
              status: card.status,
              position,
            })
            .run();
        });
        return { ok: true as const, cardCount: cards.length };
      });
    },

    deleteDraftCards() {
      return guarded(() => {
        const found = db
          .select({ n: sql<number>`count(*)` })
          .from(flashcards)
          .where(eq(flashcards.status, 'draft'))
          .get();
        db.delete(flashcards).where(eq(flashcards.status, 'draft')).run();
        return { ok: true as const, cardCount: Number(found?.n ?? 0) };
      });
    },

    listCards(examId) {
      const read = guarded(() =>
        db
          .select()
          .from(flashcards)
          .where(eq(flashcards.examId, examId))
          .orderBy(asc(flashcards.position), asc(flashcards.id))
          .all(),
      );
      if (!Array.isArray(read)) return read;
      const cards: StoredFlashcard[] = [];
      for (const row of read) {
        const card = rowToCard(row);
        if (card === null) {
          return failure('invalid_stored_data', `stored flashcard "${row.id}" is not valid`);
        }
        cards.push(card);
      }
      return { ok: true, cards };
    },

    insertReview(review) {
      const parsed = flashcardReviewSchema.safeParse(review);
      if (!parsed.success) {
        return failure('invalid_input', 'the review is not valid', formatZodIssues(parsed.error));
      }
      return guarded(() => {
        db.insert(flashcardReviews).values(parsed.data).run();
        return { ok: true as const };
      });
    },

    listReviews(examId) {
      const read = guarded(() =>
        db
          .select()
          .from(flashcardReviews)
          .where(eq(flashcardReviews.examId, examId))
          .orderBy(asc(flashcardReviews.reviewedAt), sql`rowid`)
          .all(),
      );
      if (!Array.isArray(read)) return read;
      const reviews: FlashcardReview[] = [];
      for (const row of read) {
        const parsed = flashcardReviewSchema.safeParse(row);
        if (!parsed.success) {
          return failure('invalid_stored_data', 'a stored flashcard review is not valid');
        }
        reviews.push(parsed.data);
      }
      return { ok: true, reviews };
    },

    listCardReviews(examId) {
      const read = guarded(() =>
        db
          .select({
            cardId: flashcardReviews.cardId,
            rating: flashcardReviews.rating,
            reviewedAt: flashcardReviews.reviewedAt,
          })
          .from(flashcardReviews)
          .where(eq(flashcardReviews.examId, examId))
          .orderBy(asc(flashcardReviews.reviewedAt), sql`rowid`)
          .all(),
      );
      if (!Array.isArray(read)) return read;
      for (const row of read) {
        const cardOk = CONTENT_ID_PATTERN.test(row.cardId) || UUID_PATTERN.test(row.cardId);
        if (!cardOk || !RATINGS.has(row.rating) || !isEpochMs(row.reviewedAt)) {
          return failure('invalid_stored_data', 'a stored flashcard review is not valid');
        }
      }
      return { ok: true, reviews: read };
    },

    listReviewTimes(examId) {
      const read = guarded(() =>
        db
          .select({ reviewedAt: flashcardReviews.reviewedAt })
          .from(flashcardReviews)
          .where(eq(flashcardReviews.examId, examId))
          .orderBy(asc(flashcardReviews.reviewedAt), sql`rowid`)
          .all(),
      );
      if (!Array.isArray(read)) return read;
      const times: number[] = [];
      for (const row of read) {
        if (!isEpochMs(row.reviewedAt)) {
          return failure('invalid_stored_data', 'a stored flashcard review is not valid');
        }
        times.push(row.reviewedAt);
      }
      return { ok: true, times };
    },

    insertPersonalCard(card) {
      const parsed = personalCardSchema.safeParse(card);
      if (!parsed.success) {
        return failure(
          'invalid_input',
          'the personal card is not valid',
          formatZodIssues(parsed.error),
        );
      }
      return guarded(() => {
        db.insert(personalCards).values(parsed.data).run();
        return { ok: true as const };
      });
    },

    deletePersonalCard(examId, cardId) {
      return guarded(() => {
        const where = and(eq(personalCards.examId, examId), eq(personalCards.id, cardId));
        const found = db.select({ id: personalCards.id }).from(personalCards).where(where).get();
        if (found !== undefined) db.delete(personalCards).where(where).run();
        return { ok: true as const, deleted: found !== undefined };
      });
    },

    findPersonalCard(examId, questionId) {
      const read = guarded(() =>
        db
          .select()
          .from(personalCards)
          .where(and(eq(personalCards.examId, examId), eq(personalCards.questionId, questionId)))
          .get(),
      );
      if (read !== undefined && 'ok' in read) return read;
      if (read === undefined) return { ok: true, card: null };
      const parsed = personalCardSchema.safeParse(read);
      return parsed.success
        ? { ok: true, card: parsed.data }
        : failure('invalid_stored_data', 'a stored personal card is not valid');
    },

    listPersonalCards(examId) {
      const read = guarded(() =>
        db
          .select()
          .from(personalCards)
          .where(eq(personalCards.examId, examId))
          .orderBy(asc(personalCards.createdAt), sql`rowid`)
          .all(),
      );
      if (!Array.isArray(read)) return read;
      const cards: PersonalCard[] = [];
      for (const row of read) {
        const parsed = personalCardSchema.safeParse(row);
        if (!parsed.success) {
          return failure('invalid_stored_data', 'a stored personal card is not valid');
        }
        cards.push(parsed.data);
      }
      return { ok: true, cards };
    },
  };
}
