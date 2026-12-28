import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';

import { contentIdSchema, formatZodIssues, slugSchema } from '@/config/schemas/common';
import {
  isPlainJson,
  restoreSession,
  SESSION_STATUSES,
  storedSessionSchema,
  type ExamSession,
  type RestoreError,
} from '@/engine';

import type { AppDatabase } from '../db/database';
import { ATTEMPT_MODES, attempts } from '../db/schema';
import {
  attemptResultSchema,
  parseStoredResult,
  type AttemptResult,
} from '../services/attemptResult';
import { createContentRepository } from './contentRepository';
import { chunk, DATABASE_ERROR_MESSAGE, failure, isEpochMs, type Failure } from './shared';
import { withContent } from './storedSession';

export type AttemptMode = (typeof ATTEMPT_MODES)[number];

export type AttemptErrorCode =
  | 'invalid_input'
  | 'attempt_conflict'
  | 'attempt_locked'
  | 'database_error'
  | 'not_found'
  | 'content_missing'
  | 'invalid_stored_data'
  | 'invalid_session'
  | 'summary_mismatch';

export type AttemptFailure = Failure<AttemptErrorCode> & {
  /** Present for 'invalid_session': why restoreSession refused the stored session. */
  readonly restoreError?: RestoreError;
};

/** The summary columns of an attempt. No answers and no question data. */
export interface AttemptSummary {
  readonly id: string;
  readonly examId: string;
  readonly formId: string | null;
  readonly mode: AttemptMode;
  readonly status: ExamSession['status'];
  readonly startedAt: number;
  readonly endsAt: number | null;
  readonly submittedAt: number | null;
  readonly abandonedAt: number | null;
  /** Tenths of a percent (750 = 75.0%), or null when not scored. */
  readonly scorePct: number | null;
  readonly updatedAt: number;
  /**
   * The question the user was on (1-based), so the exam reopens there (D37). Null when never
   * recorded (attempts saved before migration 0002).
   */
  readonly currentPosition: number | null;
}

export type AttemptReadResult =
  | {
      readonly ok: true;
      readonly attempt: AttemptSummary;
      readonly session: ExamSession;
      /** True when the session is in progress but time is up: submit it at once (D17). */
      readonly mustAutoSubmit: boolean;
    }
  | AttemptFailure;

export type SummaryReadResult =
  { readonly ok: true; readonly attempt: AttemptSummary | null } | AttemptFailure;

export interface SaveSessionOptions {
  /** The attempt id (a UUID from the injected id generator). */
  readonly id: string;
  /** Epoch milliseconds, stored as updated_at. */
  readonly now: number;
  /** Score in tenths of a percent, only for a submitted session. */
  readonly scorePct?: number | null;
  /**
   * The stored result (PROMPT 013), only for a submitted session. Once an attempt has a result it
   * never changes: a later save cannot replace or remove it.
   */
  readonly result?: AttemptResult | null;
}

export type StoredResultRead =
  | {
      readonly ok: true;
      /** Null when no attempt has this id. */
      readonly attempt: AttemptSummary | null;
      /** Null when the attempt has no stored result (yet). */
      readonly result: AttemptResult | null;
    }
  | AttemptFailure;

export interface ReadOptions {
  /** The exam's config (untrusted; restoreSession validates it). */
  readonly examConfig: unknown;
  /** Epoch milliseconds, used to decide mustAutoSubmit. */
  readonly now: number;
}

export interface AttemptRepository {
  /** Saves (inserts or updates) a simulation session by id, with its summary columns. */
  saveSession(
    session: ExamSession,
    options: SaveSessionOptions,
  ): { readonly ok: true } | AttemptFailure;
  /** Reads one attempt and restores its session through the engine (stored data is untrusted). */
  getAttempt(id: string, options: ReadOptions): AttemptReadResult;
  /** The latest in-progress simulation for an exam, restored, or null if there is none. */
  getActiveSimulation(examId: string, options: ReadOptions): AttemptReadResult | null;
  /** The validated summary of one attempt (no session), or null if there is none. */
  getSummary(id: string): SummaryReadResult;
  /** The summary of the latest in-progress simulation for an exam, or null. No restore. */
  getActiveSummary(examId: string): SummaryReadResult;
  /**
   * Development content only (D33): deletes every attempt on these forms. Returns the deleted
   * attempt ids, so their outbox events can be deleted in the same transaction.
   */
  deleteAttemptsOfForms(
    formIds: readonly string[],
  ): { readonly ok: true; readonly attemptIds: readonly string[] } | AttemptFailure;
  /**
   * The latest scored simulation (submitted or expired_submitted, with a score) of each form of an
   * exam, keyed by form id. Used for the Exams list's last score (S3).
   */
  latestScoredByForm(examId: string):
    | {
        readonly ok: true;
        readonly byForm: ReadonlyMap<string, AttemptSummary>;
        /** How many scored simulations each form has (PROMPT 013: the Exams attempt count). */
        readonly countByForm: ReadonlyMap<string, number>;
      }
    | AttemptFailure;
  /**
   * The latest scored simulations of an exam (any form), newest submission first, at most
   * `limit` (PROMPT 013: Home's readiness average). Abandoned attempts never count.
   */
  recentScored(
    examId: string,
    options: { readonly limit: number },
  ): { readonly ok: true; readonly attempts: readonly AttemptSummary[] } | AttemptFailure;
  /** An attempt's summary and its stored result, validated. No session restore, no content read. */
  getStoredResult(id: string): StoredResultRead;
  /**
   * Stores the result of an attempt submitted before PROMPT 013 (computed on its first read). Only
   * writes when the attempt is scored and has no result yet; 'not_found' otherwise.
   */
  saveResult(id: string, result: AttemptResult): { readonly ok: true } | AttemptFailure;
  /**
   * Records the question the user is on, for an attempt in progress (D37). Only this column
   * changes: no session change and no outbox event. 'not_found' if no in-progress attempt has the id.
   */
  setCurrentPosition(id: string, position: number): { readonly ok: true } | AttemptFailure;
  listAttempts(
    examId: string,
    options: { readonly limit: number },
  ): { readonly ok: true; readonly attempts: readonly AttemptSummary[] } | AttemptFailure;
  /**
   * Every scored simulation of an exam (submitted or expired_submitted), oldest submission first,
   * with its stored result (null for an attempt submitted before PROMPT 013 that was never read).
   * PROMPT 015: per-question practice stats.
   */
  /**
   * Every scored simulation of an exam, oldest submission first, with its stored score and result
   * and which positions were unscored (PROMPT 017: Progress). Abandoned attempts never count.
   */
  listScoredSimulations(
    examId: string,
  ): { readonly ok: true; readonly simulations: readonly ScoredSimulation[] } | AttemptFailure;
  listScoredResults(examId: string):
    | {
        readonly ok: true;
        readonly results: readonly {
          readonly attemptId: string;
          readonly submittedAt: number;
          readonly result: AttemptResult | null;
        }[];
      }
    | AttemptFailure;
}

/**
 * The part of a stored result Progress uses (PROMPT 017). The whole result was checked against
 * attemptResultSchema when it was saved and is never changed, so only these fields are read back.
 */
export interface ProgressResult {
  /** Questions answered, scored or not. */
  readonly answered: number;
  /** Submitted time minus start time, never more than the time limit (Avg pace, D58). */
  readonly timeUsedMs: number;
  readonly items: readonly {
    readonly position: number;
    /** The question answered, so a subtopic saved before PROMPT 026 can be read as today's. */
    readonly questionId?: string;
    readonly domainId: string;
    readonly subtopicId: string;
    readonly selectedIndex: number | null;
    readonly isCorrect: boolean;
  }[];
}

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

/** The Progress fields of one stored result item, or null when one of them is not valid. */
function progressItem(value: unknown): ProgressResult['items'][number] | null {
  if (typeof value !== 'object' || value === null) return null;
  const item = value as Record<string, unknown>;
  const { position, questionId, domainId, subtopicId, selectedIndex, isCorrect } = item;
  const valid =
    isCount(position) &&
    position > 0 &&
    typeof domainId === 'string' &&
    typeof subtopicId === 'string' &&
    (selectedIndex === null || isCount(selectedIndex)) &&
    typeof isCorrect === 'boolean';
  if (!valid) return null;
  return typeof questionId === 'string'
    ? { position, questionId, domainId, subtopicId, selectedIndex, isCorrect }
    : { position, domainId, subtopicId, selectedIndex, isCorrect };
}

/**
 * A stored result's Progress fields: null when there is no result, undefined when it is not valid.
 * Checked field by field (no zod object per item), as Progress reads every simulation (2g).
 */
function parseProgressResult(json: string | null): ProgressResult | null | undefined {
  if (json === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return undefined;
  }
  if (typeof value !== 'object' || value === null) return undefined;
  const { answered, timeUsedMs, items } = value as Record<string, unknown>;
  if (!isCount(answered) || !isCount(timeUsedMs) || !Array.isArray(items)) return undefined;
  const checked: ProgressResult['items'][number][] = [];
  for (const raw of items) {
    const item = progressItem(raw);
    if (item === null) return undefined;
    checked.push(item);
  }
  return { answered, timeUsedMs, items: checked };
}

/** A scored simulation as Progress reads it (PROMPT 017). Ids, counts and positions only. */
export interface ScoredSimulation {
  readonly attemptId: string;
  readonly submittedAt: number;
  /** The stored score in tenths of a percent (D16). */
  readonly scoreTenths: number;
  /** The stored result, or null for an attempt submitted before PROMPT 013 never read since. */
  readonly result: ProgressResult | null;
  /**
   * Positions of the unscored (pretest) questions. Used only to leave them out of mastery
   * counts; never returned to the screens. Null for a downloaded simulation whose form is not on
   * this phone: nobody here can tell which ones they are (PROMPT 022).
   */
  readonly unscoredPositions: ReadonlySet<number> | null;
}

export const MAX_LIST_LIMIT = 100;

const uuidSchema = z.uuid('must be a UUID');

const saveOptionsSchema = z.object({
  id: uuidSchema,
  now: z.number().refine(isEpochMs, 'must be a whole number of milliseconds since the epoch'),
  scorePct: z.number().int('must be a whole number').min(0).max(1000).nullable().optional(),
});

const nullableEpoch = z.number().refine(isEpochMs).nullable();

const summarySchema = z.object({
  id: uuidSchema,
  examId: slugSchema,
  formId: contentIdSchema.nullable(),
  mode: z.enum(ATTEMPT_MODES),
  status: z.enum(SESSION_STATUSES),
  startedAt: z.number().refine(isEpochMs),
  endsAt: nullableEpoch,
  submittedAt: nullableEpoch,
  abandonedAt: nullableEpoch,
  scorePct: z.number().int().min(0).max(1000).nullable(),
  updatedAt: z.number().refine(isEpochMs),
  // Absent only on a database that has not run migration 0002 yet.
  currentPosition: z
    .number()
    .int()
    .min(1)
    .nullish()
    .transform((value) => value ?? null),
});

const SCORED_STATUSES: ReadonlySet<string> = new Set(['submitted', 'expired_submitted']);

type AttemptRow = typeof attempts.$inferSelect;

function rowValues(
  session: ExamSession,
  options: SaveSessionOptions,
): typeof attempts.$inferInsert {
  return {
    id: options.id,
    examId: session.examId,
    formId: session.formId,
    mode: 'simulation',
    status: session.status,
    startedAt: session.startedAt,
    endsAt: session.endsAt,
    submittedAt: session.submittedAt,
    abandonedAt: session.abandonedAt,
    scorePct: options.scorePct ?? null,
    sessionJson: JSON.stringify(session),
    schemaVersion: session.schemaVersion,
    updatedAt: options.now,
    resultJson: options.result == null ? null : JSON.stringify(options.result),
  };
}

/** What the query of listScoredSimulations answers when the form of a downloaded one is not here. */
const FORM_MISSING = 'form_missing';

/** Unscored positions as SQLite returns them: a JSON array of whole numbers above 0. */
function parseUnscoredPositions(json: unknown): ReadonlySet<number> | null {
  if (typeof json !== 'string') return null;
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  if (!Array.isArray(value) || !value.every((p) => isCount(p) && p > 0)) return null;
  return new Set(value as number[]);
}

/** Checks the session and options before anything is written. */
function checkSave(session: ExamSession, options: SaveSessionOptions): AttemptFailure | null {
  const parsedOptions = saveOptionsSchema.safeParse(options);
  if (!parsedOptions.success) {
    return failure(
      'invalid_input',
      'the save options are not valid',
      formatZodIssues(parsedOptions.error),
    );
  }
  if (!isPlainJson(session)) return failure('invalid_input', 'the session is not plain JSON data');
  const parsedSession = storedSessionSchema.safeParse(session);
  if (!parsedSession.success) {
    return failure(
      'invalid_input',
      'the session is not valid',
      formatZodIssues(parsedSession.error),
    );
  }
  const scorePct = options.scorePct ?? null;
  if (scorePct !== null && !SCORED_STATUSES.has(session.status)) {
    return failure(
      'invalid_input',
      `a score can only be saved for a submitted session, not "${session.status}"`,
    );
  }
  const result = options.result ?? null;
  if (result !== null) {
    if (!SCORED_STATUSES.has(session.status) || scorePct !== result.scoreTenths) {
      return failure('invalid_input', 'a result needs a submitted session and the same score');
    }
    const parsedResult = attemptResultSchema.safeParse(result);
    if (!parsedResult.success) {
      return failure(
        'invalid_input',
        'the result is not valid',
        formatZodIssues(parsedResult.error),
      );
    }
  }
  return null;
}

/** An existing attempt may only be updated with the same identity, and only while in progress. */
function checkExisting(
  existing: AttemptRow,
  next: typeof attempts.$inferInsert,
): AttemptFailure | null {
  if (
    existing.examId !== next.examId ||
    existing.formId !== next.formId ||
    existing.startedAt !== next.startedAt
  ) {
    return failure('attempt_conflict', 'the attempt id already belongs to a different session');
  }
  if (existing.status !== 'in_progress' && existing.sessionJson !== next.sessionJson) {
    return failure('attempt_locked', `the attempt is ${existing.status}; it can no longer change`);
  }
  if (
    existing.resultJson !== null &&
    next.resultJson != null &&
    existing.resultJson !== next.resultJson
  ) {
    return failure('attempt_locked', 'the attempt already has a different stored result');
  }
  return null;
}

/** The summary columns must agree with the restored session. */
function summaryMatches(summary: AttemptSummary, session: ExamSession, row: AttemptRow): boolean {
  return (
    summary.examId === session.examId &&
    summary.formId === session.formId &&
    summary.status === session.status &&
    summary.startedAt === session.startedAt &&
    summary.endsAt === session.endsAt &&
    summary.submittedAt === session.submittedAt &&
    summary.abandonedAt === session.abandonedAt &&
    row.schemaVersion === session.schemaVersion &&
    (summary.scorePct === null || SCORED_STATUSES.has(session.status))
  );
}

function parseSummary(row: AttemptRow | undefined): SummaryReadResult {
  if (row === undefined) return { ok: true, attempt: null };
  const parsed = summarySchema.safeParse(row);
  if (!parsed.success) {
    return failure(
      'invalid_stored_data',
      'the stored attempt summary is not valid',
      formatZodIssues(parsed.error),
    );
  }
  return { ok: true, attempt: parsed.data };
}

export function createAttemptRepository(deps: { readonly db: AppDatabase }): AttemptRepository {
  const { db } = deps;

  function activeRow(examId: string): AttemptRow | undefined {
    return db
      .select()
      .from(attempts)
      .where(
        and(
          eq(attempts.examId, examId),
          eq(attempts.mode, 'simulation'),
          eq(attempts.status, 'in_progress'),
        ),
      )
      .orderBy(desc(attempts.startedAt))
      .limit(1)
      .get();
  }
  // Questions and forms are read through the content repository, so they are validated too.
  const content = createContentRepository({
    db,
    clock: () => 0, // never used: this instance only reads
    getExamConfig: () => undefined,
  });

  function restoreRow(row: AttemptRow, options: ReadOptions): AttemptReadResult {
    const summary = summarySchema.safeParse(row);
    if (!summary.success) {
      return failure(
        'invalid_stored_data',
        'the stored attempt summary is not valid',
        formatZodIssues(summary.error),
      );
    }
    if (summary.data.formId === null) {
      return failure('invalid_stored_data', 'the stored simulation attempt has no form');
    }
    const form = content.getFormById(summary.data.formId);
    if (!form.ok) return failure('invalid_stored_data', form.error.message, form.error.problems);
    if (form.form === null) {
      return failure('content_missing', `form "${summary.data.formId}" is not installed`);
    }
    const loaded = content.getQuestionsByIds(form.form.items.map((item) => item.questionId));
    if (loaded.invalid.length > 0) {
      return failure(
        'invalid_stored_data',
        `${loaded.invalid.length} stored question(s) are not valid`,
        loaded.invalid.flatMap((q) => q.problems.map((p) => `question "${q.id}": ${p}`)),
      );
    }
    if (loaded.missing.length > 0) {
      return failure(
        'content_missing',
        `${loaded.missing.length} question(s) of form "${form.form.id}" are not installed`,
      );
    }
    const questionsById = new Map(loaded.questions.map((q) => [q.id, q] as const));
    const restored = restoreSession({
      stored: withContent(row.sessionJson, form.form, questionsById),
      form: form.form,
      examConfig: options.examConfig,
      questionsById,
      now: options.now,
    });
    if (!restored.ok) {
      return {
        ...failure('invalid_session', restored.error.message),
        restoreError: restored.error,
      };
    }
    if (!summaryMatches(summary.data, restored.session, row)) {
      return failure('summary_mismatch', 'the stored attempt summary does not match its session');
    }
    return {
      ok: true,
      attempt: summary.data,
      session: restored.session,
      mustAutoSubmit: restored.mustAutoSubmit,
    };
  }

  return {
    saveSession(session, options) {
      const problem = checkSave(session, options);
      if (problem !== null) return problem;
      const values = rowValues(session, options);
      try {
        return db.transaction((tx) => {
          const existing = tx.select().from(attempts).where(eq(attempts.id, options.id)).get();
          const blocked = existing === undefined ? null : checkExisting(existing, values);
          if (blocked !== null) return blocked;
          // A stored result is never replaced or removed by a later save (PROMPT 013).
          const kept = existing?.resultJson ?? null;
          const set = kept === null ? values : { ...values, resultJson: kept };
          tx.insert(attempts).values(values).onConflictDoUpdate({ target: attempts.id, set }).run();
          return { ok: true } as const;
        });
      } catch {
        return failure('database_error', DATABASE_ERROR_MESSAGE);
      }
    },

    getAttempt(id, options) {
      if (!uuidSchema.safeParse(id).success)
        return failure('invalid_input', 'the attempt id must be a UUID');
      const row = db.select().from(attempts).where(eq(attempts.id, id)).get();
      if (row === undefined) return failure('not_found', 'no attempt has this id');
      return restoreRow(row, options);
    },

    getActiveSimulation(examId, options) {
      const row = activeRow(examId);
      return row === undefined ? null : restoreRow(row, options);
    },

    getSummary(id) {
      if (!uuidSchema.safeParse(id).success)
        return failure('invalid_input', 'the attempt id must be a UUID');
      return parseSummary(db.select().from(attempts).where(eq(attempts.id, id)).get());
    },

    getActiveSummary(examId) {
      return parseSummary(activeRow(examId));
    },

    setCurrentPosition(id, position) {
      if (!uuidSchema.safeParse(id).success)
        return failure('invalid_input', 'the attempt id must be a UUID');
      if (!Number.isSafeInteger(position) || position < 1)
        return failure('invalid_input', 'the position must be a whole number of 1 or more');
      try {
        const updated = db
          .update(attempts)
          .set({ currentPosition: position })
          .where(and(eq(attempts.id, id), eq(attempts.status, 'in_progress')))
          .returning({ id: attempts.id })
          .all();
        return updated.length === 1
          ? ({ ok: true } as const)
          : failure('not_found', 'no attempt in progress has this id');
      } catch {
        return failure('database_error', DATABASE_ERROR_MESSAGE);
      }
    },

    deleteAttemptsOfForms(formIds) {
      try {
        return db.transaction((tx) => {
          const attemptIds: string[] = [];
          for (const part of chunk(formIds)) {
            const found = tx
              .select({ id: attempts.id })
              .from(attempts)
              .where(inArray(attempts.formId, part))
              .all();
            attemptIds.push(...found.map((row) => row.id));
            tx.delete(attempts).where(inArray(attempts.formId, part)).run();
          }
          return { ok: true, attemptIds: attemptIds.sort() } as const;
        });
      } catch {
        return failure('database_error', DATABASE_ERROR_MESSAGE);
      }
    },

    latestScoredByForm(examId) {
      const found = db
        .select()
        .from(attempts)
        .where(
          and(
            eq(attempts.examId, examId),
            eq(attempts.mode, 'simulation'),
            inArray(attempts.status, ['submitted', 'expired_submitted']),
            isNotNull(attempts.scorePct),
          ),
        )
        .orderBy(desc(attempts.submittedAt), desc(attempts.startedAt))
        .all();
      const byForm = new Map<string, AttemptSummary>();
      const countByForm = new Map<string, number>();
      for (const row of found) {
        const parsed = parseSummary(row);
        if (!parsed.ok) return parsed;
        const summary = parsed.attempt;
        if (summary === null || summary.formId === null) continue;
        countByForm.set(summary.formId, (countByForm.get(summary.formId) ?? 0) + 1);
        if (!byForm.has(summary.formId)) byForm.set(summary.formId, summary);
      }
      return { ok: true, byForm, countByForm };
    },

    recentScored(examId, options) {
      if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > MAX_LIST_LIMIT) {
        return failure('invalid_input', `limit must be a whole number from 1 to ${MAX_LIST_LIMIT}`);
      }
      const rows = db
        .select()
        .from(attempts)
        .where(
          and(
            eq(attempts.examId, examId),
            eq(attempts.mode, 'simulation'),
            inArray(attempts.status, ['submitted', 'expired_submitted']),
            isNotNull(attempts.scorePct),
          ),
        )
        .orderBy(desc(attempts.submittedAt), desc(attempts.startedAt))
        .limit(options.limit)
        .all();
      const summaries: AttemptSummary[] = [];
      for (const row of rows) {
        const parsed = parseSummary(row);
        if (!parsed.ok) return parsed;
        if (parsed.attempt !== null) summaries.push(parsed.attempt);
      }
      return { ok: true, attempts: summaries };
    },

    listScoredSimulations(examId) {
      const query = db
        .select({
          id: attempts.id,
          submittedAt: attempts.submittedAt,
          scorePct: attempts.scorePct,
          resultJson: attempts.resultJson,
          // The unscored positions, read inside SQLite so the session JSON (with its option text)
          // is never parsed in JavaScript (2g). A session without an items array gives null. A
          // downloaded one has no options and does not know them: its form does (PROMPT 022).
          unscored: sql<
            string | null
          >`CASE WHEN json_array_length(${attempts.sessionJson}, '$.items[0].options') = 0
            THEN CASE WHEN EXISTS (SELECT 1 FROM exam_forms WHERE exam_forms.id = attempts.form_id)
              THEN (SELECT json_group_array(form_item.position) FROM exam_form_items AS form_item
                    WHERE form_item.form_id = attempts.form_id AND form_item.is_pretest = 1)
              ELSE ${FORM_MISSING} END
            WHEN json_type(${attempts.sessionJson}, '$.items') = 'array'
            THEN (SELECT json_group_array(json_extract(item.value, '$.position'))
                  FROM json_each(${attempts.sessionJson}, '$.items') AS item
                  WHERE json_extract(item.value, '$.isPretest') = 1)
            END`,
        })
        .from(attempts)
        .where(
          and(
            eq(attempts.examId, examId),
            eq(attempts.mode, 'simulation'),
            inArray(attempts.status, ['submitted', 'expired_submitted']),
            isNotNull(attempts.scorePct),
          ),
        )
        .orderBy(asc(attempts.submittedAt), sql`rowid`);
      let rows;
      try {
        rows = query.all();
      } catch {
        // SQLite refuses a session that is not JSON.
        return failure('invalid_stored_data', 'a stored simulation is not valid');
      }
      const simulations: ScoredSimulation[] = [];
      for (const row of rows) {
        const result = parseProgressResult(row.resultJson ?? null);
        const formMissing = row.unscored === FORM_MISSING;
        const unscoredPositions = formMissing ? null : parseUnscoredPositions(row.unscored);
        if (
          result === undefined ||
          (unscoredPositions === null && !formMissing) ||
          !isEpochMs(row.submittedAt) ||
          typeof row.scorePct !== 'number'
        ) {
          return failure('invalid_stored_data', 'a stored simulation is not valid');
        }
        simulations.push({
          attemptId: row.id,
          submittedAt: row.submittedAt,
          scoreTenths: row.scorePct,
          result,
          unscoredPositions,
        });
      }
      return { ok: true, simulations };
    },

    listScoredResults(examId) {
      const rows = db
        .select({
          id: attempts.id,
          submittedAt: attempts.submittedAt,
          resultJson: attempts.resultJson,
        })
        .from(attempts)
        .where(
          and(
            eq(attempts.examId, examId),
            eq(attempts.mode, 'simulation'),
            inArray(attempts.status, ['submitted', 'expired_submitted']),
          ),
        )
        .orderBy(asc(attempts.submittedAt), sql`rowid`)
        .all();
      const results = [];
      for (const row of rows) {
        const stored = parseStoredResult(row.resultJson ?? null);
        if (!stored.ok || !isEpochMs(row.submittedAt)) {
          return failure('invalid_stored_data', 'a stored result is not valid');
        }
        results.push({ attemptId: row.id, submittedAt: row.submittedAt, result: stored.result });
      }
      return { ok: true, results };
    },

    getStoredResult(id) {
      if (!uuidSchema.safeParse(id).success)
        return failure('invalid_input', 'the attempt id must be a UUID');
      const row = db.select().from(attempts).where(eq(attempts.id, id)).get();
      const summary = parseSummary(row);
      if (!summary.ok) return summary;
      if (row === undefined || summary.attempt === null) {
        return { ok: true, attempt: null, result: null };
      }
      const stored = parseStoredResult(row.resultJson ?? null);
      if (!stored.ok) return failure('invalid_stored_data', 'the stored result is not valid');
      if (stored.result !== null && stored.result.scoreTenths !== summary.attempt.scorePct) {
        return failure('summary_mismatch', 'the stored result does not match the stored score');
      }
      return { ok: true, attempt: summary.attempt, result: stored.result };
    },

    saveResult(id, result) {
      if (!uuidSchema.safeParse(id).success)
        return failure('invalid_input', 'the attempt id must be a UUID');
      const parsed = attemptResultSchema.safeParse(result);
      if (!parsed.success) {
        return failure('invalid_input', 'the result is not valid', formatZodIssues(parsed.error));
      }
      try {
        const updated = db
          .update(attempts)
          .set({ resultJson: JSON.stringify(parsed.data) })
          .where(
            and(
              eq(attempts.id, id),
              inArray(attempts.status, ['submitted', 'expired_submitted']),
              eq(attempts.scorePct, parsed.data.scoreTenths),
              isNull(attempts.resultJson),
            ),
          )
          .returning({ id: attempts.id })
          .all();
        return updated.length === 1
          ? ({ ok: true } as const)
          : failure('not_found', 'no scored attempt without a result has this id and score');
      } catch {
        return failure('database_error', DATABASE_ERROR_MESSAGE);
      }
    },

    listAttempts(examId, options) {
      if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > MAX_LIST_LIMIT) {
        return failure('invalid_input', `limit must be a whole number from 1 to ${MAX_LIST_LIMIT}`);
      }
      const rows = db
        .select()
        .from(attempts)
        .where(eq(attempts.examId, examId))
        .orderBy(desc(attempts.startedAt))
        .limit(options.limit)
        .all();
      const summaries: AttemptSummary[] = [];
      for (const row of rows) {
        const parsed = summarySchema.safeParse(row);
        if (!parsed.success) {
          return failure(
            'invalid_stored_data',
            'a stored attempt summary is not valid',
            formatZodIssues(parsed.error),
          );
        }
        summaries.push(parsed.data);
      }
      return { ok: true, attempts: summaries };
    },
  };
}
