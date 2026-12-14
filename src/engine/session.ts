import { validateExamForm, type ExamFormError, type QuestionLookup } from './forms';

export const MS_PER_MINUTE = 60_000;

/** Version of the session data shape. Raised (with a migration) whenever the shape changes. */
export const SESSION_SCHEMA_VERSION = 1;

export const SESSION_STATUSES = [
  'in_progress',
  'submitted',
  'expired_submitted',
  'abandoned',
] as const;

export type SessionStatus = (typeof SESSION_STATUSES)[number];

/** One question slot in a running exam. No correct answer here: nothing is revealed until scoring. */
export interface SessionItem {
  readonly position: number;
  readonly questionId: string;
  readonly isPretest: boolean;
  /** Options in their stored order (fixed simulations never shuffle). */
  readonly options: readonly string[];
}

export interface SessionAnswer {
  readonly selectedIndex: number | null;
  readonly flagged: boolean;
  /** When the current answer was chosen (epoch ms), or null if unanswered. */
  readonly answeredAt: number | null;
}

/**
 * An exam attempt. Plain JSON data only (no Map, Set, Date, undefined, functions or class
 * instances), so JSON.stringify then restoreSession gives an equal session (D17). Never changed in
 * place: every function returns a new session. Times are epoch milliseconds (UTC).
 */
export interface ExamSession {
  readonly schemaVersion: typeof SESSION_SCHEMA_VERSION;
  readonly examId: string;
  readonly formId: string;
  readonly startedAt: number;
  readonly endsAt: number;
  readonly status: SessionStatus;
  /** Ordered by position (1, 2, 3, ...). */
  readonly items: readonly SessionItem[];
  /** One per item, in the same order: answers[i] belongs to items[i]. */
  readonly answers: readonly SessionAnswer[];
  /** Set when submitted (by the user or by auto-submit); otherwise null. */
  readonly submittedAt: number | null;
  /** Set when the user abandons the exam; otherwise null. */
  readonly abandonedAt: number | null;
}

export type SessionErrorCode =
  | 'invalid_form'
  | 'invalid_time'
  | 'position_out_of_range'
  | 'option_out_of_range'
  | 'not_in_progress'
  | 'time_expired'
  | 'already_submitted';

export interface SessionError {
  readonly code: SessionErrorCode;
  readonly message: string;
  /** Present for 'invalid_form': every problem found in the form. */
  readonly formErrors?: readonly ExamFormError[];
}

export type SessionResult =
  | { readonly ok: true; readonly session: ExamSession }
  | { readonly ok: false; readonly error: SessionError };

function fail(code: SessionErrorCode, message: string): SessionResult {
  return { ok: false, error: { code, message } };
}

export function isValidTime(now: number): boolean {
  return Number.isSafeInteger(now) && now >= 0;
}

const INVALID_TIME_MESSAGE = 'now must be a whole number of milliseconds since the epoch';
const BEFORE_START_MESSAGE = 'now is before the session started';

/** Checks `now` for any change to a started session. */
function checkTime(session: ExamSession, now: number): SessionResult | null {
  if (!isValidTime(now)) return fail('invalid_time', INVALID_TIME_MESSAGE);
  if (now < session.startedAt) return fail('invalid_time', BEFORE_START_MESSAGE);
  return null;
}

export interface StartSessionInput {
  readonly form: unknown;
  readonly examConfig: unknown;
  readonly questionsById: QuestionLookup;
  /** Epoch milliseconds. */
  readonly now: number;
}

/** Starts a fixed simulation. Refuses any form that fails validateExamForm. */
export function startSession(input: StartSessionInput): SessionResult {
  if (!isValidTime(input.now)) return fail('invalid_time', INVALID_TIME_MESSAGE);
  const checked = validateExamForm(input.form, input.examConfig, input.questionsById);
  if (!checked.ok) {
    return {
      ok: false,
      error: {
        code: 'invalid_form',
        message: `the form cannot be started: ${checked.errors.length} problem(s) found`,
        formErrors: checked.errors,
      },
    };
  }

  const items: SessionItem[] = [...checked.form.items]
    .sort((a, b) => a.position - b.position)
    .map((item) => {
      // validateExamForm guarantees every question exists.
      const question = checked.questions.get(item.questionId)!;
      return {
        position: item.position,
        questionId: item.questionId,
        isPretest: item.isPretest,
        options: [...question.options],
      };
    });

  const answers: SessionAnswer[] = items.map(() => ({
    selectedIndex: null,
    flagged: false,
    answeredAt: null,
  }));

  return {
    ok: true,
    session: {
      schemaVersion: SESSION_SCHEMA_VERSION,
      examId: checked.exam.id,
      formId: checked.form.id,
      startedAt: input.now,
      endsAt: input.now + checked.exam.minutes * MS_PER_MINUTE,
      status: 'in_progress',
      items,
      answers,
      submittedAt: null,
      abandonedAt: null,
    },
  };
}

/** Shared guard for every change during the exam. Returns the item, or an error result. */
function guardChange(
  session: ExamSession,
  position: number,
  now: number,
): { index: number; item: SessionItem; answer: SessionAnswer } | SessionResult {
  const timeError = checkTime(session, now);
  if (timeError !== null) return timeError;
  if (session.status !== 'in_progress') {
    return fail('not_in_progress', `the session is ${session.status}; answers are locked`);
  }
  if (now >= session.endsAt) {
    return fail('time_expired', 'time is up; the session must be submitted');
  }
  const index = session.items.findIndex((candidate) => candidate.position === position);
  const item = session.items[index];
  const answer = session.answers[index];
  if (index < 0 || item === undefined || answer === undefined) {
    return fail(
      'position_out_of_range',
      `position ${String(position)} is out of range: must be between 1 and ${session.items.length}`,
    );
  }
  return { index, item, answer };
}

function withAnswer(session: ExamSession, index: number, answer: SessionAnswer): SessionResult {
  const answers = session.answers.map((current, i) => (i === index ? answer : current));
  return { ok: true, session: { ...session, answers } };
}

/** Selects (or changes) the answer at a position. */
export function selectAnswer(
  session: ExamSession,
  position: number,
  optionIndex: number,
  now: number,
): SessionResult {
  const guard = guardChange(session, position, now);
  if ('ok' in guard) return guard;
  const optionCount = guard.item.options.length;
  if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= optionCount) {
    return fail(
      'option_out_of_range',
      `option ${String(optionIndex)} is out of range for position ${position}: must be between 0 and ${optionCount - 1}`,
    );
  }
  return withAnswer(session, guard.index, {
    ...guard.answer,
    selectedIndex: optionIndex,
    answeredAt: now,
  });
}

/** Removes the answer at a position. The flag is kept. */
export function clearAnswer(session: ExamSession, position: number, now: number): SessionResult {
  const guard = guardChange(session, position, now);
  if ('ok' in guard) return guard;
  return withAnswer(session, guard.index, {
    ...guard.answer,
    selectedIndex: null,
    answeredAt: null,
  });
}

/** Flags or unflags a position for review. */
export function toggleFlag(session: ExamSession, position: number, now: number): SessionResult {
  const guard = guardChange(session, position, now);
  if ('ok' in guard) return guard;
  return withAnswer(session, guard.index, { ...guard.answer, flagged: !guard.answer.flagged });
}

/**
 * Submits the session. At or after endsAt it becomes "expired_submitted" (auto-submit) with
 * submittedAt = endsAt; otherwise "submitted" with submittedAt = now.
 */
export function submit(session: ExamSession, now: number): SessionResult {
  const timeError = checkTime(session, now);
  if (timeError !== null) return timeError;
  if (session.status !== 'in_progress') {
    return fail('already_submitted', `the session is already ${session.status}`);
  }
  const expired = now >= session.endsAt;
  return {
    ok: true,
    session: {
      ...session,
      status: expired ? 'expired_submitted' : 'submitted',
      submittedAt: expired ? session.endsAt : now,
    },
  };
}

/**
 * Abandons an exam in progress: status "abandoned", abandonedAt = now. An abandoned session is
 * never scored. At or after endsAt it returns "time_expired" instead, so the caller auto-submits
 * (the time-up result is never lost by abandoning).
 */
export function abandon(session: ExamSession, now: number): SessionResult {
  const timeError = checkTime(session, now);
  if (timeError !== null) return timeError;
  if (session.status !== 'in_progress') {
    return fail('not_in_progress', `the session is ${session.status}; it cannot be abandoned`);
  }
  if (now >= session.endsAt) {
    return fail('time_expired', 'time is up; the session must be submitted, not abandoned');
  }
  return { ok: true, session: { ...session, status: 'abandoned', abandonedAt: now } };
}

export interface SessionProgress {
  readonly answered: number;
  readonly unanswered: number;
  readonly flagged: number;
  readonly answeredPositions: readonly number[];
  readonly unansweredPositions: readonly number[];
  readonly flaggedPositions: readonly number[];
}

/**
 * Counts and positions for the review grid. A flagged position is also answered or unanswered.
 * Works for every status, including abandoned.
 */
export function getProgress(session: ExamSession): SessionProgress {
  const answeredPositions: number[] = [];
  const unansweredPositions: number[] = [];
  const flaggedPositions: number[] = [];
  for (const [index, item] of session.items.entries()) {
    const answer = session.answers[index];
    if (answer?.selectedIndex == null) unansweredPositions.push(item.position);
    else answeredPositions.push(item.position);
    if (answer?.flagged === true) flaggedPositions.push(item.position);
  }
  return {
    answered: answeredPositions.length,
    unanswered: unansweredPositions.length,
    flagged: flaggedPositions.length,
    answeredPositions,
    unansweredPositions,
    flaggedPositions,
  };
}
