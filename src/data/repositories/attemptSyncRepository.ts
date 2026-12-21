import { and, eq } from 'drizzle-orm';

import {
  MS_PER_MINUTE,
  SESSION_SCHEMA_VERSION,
  storedSessionSchema,
  type ExamSession,
} from '@/engine';

import { examConfigSchema } from '@/config/schemas/examConfig';

import type { AppDatabase } from '../db/database';
import { attempts, examForms } from '../db/schema';
import { parseStoredResult, type AttemptResult } from '../services/attemptResult';
import { needsContent, readStoredSession } from './storedSession';

/*
 * What the sync reads and writes of a simulation attempt (PROMPT 021). The session is read as it was
 * saved: no question is loaded, and nothing here returns question text to the sender.
 */

export interface AttemptForSync {
  readonly id: string;
  /** The simulation's number in its exam, from the installed form. */
  readonly simulationNumber: number;
  readonly session: ExamSession;
  readonly currentPosition: number | null;
  /** Null for an abandoned attempt, and for an old one whose result was never worked out. */
  readonly result: AttemptResult | null;
  readonly revision: number;
}

/** A finished attempt as the server holds it, checked and with times in epoch ms. */
export interface AttemptCopy {
  readonly id: string;
  readonly exam_id: string;
  readonly form_id: string;
  readonly status: 'submitted' | 'expired_submitted' | 'abandoned';
  readonly started_at: number;
  readonly submitted_at: number | null;
  readonly ended_at: number;
  readonly answers: readonly {
    readonly position: number;
    readonly questionId: string;
    readonly selectedIndex: number | null;
    readonly flagged: boolean;
    readonly answeredAt: number | null;
  }[];
  readonly current_position: number | null;
  readonly result: AttemptResult | null;
  readonly revision: number;
}

export interface AttemptSyncRepository {
  /** The attempt as it is now, or null when it, its form or its stored data cannot be used. */
  read(id: string): AttemptForSync | null;
  /**
   * D61: replaces the local answers, status, times, score and result with the server's. False, and
   * nothing is written, when the copy does not fit the local attempt.
   */
  applyServerCopy(id: string, copy: AttemptCopy, now: number): boolean;
  /**
   * PROMPT 022: saves a downloaded attempt. One that is already here is replaced only by a higher
   * revision. A new one is kept even when its content is not on this phone (storedSession.ts).
   */
  saveServerCopy(copy: AttemptCopy, now: number): 'saved' | 'unchanged' | 'unusable';
}

/** A submitted attempt has its time; an abandoned one has neither a time nor a result. */
function endFits(copy: AttemptCopy): boolean {
  return copy.status === 'abandoned'
    ? copy.submitted_at === null && copy.result === null
    : copy.submitted_at !== null;
}

const answersOf = (copy: AttemptCopy) =>
  copy.answers.map(({ selectedIndex, flagged, answeredAt }) => ({
    selectedIndex,
    flagged,
    answeredAt,
  }));

/**
 * A session for an attempt this phone has never had, or null when the copy does not fit together. When
 * it would have ended comes from its result, or from the exam's time limit for one without a result.
 */
function sessionOfCopy(copy: AttemptCopy, examMinutes: number | null): ExamSession | null {
  const { result } = copy;
  const inOrder = copy.answers.every((answer, i) => answer.position === i + 1);
  const resultFits =
    result === null ||
    (result.items.length === copy.answers.length &&
      result.items.every((item, i) => {
        const answer = copy.answers[i];
        return (
          item.questionId === answer?.questionId && item.selectedIndex === answer.selectedIndex
        );
      }));
  if (!endFits(copy) || !inOrder || !resultFits) return null;
  const limit =
    result?.timeLimitMs ??
    (examMinutes === null ? copy.ended_at - copy.started_at : examMinutes * MS_PER_MINUTE);
  const checked = storedSessionSchema.safeParse({
    schemaVersion: SESSION_SCHEMA_VERSION,
    examId: copy.exam_id,
    formId: copy.form_id,
    startedAt: copy.started_at,
    endsAt: copy.started_at + limit,
    status: copy.status,
    items: copy.answers.map(({ position, questionId }) => ({
      position,
      questionId,
      isPretest: false,
      options: [],
    })),
    answers: answersOf(copy),
    submittedAt: copy.submitted_at,
    abandonedAt: copy.status === 'abandoned' ? copy.ended_at : null,
  });
  return checked.success ? checked.data : null;
}

/** The local session with the server's answers and end, or null when they do not fit together. */
function sessionFromCopy(local: ExamSession, copy: AttemptCopy): ExamSession | null {
  const sameAttempt =
    local.examId === copy.exam_id &&
    local.formId === copy.form_id &&
    local.startedAt === copy.started_at &&
    local.items.length === copy.answers.length;
  if (!sameAttempt) return null;
  const withoutOptions = needsContent(local);
  const answersFit = local.items.every((item, i) => {
    const answer = copy.answers[i];
    return (
      answer !== undefined &&
      answer.position === item.position &&
      answer.questionId === item.questionId &&
      (answer.selectedIndex === null ||
        withoutOptions ||
        answer.selectedIndex < item.options.length)
    );
  });
  const abandoned = copy.status === 'abandoned';
  // The local result is only replaced by another one, never removed.
  if (!answersFit || !endFits(copy) || (!abandoned && copy.result === null)) return null;
  const session = {
    ...local,
    status: copy.status,
    answers: answersOf(copy),
    submittedAt: copy.submitted_at,
    abandonedAt: abandoned ? copy.ended_at : null,
  };
  const checked = storedSessionSchema.safeParse(session);
  return checked.success ? checked.data : null;
}

export function createAttemptSyncRepository(deps: {
  readonly db: AppDatabase;
  /** The (untrusted) exam configs, for the time limit of a downloaded attempt without a result. */
  readonly getExamConfig?: (examId: string) => unknown;
}): AttemptSyncRepository {
  const { db } = deps;

  function minutesOf(examId: string): number | null {
    const parsed = examConfigSchema.safeParse(deps.getExamConfig?.(examId));
    return parsed.success ? parsed.data.minutes : null;
  }

  const repository: AttemptSyncRepository = {
    read(id) {
      const row = db
        .select({ attempt: attempts, number: examForms.number })
        .from(attempts)
        .innerJoin(examForms, eq(examForms.id, attempts.formId))
        .where(and(eq(attempts.id, id), eq(attempts.mode, 'simulation')))
        .get();
      if (row === undefined) return null;
      const session = readStoredSession(row.attempt.sessionJson);
      const result = parseStoredResult(row.attempt.resultJson);
      if (session === null || !result.ok) return null;
      return {
        id,
        simulationNumber: row.number,
        session,
        currentPosition: row.attempt.currentPosition,
        result: result.result,
        revision: row.attempt.revision,
      };
    },

    applyServerCopy(id, copy, now) {
      const row = db
        .select({ sessionJson: attempts.sessionJson })
        .from(attempts)
        .where(eq(attempts.id, id))
        .get();
      const local = row === undefined ? null : readStoredSession(row.sessionJson);
      const session = local === null ? null : sessionFromCopy(local, copy);
      if (session === null) return false;
      db.update(attempts)
        .set({
          status: session.status,
          submittedAt: session.submittedAt,
          abandonedAt: session.abandonedAt,
          scorePct: copy.result?.scoreTenths ?? null,
          sessionJson: JSON.stringify(session),
          resultJson: copy.result === null ? null : JSON.stringify(copy.result),
          currentPosition: copy.current_position,
          revision: copy.revision,
          updatedAt: now,
        })
        .where(eq(attempts.id, id))
        .run();
      return true;
    },

    saveServerCopy(copy, now) {
      const existing = db
        .select({ revision: attempts.revision })
        .from(attempts)
        .where(eq(attempts.id, copy.id))
        .get();
      if (existing !== undefined) {
        if (copy.revision <= existing.revision) return 'unchanged';
        return repository.applyServerCopy(copy.id, copy, now) ? 'saved' : 'unusable';
      }
      const session = sessionOfCopy(copy, minutesOf(copy.exam_id));
      if (session === null) return 'unusable';
      db.insert(attempts)
        .values({
          id: copy.id,
          examId: session.examId,
          formId: session.formId,
          mode: 'simulation',
          status: session.status,
          startedAt: session.startedAt,
          endsAt: session.endsAt,
          submittedAt: session.submittedAt,
          abandonedAt: session.abandonedAt,
          scorePct: copy.result?.scoreTenths ?? null,
          sessionJson: JSON.stringify(session),
          schemaVersion: session.schemaVersion,
          updatedAt: now,
          currentPosition: copy.current_position,
          resultJson: copy.result === null ? null : JSON.stringify(copy.result),
          revision: copy.revision,
        })
        .run();
      return 'saved';
    },
  };
  return repository;
}
