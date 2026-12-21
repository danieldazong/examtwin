import { and, eq } from 'drizzle-orm';

import { storedSessionSchema, type ExamSession } from '@/engine';

import type { AppDatabase } from '../db/database';
import { attempts, examForms } from '../db/schema';
import { parseStoredResult, type AttemptResult } from '../services/attemptResult';
import { parseJson } from './shared';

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
}

/** The local session with the server's answers and end, or null when they do not fit together. */
function sessionFromCopy(local: ExamSession, copy: AttemptCopy): ExamSession | null {
  const sameAttempt =
    local.examId === copy.exam_id &&
    local.formId === copy.form_id &&
    local.startedAt === copy.started_at &&
    local.items.length === copy.answers.length;
  if (!sameAttempt) return null;
  const answersFit = local.items.every((item, i) => {
    const answer = copy.answers[i];
    return (
      answer !== undefined &&
      answer.position === item.position &&
      answer.questionId === item.questionId &&
      (answer.selectedIndex === null || answer.selectedIndex < item.options.length)
    );
  });
  const abandoned = copy.status === 'abandoned';
  // A submitted attempt always has its time and its result; an abandoned one has neither.
  const endFits = abandoned
    ? copy.submitted_at === null && copy.result === null
    : copy.submitted_at !== null && copy.result !== null;
  if (!answersFit || !endFits) return null;
  const session = {
    ...local,
    status: copy.status,
    answers: copy.answers.map(({ selectedIndex, flagged, answeredAt }) => ({
      selectedIndex,
      flagged,
      answeredAt,
    })),
    submittedAt: copy.submitted_at,
    abandonedAt: abandoned ? copy.ended_at : null,
  };
  const checked = storedSessionSchema.safeParse(session);
  return checked.success ? checked.data : null;
}

export function createAttemptSyncRepository(deps: {
  readonly db: AppDatabase;
}): AttemptSyncRepository {
  const { db } = deps;

  function readSession(sessionJson: string): ExamSession | null {
    const json = parseJson(sessionJson);
    if (!json.ok) return null;
    const parsed = storedSessionSchema.safeParse(json.value);
    return parsed.success ? parsed.data : null;
  }

  return {
    read(id) {
      const row = db
        .select({ attempt: attempts, number: examForms.number })
        .from(attempts)
        .innerJoin(examForms, eq(examForms.id, attempts.formId))
        .where(and(eq(attempts.id, id), eq(attempts.mode, 'simulation')))
        .get();
      if (row === undefined) return null;
      const session = readSession(row.attempt.sessionJson);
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
      const local = row === undefined ? null : readSession(row.sessionJson);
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
  };
}
