import { and, eq, ne } from 'drizzle-orm';
import { z } from 'zod';

import { formatZodIssues, slugSchema } from '@/config/schemas/common';

import type { AppDatabase } from '../db/database';
import { userExams } from '../db/schema';
import type { IdGenerator } from '../ids';
import { currentProfile, queueProfile } from './profileQueue';
import { DATABASE_ERROR_MESSAGE, failure, isEpochMs, isoDateSchema, type Failure } from './shared';

export type UserExamErrorCode = 'invalid_input' | 'database_error' | 'invalid_stored_data';

export type UserExamFailure = Failure<UserExamErrorCode>;

export interface UserExam {
  readonly examId: string;
  readonly isCurrent: boolean;
  /** ISO calendar date (YYYY-MM-DD), or null. */
  readonly examDate: string | null;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface UserExamRepository {
  /** Makes this exam the current one; every other exam stops being current (one transaction). */
  setCurrentExam(examId: string, now: number): { readonly ok: true } | UserExamFailure;
  /** The current exam, or null if none is set. */
  getCurrentExam(): { readonly ok: true; readonly exam: UserExam | null } | UserExamFailure;
  /**
   * The exam picker's save: makes this exam the current one AND sets (or clears) its date, in ONE
   * transaction. If any write fails, nothing changes: the previous selection stays current.
   */
  saveExamSelection(
    examId: string,
    isoDate: string | null,
    now: number,
  ): { readonly ok: true } | UserExamFailure;
  /** Sets or clears the exam date. Adds the exam (not current) if it is not there yet. */
  setExamDate(
    examId: string,
    isoDate: string | null,
    now: number,
  ): { readonly ok: true } | UserExamFailure;
}

const epochMs = z
  .number()
  .refine(isEpochMs, 'must be a whole number of milliseconds since the epoch');

const userExamRowSchema = z.object({
  examId: slugSchema,
  isCurrent: z.boolean(),
  examDate: isoDateSchema.nullable(),
  createdAt: epochMs,
  updatedAt: epochMs,
});

const setCurrentSchema = z.object({ examId: slugSchema, now: epochMs });
const setDateSchema = z.object({
  examId: slugSchema,
  isoDate: isoDateSchema.nullable(),
  now: epochMs,
});

export interface UserExamRepositoryDeps {
  readonly db: AppDatabase;
  /**
   * With it, a change of the current exam or its date is also queued for the server, in the same
   * transaction (D23, PROMPT 021). Without it nothing is queued: Diagnostics tries out a save that
   * must not reach the server, and the sync itself saves the server's copy.
   */
  readonly newId?: IdGenerator;
}

export function createUserExamRepository(deps: UserExamRepositoryDeps): UserExamRepository {
  const { db, newId } = deps;

  /** Runs one save in a transaction and queues the profile if the save changed it. */
  function save(
    now: number,
    write: (tx: AppDatabase) => void,
  ): { readonly ok: true } | UserExamFailure {
    try {
      db.transaction((tx) => {
        const before = newId === undefined ? null : currentProfile(tx);
        write(tx);
        if (newId === undefined) return;
        const after = currentProfile(tx);
        const same = after?.examId === before?.examId && after?.examDate === before?.examDate;
        if (after !== null && !same) queueProfile(tx, after, now, newId());
      });
    } catch {
      return failure('database_error', DATABASE_ERROR_MESSAGE);
    }
    return { ok: true };
  }

  return {
    setCurrentExam(examId, now) {
      const parsed = setCurrentSchema.safeParse({ examId, now });
      if (!parsed.success) {
        return failure(
          'invalid_input',
          'the exam id or time is not valid',
          formatZodIssues(parsed.error),
        );
      }
      return save(now, (tx) => {
        tx.update(userExams)
          .set({ isCurrent: false, updatedAt: now })
          .where(and(eq(userExams.isCurrent, true), ne(userExams.examId, examId)))
          .run();
        tx.insert(userExams)
          .values({ examId, isCurrent: true, examDate: null, createdAt: now, updatedAt: now })
          .onConflictDoUpdate({
            target: userExams.examId,
            set: { isCurrent: true, updatedAt: now },
          })
          .run();
      });
    },

    getCurrentExam() {
      const rows = db.select().from(userExams).where(eq(userExams.isCurrent, true)).all();
      if (rows.length === 0) return { ok: true, exam: null };
      if (rows.length > 1) {
        return failure(
          'invalid_stored_data',
          `${rows.length} exams are marked current; only one may be`,
        );
      }
      const parsed = userExamRowSchema.safeParse(rows[0]);
      return parsed.success
        ? { ok: true, exam: parsed.data }
        : failure(
            'invalid_stored_data',
            'the stored current exam is not valid',
            formatZodIssues(parsed.error),
          );
    },

    saveExamSelection(examId, isoDate, now) {
      const parsed = setDateSchema.safeParse({ examId, isoDate, now });
      if (!parsed.success) {
        return failure(
          'invalid_input',
          'the exam id, date or time is not valid',
          formatZodIssues(parsed.error),
        );
      }
      return save(now, (tx) => {
        tx.update(userExams)
          .set({ isCurrent: false, updatedAt: now })
          .where(and(eq(userExams.isCurrent, true), ne(userExams.examId, examId)))
          .run();
        tx.insert(userExams)
          .values({ examId, isCurrent: true, examDate: isoDate, createdAt: now, updatedAt: now })
          .onConflictDoUpdate({
            target: userExams.examId,
            set: { isCurrent: true, examDate: isoDate, updatedAt: now },
          })
          .run();
      });
    },

    setExamDate(examId, isoDate, now) {
      const parsed = setDateSchema.safeParse({ examId, isoDate, now });
      if (!parsed.success) {
        return failure(
          'invalid_input',
          'the exam id, date or time is not valid',
          formatZodIssues(parsed.error),
        );
      }
      return save(now, (tx) => {
        tx.insert(userExams)
          .values({ examId, isCurrent: false, examDate: isoDate, createdAt: now, updatedAt: now })
          .onConflictDoUpdate({
            target: userExams.examId,
            set: { examDate: isoDate, updatedAt: now },
          })
          .run();
      });
    },
  };
}
