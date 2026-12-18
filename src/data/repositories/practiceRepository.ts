import { and, asc, eq, gte, lt, ne, sql } from 'drizzle-orm';
import { z } from 'zod';

import { contentIdSchema, formatZodIssues, slugSchema } from '@/config/schemas/common';

import type { AppDatabase } from '../db/database';
import { PRACTICE_SOURCES, practiceAnswers } from '../db/schema';
import { DATABASE_ERROR_MESSAGE, failure, isEpochMs, type Failure } from './shared';

/*
 * The practice answer log (PROMPT 015): one row per checked practice answer or Question of the Day
 * answer. Rows are only added, never changed. Writes happen inside the practice service's
 * transaction, together with their outbox event (D23).
 */

export type PracticeSource = (typeof PRACTICE_SOURCES)[number];

export type PracticeErrorCode = 'invalid_input' | 'database_error' | 'invalid_stored_data';
export type PracticeFailure = Failure<PracticeErrorCode>;

export interface PracticeAnswer {
  readonly id: string;
  readonly examId: string;
  readonly questionId: string;
  readonly selectedIndex: number;
  readonly isCorrect: boolean;
  /** UTC epoch milliseconds. */
  readonly answeredAt: number;
  readonly source: PracticeSource;
}

/** One question's practice history, folded from the log. */
export interface LoggedQuestionStats {
  readonly seen: number;
  readonly correct: number;
  readonly lastSeenAt: number;
  readonly lastCorrect: boolean;
}

const epochMs = z.number().refine(isEpochMs, 'must be epoch milliseconds');

export const practiceAnswerSchema = z.strictObject({
  id: z.uuid('must be a UUID'),
  examId: slugSchema,
  questionId: contentIdSchema,
  selectedIndex: z.number().int().min(0),
  isCorrect: z.boolean(),
  answeredAt: epochMs,
  source: z.enum(PRACTICE_SOURCES),
});

/** A time window [from, to) in epoch ms. */
export interface TimeWindow {
  readonly from: number;
  readonly to: number;
}

export interface PracticeRepository {
  /** Validates and adds one answer. Call inside the service's transaction with its outbox event. */
  insert(answer: PracticeAnswer): { readonly ok: true } | PracticeFailure;
  /** How many answers of an exam fall in the window, optionally leaving one source out. */
  countAnswers(
    examId: string,
    window: TimeWindow,
    options?: { readonly excludeSource?: PracticeSource },
  ): { readonly ok: true; readonly count: number } | PracticeFailure;
  /** The first answer of a source in the window (Question of the Day: one per day), or null. */
  firstAnswer(
    examId: string,
    source: PracticeSource,
    window: TimeWindow,
  ): { readonly ok: true; readonly answer: PracticeAnswer | null } | PracticeFailure;
  /**
   * Every logged answer of an exam (question, correct or not, when), oldest first, every source
   * (PROMPT 017: Progress mastery, activity and streak).
   */
  listAnswerFacts(examId: string):
    | {
        readonly ok: true;
        readonly answers: readonly {
          readonly questionId: string;
          readonly isCorrect: boolean;
          readonly answeredAt: number;
        }[];
      }
    | PracticeFailure;
  /** Times seen, times correct, last seen and last result of every logged question of an exam. */
  statsByQuestion(
    examId: string,
  ):
    | { readonly ok: true; readonly stats: ReadonlyMap<string, LoggedQuestionStats> }
    | PracticeFailure;
}

function parseRow(row: unknown): PracticeAnswer | PracticeFailure {
  const parsed = practiceAnswerSchema.safeParse(row);
  return parsed.success
    ? parsed.data
    : failure(
        'invalid_stored_data',
        'a stored practice answer is not valid',
        formatZodIssues(parsed.error),
      );
}

function isFailure(value: PracticeAnswer | PracticeFailure): value is PracticeFailure {
  return 'ok' in value && value.ok === false;
}

export function createPracticeRepository({ db }: { db: AppDatabase }): PracticeRepository {
  return {
    insert(answer) {
      const parsed = practiceAnswerSchema.safeParse(answer);
      if (!parsed.success) {
        return failure(
          'invalid_input',
          'the practice answer is not valid',
          formatZodIssues(parsed.error),
        );
      }
      try {
        db.insert(practiceAnswers).values(parsed.data).run();
        return { ok: true };
      } catch {
        return failure('database_error', DATABASE_ERROR_MESSAGE);
      }
    },

    countAnswers(examId, window, options) {
      if (!isEpochMs(window.from) || !isEpochMs(window.to)) {
        return failure('invalid_input', 'the time window is not valid');
      }
      const conditions = [
        eq(practiceAnswers.examId, examId),
        gte(practiceAnswers.answeredAt, window.from),
        lt(practiceAnswers.answeredAt, window.to),
      ];
      if (options?.excludeSource !== undefined) {
        conditions.push(ne(practiceAnswers.source, options.excludeSource));
      }
      const row = db
        .select({ n: sql<number>`count(*)` })
        .from(practiceAnswers)
        .where(and(...conditions))
        .get();
      return { ok: true, count: Number(row?.n ?? 0) };
    },

    firstAnswer(examId, source, window) {
      if (!isEpochMs(window.from) || !isEpochMs(window.to)) {
        return failure('invalid_input', 'the time window is not valid');
      }
      const row = db
        .select()
        .from(practiceAnswers)
        .where(
          and(
            eq(practiceAnswers.examId, examId),
            eq(practiceAnswers.source, source),
            gte(practiceAnswers.answeredAt, window.from),
            lt(practiceAnswers.answeredAt, window.to),
          ),
        )
        .orderBy(asc(practiceAnswers.answeredAt), sql`rowid`)
        .limit(1)
        .get();
      if (row === undefined) return { ok: true, answer: null };
      const parsed = parseRow(row);
      return isFailure(parsed) ? parsed : { ok: true, answer: parsed };
    },

    listAnswerFacts(examId) {
      const rows = db
        .select({
          questionId: practiceAnswers.questionId,
          isCorrect: practiceAnswers.isCorrect,
          answeredAt: practiceAnswers.answeredAt,
        })
        .from(practiceAnswers)
        .where(eq(practiceAnswers.examId, examId))
        .orderBy(asc(practiceAnswers.answeredAt), sql`rowid`)
        .all();
      for (const row of rows) {
        if (typeof row.isCorrect !== 'boolean' || !isEpochMs(row.answeredAt)) {
          return failure('invalid_stored_data', 'a stored practice answer is not valid');
        }
      }
      return { ok: true, answers: rows };
    },

    statsByQuestion(examId) {
      // One indexed scan in answer order; the latest answer (ties: the later row) sets the last result.
      const rows = db
        .select({
          questionId: practiceAnswers.questionId,
          isCorrect: practiceAnswers.isCorrect,
          answeredAt: practiceAnswers.answeredAt,
        })
        .from(practiceAnswers)
        .where(eq(practiceAnswers.examId, examId))
        .orderBy(asc(practiceAnswers.answeredAt), sql`rowid`)
        .all();
      const stats = new Map<string, LoggedQuestionStats>();
      for (const row of rows) {
        if (typeof row.isCorrect !== 'boolean' || !isEpochMs(row.answeredAt)) {
          return failure('invalid_stored_data', 'a stored practice answer is not valid');
        }
        const was = stats.get(row.questionId);
        stats.set(row.questionId, {
          seen: (was?.seen ?? 0) + 1,
          correct: (was?.correct ?? 0) + (row.isCorrect ? 1 : 0),
          lastSeenAt: row.answeredAt,
          lastCorrect: row.isCorrect,
        });
      }
      return { ok: true, stats };
    },
  };
}
