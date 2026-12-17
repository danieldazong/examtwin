import { slugSchema } from '@/config/schemas/common';
import { examConfigSchema, type ExamConfig } from '@/config/schemas/examConfig';
import type { Question } from '@/config/schemas/question';
import {
  abandon,
  clearAnswer,
  pctTenths,
  scoreSession,
  selectAnswer,
  shouldAutoSubmit,
  startSession,
  submit,
  toggleFlag,
  type ExamForm,
  type ExamSession,
  type ScoreReport,
  type SessionResult,
} from '@/engine';

import type { AppDatabase } from '../db/database';
import type { IdGenerator } from '../ids';
import {
  createAttemptRepository,
  type AttemptFailure,
  type AttemptRepository,
  type AttemptSummary,
} from '../repositories/attemptRepository';
import { createContentRepository, type ContentRepository } from '../repositories/contentRepository';
import {
  attemptDedupeKey,
  attemptSnapshotEvent,
  createOutboxRepository,
} from '../repositories/outboxRepository';
import { DATABASE_ERROR_MESSAGE, isEpochMs, type Clock } from '../repositories/shared';
import { freeFormsOnlyPolicy, type AccessDenialReason, type AccessPolicy } from './accessPolicy';
import { buildAttemptResult, type AttemptResult } from './attemptResult';

/*
 * The exam session service is the only place that combines the pure engine with the repositories.
 * Every change is written through at once, and the attempt and its outbox snapshot are saved in one
 * transaction (D23). Every operation uses effectiveNow (D24), so time never moves backwards inside
 * a session. Error messages name ids and positions only, never question text.
 */

export type SessionServiceErrorCode =
  | 'invalid_input'
  | 'invalid_clock'
  | 'unknown_exam'
  | 'invalid_exam_config'
  | 'form_not_found'
  | 'content_missing'
  | 'invalid_content'
  | 'access_denied'
  | 'active_exists'
  | 'active_changed'
  | 'not_found'
  | 'not_in_progress'
  | 'not_scored'
  | 'time_expired_submitted'
  | 'score_mismatch'
  | 'invalid_stored_data'
  | 'storage_error';

export interface SessionServiceError {
  readonly code: SessionServiceErrorCode;
  readonly message: string;
  /** Present for 'access_denied'. */
  readonly reason?: AccessDenialReason;
  /** Present for 'active_exists': the simulation already in progress (D35). */
  readonly active?: { readonly attemptId: string; readonly formId: string };
}

export interface SessionServiceFailure {
  readonly ok: false;
  readonly error: SessionServiceError;
}

/** Returned instead of the requested change when time had run out: the attempt was submitted. */
export interface TimeExpiredSubmitted {
  readonly ok: false;
  readonly error: SessionServiceError & { readonly code: 'time_expired_submitted' };
  readonly attemptId: string;
  readonly session: ExamSession;
  readonly score: ScoreReport;
}

export type StartResult =
  | {
      readonly ok: true;
      readonly attemptId: string;
      readonly session: ExamSession;
      /**
       * True when a simulation of this exam was already in progress and not expired: that attempt
       * is returned (resume) instead of a second one being created (PROMPT 011).
       */
      readonly resumed: boolean;
    }
  | SessionServiceFailure;

export type ResumedAttempt =
  | {
      readonly attemptId: string;
      readonly session: ExamSession;
      readonly autoSubmitted: false;
    }
  | {
      readonly attemptId: string;
      readonly session: ExamSession;
      readonly autoSubmitted: true;
      readonly score: ScoreReport;
    };

export type ResumeResult =
  { readonly ok: true; readonly resumed: ResumedAttempt | null } | SessionServiceFailure;

export type ChangeResult =
  | { readonly ok: true; readonly session: ExamSession }
  | TimeExpiredSubmitted
  | SessionServiceFailure;

/** A finished attempt's summary and its stored result (PROMPT 013). */
export type AttemptResultRead =
  | { readonly ok: true; readonly attempt: AttemptSummary; readonly result: AttemptResult }
  | SessionServiceFailure;

export type ScoredResult =
  | {
      readonly ok: true;
      readonly session: ExamSession;
      readonly score: ScoreReport;
      /** The score as stored: tenths of a percent (750 = 75.0%). */
      readonly scorePct: number;
    }
  | SessionServiceFailure;

/**
 * One user action on the question screen (D37). Flag carries the wanted state, not a toggle, so a
 * batch can be retried safely after a failed save.
 */
export type ExamAction =
  | { readonly type: 'select'; readonly position: number; readonly optionIndex: number }
  | { readonly type: 'clear'; readonly position: number }
  | { readonly type: 'flag'; readonly position: number; readonly flagged: boolean }
  | { readonly type: 'goto'; readonly position: number };

/** The most actions one save may carry (pending ones after failures, plus the new one). */
export const MAX_ACTIONS_PER_SAVE = 500;

/**
 * An attempt opened for the question screen. Holds each question's stem only: never the correct
 * answer, the explanation or whether a question is unscored.
 */
export interface OpenedSimulation {
  readonly attemptId: string;
  readonly session: ExamSession;
  /** The question to show (1-based): the one recorded last, or 1. */
  readonly currentPosition: number;
  /** Question id to stem. */
  readonly stems: Readonly<Record<string, string>>;
}

export type OpenResult =
  ({ readonly ok: true } & OpenedSimulation) | TimeExpiredSubmitted | SessionServiceFailure;

export type ApplyResult =
  | { readonly ok: true; readonly session: ExamSession; readonly currentPosition: number }
  | TimeExpiredSubmitted
  | SessionServiceFailure;

export interface ExamSessionService {
  /**
   * Opens an attempt for the question screen. An in-progress attempt whose time is up is
   * submitted first (time_expired_submitted). A finished attempt is returned as it is.
   */
  openSimulation(attemptId: string): OpenResult;
  /**
   * Applies the actions in order and saves the result in ONE transaction (D23, D37): the session
   * and its coalesced outbox snapshot when it changed, and the current position. Nothing is written
   * if any action is invalid or a write fails. Time up: submitted instead (time_expired_submitted).
   */
  applyActions(attemptId: string, actions: readonly ExamAction[]): ApplyResult;
  /**
   * Starts a simulation after checking access (D25). Only one simulation of an exam runs at a time
   * (D35): if this same simulation is in progress it is returned (resumed: true); if another one is,
   * the start is refused with 'active_exists' and the running attempt, so the caller can offer
   * Resume, End and start, or Cancel. A running simulation whose time is up is submitted first
   * (expired_submitted), then the new one starts without asking.
   */
  startSimulation(examId: string, formNumber: number): StartResult;
  /**
   * "End Simulation M and start Simulation N" (D35): abandons the running attempt
   * `activeAttemptId` (never scored) and starts `formNumber`, both with their outbox snapshots in
   * ONE transaction (D23). Access to N is checked first. Refused with 'active_changed' if a
   * different attempt is running now. If M's time is already up it is submitted instead.
   */
  endActiveAndStart(examId: string, formNumber: number, activeAttemptId: string): StartResult;
  resumeActive(examId: string): ResumeResult;
  answer(attemptId: string, position: number, optionIndex: number): ChangeResult;
  clearAnswer(attemptId: string, position: number): ChangeResult;
  toggleFlag(attemptId: string, position: number): ChangeResult;
  submit(attemptId: string): ScoredResult;
  abandon(attemptId: string): ChangeResult;
  getResult(attemptId: string): ScoredResult;
  /**
   * The stored result of a submitted attempt (PROMPT 013), as saved at submit time: later content
   * or config changes never change it. An attempt submitted before PROMPT 013 has its result
   * computed once, here, and stored. 'not_in_progress' for an attempt still in progress,
   * 'not_scored' for an abandoned one, 'content_missing' when an older attempt's questions are no
   * longer installed.
   */
  getAttemptResult(attemptId: string): AttemptResultRead;
}

export interface ExamSessionServiceDeps {
  readonly db: AppDatabase;
  readonly clock: Clock;
  readonly newId: IdGenerator;
  /** Returns the (untrusted) config of an exam id, or undefined if the exam is unknown. */
  readonly getExamConfig: (examId: string) => unknown;
  /** Defaults to freeFormsOnlyPolicy (deny everything that is not free; D25). */
  readonly accessPolicy?: AccessPolicy;
}

/**
 * The latest time the session has recorded: its start, any answer, submit or abandon, and the
 * time it was last saved (which is itself an earlier effectiveNow).
 */
export function latestRecordedTime(session: ExamSession, savedAt: number | null = null): number {
  const times = [session.startedAt, session.submittedAt, session.abandonedAt, savedAt];
  for (const answer of session.answers) times.push(answer.answeredAt);
  return Math.max(...times.filter((t): t is number => t !== null));
}

/** D24: the clock, but never earlier than anything the session has already recorded. */
export function effectiveNow(
  clockNow: number,
  session: ExamSession,
  savedAt: number | null = null,
): number {
  return Math.max(clockNow, latestRecordedTime(session, savedAt));
}

/**
 * One action through the engine (D37). Positions are checked against the session's items. Pure: the
 * question screen uses it to show changes that are not saved yet, with the same rules as a save.
 */
export function applyExamAction(
  session: ExamSession,
  action: ExamAction,
  now: number,
): SessionResult {
  const inRange =
    Number.isSafeInteger(action.position) &&
    action.position >= 1 &&
    action.position <= session.items.length;
  if (!inRange) {
    return {
      ok: false,
      error: {
        code: 'position_out_of_range',
        message: `position ${action.position} is not in the exam`,
      },
    };
  }
  switch (action.type) {
    case 'select':
      return selectAnswer(session, action.position, action.optionIndex, now);
    case 'clear':
      return clearAnswer(session, action.position, now);
    case 'flag':
      return session.answers[action.position - 1]?.flagged === action.flagged
        ? { ok: true, session }
        : toggleFlag(session, action.position, now);
    case 'goto':
      return { ok: true, session };
  }
}

/** Score in tenths of a percent, as stored in attempts.score_pct. */
export function storedScorePct(report: ScoreReport): number {
  return report.total === 0 ? 0 : pctTenths(report.correct, report.total);
}

function fail(
  code: SessionServiceErrorCode,
  message: string,
  reason?: AccessDenialReason,
): SessionServiceFailure {
  return { ok: false, error: reason === undefined ? { code, message } : { code, message, reason } };
}

function activeExists(examId: string, attemptId: string, formId: string): SessionServiceFailure {
  return {
    ok: false,
    error: {
      code: 'active_exists',
      message: `exam "${examId}" already has a simulation in progress`,
      active: { attemptId, formId },
    },
  };
}

/** Thrown inside a transaction to roll it back; carries the typed failure out. */
class RollBack extends Error {
  constructor(readonly failure: SessionServiceFailure) {
    super(failure.error.code);
  }
}

function fromAttemptFailure(result: AttemptFailure): SessionServiceFailure {
  switch (result.error.code) {
    case 'not_found':
    case 'content_missing':
    case 'invalid_input':
      return fail(result.error.code, result.error.message);
    case 'database_error':
      return fail('storage_error', DATABASE_ERROR_MESSAGE);
    default:
      return fail('invalid_stored_data', result.error.message);
  }
}

/** A loaded attempt with everything needed to change, submit or score it. */
interface Loaded {
  readonly attemptId: string;
  readonly summary: AttemptSummary;
  readonly exam: ExamConfig;
  readonly session: ExamSession;
  readonly now: number;
}

export function createExamSessionService(deps: ExamSessionServiceDeps): ExamSessionService {
  const { db, clock, newId, getExamConfig } = deps;
  const accessPolicy = deps.accessPolicy ?? freeFormsOnlyPolicy;
  const content: ContentRepository = createContentRepository({ db, clock, getExamConfig });
  const attempts: AttemptRepository = createAttemptRepository({ db });

  function readClock(): number | SessionServiceFailure {
    const now = clock();
    return isEpochMs(now) ? now : fail('invalid_clock', 'the clock did not return a valid time');
  }

  function loadExam(examId: string): ExamConfig | SessionServiceFailure {
    if (!slugSchema.safeParse(examId).success)
      return fail('invalid_input', 'the exam id is not valid');
    const raw = getExamConfig(examId);
    if (raw === undefined) return fail('unknown_exam', `exam "${examId}" is not configured`);
    const parsed = examConfigSchema.safeParse(raw);
    return parsed.success
      ? parsed.data
      : fail('invalid_exam_config', `the config of exam "${examId}" is not valid`);
  }

  function loadQuestions(ids: readonly string[]): Map<string, Question> | SessionServiceFailure {
    const loaded = content.getQuestionsByIds(ids);
    if (loaded.invalid.length > 0) {
      return fail('invalid_content', `${loaded.invalid.length} stored question(s) are not valid`);
    }
    if (loaded.missing.length > 0) {
      return fail('content_missing', `${loaded.missing.length} question(s) are not installed`);
    }
    return new Map(loaded.questions.map((q) => [q.id, q] as const));
  }

  /**
   * Inside a transaction: saves the attempt and enqueues its snapshot (coalescing with any pending
   * snapshot of the same attempt). Throws RollBack on failure, which rolls the transaction back.
   */
  function writeAttempt(
    tx: AppDatabase,
    attemptId: string,
    session: ExamSession,
    scorePct: number | null,
    now: number,
    result: AttemptResult | null,
  ): void {
    const saved = createAttemptRepository({ db: tx }).saveSession(session, {
      id: attemptId,
      now,
      scorePct,
      result,
    });
    if (!saved.ok) throw new RollBack(fromAttemptFailure(saved));
    const event = attemptSnapshotEvent(attemptId, session, scorePct);
    const queued = createOutboxRepository({ db: tx }).enqueue(event, {
      dedupeKey: attemptDedupeKey(attemptId),
      now,
      id: newId(),
    });
    if (!queued.ok) throw new RollBack(fail('storage_error', DATABASE_ERROR_MESSAGE));
  }

  /**
   * Saves the attempt and enqueues its snapshot in ONE transaction (D23). The snapshot coalesces
   * with any pending snapshot of the same attempt. `guard` runs first, inside the transaction.
   */
  function persist(
    attemptId: string,
    session: ExamSession,
    scorePct: number | null,
    now: number,
    guard?: (repo: AttemptRepository) => SessionServiceFailure | null,
    result: AttemptResult | null = null,
  ): SessionServiceFailure | null {
    try {
      db.transaction((tx) => {
        const blocked = guard?.(createAttemptRepository({ db: tx })) ?? null;
        if (blocked !== null) throw new RollBack(blocked);
        writeAttempt(tx, attemptId, session, scorePct, now, result);
      });
      return null;
    } catch (error) {
      return error instanceof RollBack
        ? error.failure
        : fail('storage_error', DATABASE_ERROR_MESSAGE);
    }
  }

  function score(
    session: ExamSession,
    exam: ExamConfig,
  ): { report: ScoreReport; questions: Map<string, Question> } | SessionServiceFailure {
    const questions = loadQuestions(session.items.map((item) => item.questionId));
    if (!(questions instanceof Map)) return questions;
    const scored = scoreSession(session, exam, questions);
    return scored.ok
      ? { report: scored.report, questions }
      : fail('invalid_stored_data', `the attempt could not be scored: ${scored.error.code}`);
  }

  /** The stored result of a scored session (PROMPT 013), built from the same questions. */
  function resultOf(
    session: ExamSession,
    exam: ExamConfig,
    scored: { report: ScoreReport; questions: Map<string, Question> },
  ): AttemptResult | SessionServiceFailure {
    const built = buildAttemptResult(session, scored.report, exam, scored.questions);
    return built.ok ? built.result : fail('invalid_stored_data', built.message);
  }

  /** Submits, scores and saves with the score and final snapshot, atomically. */
  function submitAndSave(
    loaded: Loaded,
  ): { session: ExamSession; report: ScoreReport; scorePct: number } | SessionServiceFailure {
    const submitted = submit(loaded.session, loaded.now);
    if (!submitted.ok) return fail('not_in_progress', submitted.error.message);
    const scored = score(submitted.session, loaded.exam);
    if ('ok' in scored) return scored;
    const scorePct = storedScorePct(scored.report);
    const result = resultOf(submitted.session, loaded.exam, scored);
    if ('ok' in result) return result;
    // The session, its score and its stored result are written together, once (PROMPT 013).
    const problem = persist(
      loaded.attemptId,
      submitted.session,
      scorePct,
      loaded.now,
      undefined,
      result,
    );
    if (problem !== null) return problem;
    return { session: submitted.session, report: scored.report, scorePct };
  }

  function autoSubmit(loaded: Loaded): TimeExpiredSubmitted | SessionServiceFailure {
    const done = submitAndSave(loaded);
    if ('ok' in done) return done;
    return {
      ok: false,
      error: {
        code: 'time_expired_submitted',
        message: 'time was up; the attempt has been submitted',
      },
      attemptId: loaded.attemptId,
      session: done.session,
      score: done.report,
    };
  }

  /** Loads and restores an attempt by id, with effectiveNow worked out (D24). */
  function load(attemptId: string): Loaded | SessionServiceFailure {
    const clockNow = readClock();
    if (typeof clockNow !== 'number') return clockNow;
    const found = attempts.getSummary(attemptId);
    if (!found.ok) return fromAttemptFailure(found);
    if (found.attempt === null) return fail('not_found', 'no attempt has this id');
    const exam = loadExam(found.attempt.examId);
    if ('ok' in exam) return exam;
    const read = attempts.getAttempt(attemptId, { examConfig: exam, now: clockNow });
    if (!read.ok) return fromAttemptFailure(read);
    const now = effectiveNow(clockNow, read.session, read.attempt.updatedAt);
    return { attemptId, summary: read.attempt, exam, session: read.session, now };
  }

  /**
   * Before a new start (PROMPT 011, carried from the PROMPT 008 review): an active simulation whose
   * time is up is submitted first, as expired_submitted (attempt and outbox in one transaction,
   * D23); one still running is returned so the caller resumes it. Null means start a new one.
   */
  function settleActive(examId: string, exam: ExamConfig, formId: string): StartResult | null {
    const clockNow = readClock();
    if (typeof clockNow !== 'number') return clockNow;
    const read = attempts.getActiveSimulation(examId, { examConfig: exam, now: clockNow });
    if (read === null) return null;
    if (!read.ok) return fromAttemptFailure(read);
    const now = effectiveNow(clockNow, read.session, read.attempt.updatedAt);
    if (!read.mustAutoSubmit && !shouldAutoSubmit(read.session, now)) {
      // One simulation at a time (D35): the same one resumes; another one is refused.
      return read.session.formId === formId
        ? { ok: true, attemptId: read.attempt.id, session: read.session, resumed: true }
        : activeExists(examId, read.attempt.id, read.session.formId);
    }
    const done = submitAndSave({
      attemptId: read.attempt.id,
      summary: read.attempt,
      exam,
      session: read.session,
      now,
    });
    return 'ok' in done ? done : null;
  }

  /** A new session of this form, from its installed questions. */
  function startForm(
    form: ExamForm,
    exam: ExamConfig,
    now: number,
  ): { session: ExamSession } | SessionServiceFailure {
    const questions = loadQuestions(form.items.map((item) => item.questionId));
    if (!(questions instanceof Map)) return questions;
    const started = startSession({ form, examConfig: exam, questionsById: questions, now });
    return started.ok
      ? { session: started.session }
      : fail('invalid_content', started.error.message);
  }

  /** The exam and the installed form, after the access check (D25). */
  function prepareStart(
    examId: string,
    formNumber: number,
  ): { exam: ExamConfig; form: ExamForm } | SessionServiceFailure {
    const exam = loadExam(examId);
    if ('ok' in exam) return exam;
    if (!Number.isSafeInteger(formNumber) || formNumber < 1) {
      return fail('invalid_input', 'the form number must be a whole number of 1 or more');
    }
    const found = content.getForm(examId, formNumber);
    if (!found.ok) return fail('invalid_content', found.error.message);
    if (found.form === null) return fail('form_not_found', `form ${formNumber} is not installed`);
    const access = accessPolicy.canStartForm(examId, found.form);
    if (!access.allowed) {
      return fail('access_denied', `form ${formNumber} cannot be started`, access.reason);
    }
    return { exam, form: found.form };
  }

  function change(
    attemptId: string,
    apply: (session: ExamSession, now: number) => SessionResult,
  ): ChangeResult {
    const loaded = load(attemptId);
    if ('ok' in loaded) return loaded;
    if (loaded.session.status !== 'in_progress') {
      return fail('not_in_progress', `the attempt is ${loaded.session.status}`);
    }
    if (shouldAutoSubmit(loaded.session, loaded.now)) return autoSubmit(loaded);
    const changed = apply(loaded.session, loaded.now);
    if (!changed.ok) return fail('invalid_input', changed.error.message);
    const problem = persist(attemptId, changed.session, null, loaded.now);
    return problem ?? { ok: true, session: changed.session };
  }

  const service: ExamSessionService = {
    openSimulation(attemptId) {
      const loaded = load(attemptId);
      if ('ok' in loaded) return loaded;
      if (shouldAutoSubmit(loaded.session, loaded.now)) return autoSubmit(loaded);
      const questions = loadQuestions(loaded.session.items.map((item) => item.questionId));
      if (!(questions instanceof Map)) return questions;
      const stems: Record<string, string> = {};
      for (const [id, question] of questions) stems[id] = question.stem;
      const recorded = loaded.summary.currentPosition;
      const currentPosition =
        recorded !== null && recorded <= loaded.session.items.length ? recorded : 1;
      return { ok: true, attemptId, session: loaded.session, currentPosition, stems };
    },

    applyActions(attemptId, actions) {
      if (!Array.isArray(actions) || actions.length === 0) {
        return fail('invalid_input', 'there are no actions to save');
      }
      if (actions.length > MAX_ACTIONS_PER_SAVE) {
        return fail(
          'invalid_input',
          `at most ${MAX_ACTIONS_PER_SAVE} actions can be saved at once`,
        );
      }
      const loaded = load(attemptId);
      if ('ok' in loaded) return loaded;
      if (loaded.session.status !== 'in_progress') {
        return fail('not_in_progress', `the attempt is ${loaded.session.status}`);
      }
      if (shouldAutoSubmit(loaded.session, loaded.now)) return autoSubmit(loaded);
      let session = loaded.session;
      let position = loaded.summary.currentPosition ?? 1;
      for (const action of actions) {
        const applied = applyExamAction(session, action, loaded.now);
        if (!applied.ok) return fail('invalid_input', applied.error.message);
        session = applied.session;
        position = action.position;
      }
      const changed = session !== loaded.session;
      try {
        db.transaction((tx) => {
          if (changed) writeAttempt(tx, attemptId, session, null, loaded.now, null);
          const recorded = createAttemptRepository({ db: tx }).setCurrentPosition(
            attemptId,
            position,
          );
          if (!recorded.ok) throw new RollBack(fromAttemptFailure(recorded));
        });
      } catch (error) {
        return error instanceof RollBack
          ? error.failure
          : fail('storage_error', DATABASE_ERROR_MESSAGE);
      }
      return { ok: true, session, currentPosition: position };
    },

    startSimulation(examId, formNumber) {
      const ready = prepareStart(examId, formNumber);
      if ('ok' in ready) return ready;
      const { exam, form } = ready;
      const settled = settleActive(examId, exam, form.id);
      if (settled !== null) return settled;
      const now = readClock();
      if (typeof now !== 'number') return now;
      const started = startForm(form, exam, now);
      if (!('session' in started)) return started;

      const attemptId = newId();
      const problem = persist(attemptId, started.session, null, now, (repo) => {
        const active = repo.getActiveSummary(examId);
        if (!active.ok) return fromAttemptFailure(active);
        return active.attempt === null
          ? null
          : fail('active_exists', `exam "${examId}" already has a simulation in progress`);
      });
      return problem ?? { ok: true, attemptId, session: started.session, resumed: false };
    },

    endActiveAndStart(examId, formNumber, activeAttemptId) {
      const ready = prepareStart(examId, formNumber);
      if ('ok' in ready) return ready;
      const { exam, form } = ready;
      const clockNow = readClock();
      if (typeof clockNow !== 'number') return clockNow;
      const read = attempts.getActiveSimulation(examId, { examConfig: exam, now: clockNow });
      if (read !== null && !read.ok) return fromAttemptFailure(read);
      if (read === null || read.attempt.id !== activeAttemptId) {
        return fail('active_changed', 'the simulation in progress is not the one to end');
      }
      const now = effectiveNow(clockNow, read.session, read.attempt.updatedAt);
      if (read.mustAutoSubmit || shouldAutoSubmit(read.session, now)) {
        // Its time is up: submit it (never abandon a finished attempt), then start normally.
        return service.startSimulation(examId, formNumber);
      }
      if (read.session.formId === form.id) {
        return { ok: true, attemptId: read.attempt.id, session: read.session, resumed: true };
      }
      const ended = abandon(read.session, now);
      if (!ended.ok) return fail('not_in_progress', ended.error.message);
      const started = startForm(form, exam, now);
      if (!('session' in started)) return started;
      const attemptId = newId();
      try {
        db.transaction((tx) => {
          const active = createAttemptRepository({ db: tx }).getActiveSummary(examId);
          if (!active.ok) throw new RollBack(fromAttemptFailure(active));
          if (active.attempt?.id !== activeAttemptId) {
            throw new RollBack(
              fail('active_changed', 'the simulation in progress is not the one to end'),
            );
          }
          writeAttempt(tx, activeAttemptId, ended.session, null, now, null);
          writeAttempt(tx, attemptId, started.session, null, now, null);
        });
      } catch (error) {
        return error instanceof RollBack
          ? error.failure
          : fail('storage_error', DATABASE_ERROR_MESSAGE);
      }
      return { ok: true, attemptId, session: started.session, resumed: false };
    },

    resumeActive(examId) {
      const exam = loadExam(examId);
      if ('ok' in exam) return exam;
      const clockNow = readClock();
      if (typeof clockNow !== 'number') return clockNow;
      const read = attempts.getActiveSimulation(examId, { examConfig: exam, now: clockNow });
      if (read === null) return { ok: true, resumed: null };
      if (!read.ok) return fromAttemptFailure(read);
      const loaded: Loaded = {
        attemptId: read.attempt.id,
        summary: read.attempt,
        exam,
        session: read.session,
        now: effectiveNow(clockNow, read.session, read.attempt.updatedAt),
      };
      if (!shouldAutoSubmit(loaded.session, loaded.now)) {
        return {
          ok: true,
          resumed: { attemptId: loaded.attemptId, session: loaded.session, autoSubmitted: false },
        };
      }
      const done = submitAndSave(loaded);
      if ('ok' in done) return done;
      return {
        ok: true,
        resumed: {
          attemptId: loaded.attemptId,
          session: done.session,
          autoSubmitted: true,
          score: done.report,
        },
      };
    },

    answer(attemptId, position, optionIndex) {
      return change(attemptId, (session, now) => selectAnswer(session, position, optionIndex, now));
    },

    clearAnswer(attemptId, position) {
      return change(attemptId, (session, now) => clearAnswer(session, position, now));
    },

    toggleFlag(attemptId, position) {
      return change(attemptId, (session, now) => toggleFlag(session, position, now));
    },

    submit(attemptId) {
      const loaded = load(attemptId);
      if ('ok' in loaded) return loaded;
      if (loaded.session.status !== 'in_progress') {
        return fail('not_in_progress', `the attempt is already ${loaded.session.status}`);
      }
      const done = submitAndSave(loaded);
      if ('ok' in done) return done;
      return { ok: true, session: done.session, score: done.report, scorePct: done.scorePct };
    },

    abandon(attemptId) {
      return change(attemptId, (session, now) => abandon(session, now));
    },

    getResult(attemptId) {
      const loaded = load(attemptId);
      if ('ok' in loaded) return loaded;
      const { session, summary } = loaded;
      if (session.status === 'in_progress') {
        return fail('not_in_progress', 'the attempt has not been submitted');
      }
      if (session.status === 'abandoned') {
        return fail('not_scored', 'an abandoned attempt is never scored');
      }
      // Re-score from the restored session; the stored score is only a cross-check.
      const scored = score(session, loaded.exam);
      if ('ok' in scored) return scored;
      const scorePct = storedScorePct(scored.report);
      if (summary.scorePct !== scorePct) {
        return fail('score_mismatch', 'the stored score does not match the re-scored attempt');
      }
      return { ok: true, session, score: scored.report, scorePct };
    },

    getAttemptResult(attemptId) {
      const stored = attempts.getStoredResult(attemptId);
      if (!stored.ok) return fromAttemptFailure(stored);
      const { attempt } = stored;
      if (attempt === null) return fail('not_found', 'no attempt has this id');
      if (attempt.status === 'in_progress') {
        return fail('not_in_progress', 'the attempt has not been submitted');
      }
      if (attempt.status === 'abandoned') {
        return fail('not_scored', 'an abandoned attempt is never scored');
      }
      if (stored.result !== null) return { ok: true, attempt, result: stored.result };
      return computeOnce(attempt);
    },
  };

  /**
   * For an attempt submitted before PROMPT 013: score it from the restored session, check that
   * the score matches the one stored at submit time, then store the result once.
   */
  function computeOnce(attempt: AttemptSummary): AttemptResultRead {
    const loaded = load(attempt.id);
    if ('ok' in loaded) return loaded;
    const scored = score(loaded.session, loaded.exam);
    if ('ok' in scored) return scored;
    if (attempt.scorePct !== null && attempt.scorePct !== storedScorePct(scored.report)) {
      return fail('score_mismatch', 'the stored score does not match the re-scored attempt');
    }
    const result = resultOf(loaded.session, loaded.exam, scored);
    if ('ok' in result) return result;
    const saved = attempts.saveResult(attempt.id, result);
    if (!saved.ok) {
      // Stored meanwhile by another read: use that one, so every read sees the same result.
      const again = attempts.getStoredResult(attempt.id);
      if (again.ok && again.attempt !== null && again.result !== null) {
        return { ok: true, attempt: again.attempt, result: again.result };
      }
      return fromAttemptFailure(saved);
    }
    return { ok: true, attempt, result };
  }
  return service;
}
