import { z } from 'zod';

import { contentIdSchema, formatZodIssues, slugSchema } from '@/config/schemas/common';
import type { ExamConfig } from '@/config/schemas/examConfig';
import type { ExamFormItem } from '@/config/schemas/examForm';
import type { Question } from '@/config/schemas/question';

import { validateExamForm, type ExamFormError, type QuestionLookup } from './forms';
import {
  isValidTime,
  MS_PER_MINUTE,
  SESSION_SCHEMA_VERSION,
  SESSION_STATUSES,
  type ExamSession,
  type SessionItem,
} from './session';

/** Epoch milliseconds: a whole, non-negative, safe integer. */
const epochMs = z
  .number()
  .refine(isValidTime, 'must be a whole number of milliseconds since the epoch');

const storedItemSchema = z.strictObject({
  position: z.number().int('must be a whole number').positive('must be greater than 0'),
  questionId: contentIdSchema,
  isPretest: z.boolean(),
  options: z.array(z.string()),
});

const storedAnswerSchema = z.strictObject({
  selectedIndex: z.number().int('must be a whole number').min(0, 'must be 0 or more').nullable(),
  flagged: z.boolean(),
  answeredAt: epochMs.nullable(),
});

/**
 * Strict shape of a stored session (D17). Shape only: restoreSession also checks that it belongs to
 * the exam and form, and that its timestamps are consistent.
 */
export const storedSessionSchema = z.strictObject({
  schemaVersion: z.literal(SESSION_SCHEMA_VERSION),
  examId: slugSchema,
  formId: contentIdSchema,
  startedAt: epochMs,
  endsAt: epochMs,
  status: z.enum(SESSION_STATUSES),
  items: z.array(storedItemSchema).min(1, 'a session needs at least one item'),
  answers: z.array(storedAnswerSchema),
  submittedAt: epochMs.nullable(),
  abandonedAt: epochMs.nullable(),
});

export type RestoreErrorCode =
  | 'invalid_time'
  | 'invalid_json'
  | 'invalid_shape'
  | 'invalid_form'
  | 'exam_mismatch'
  | 'form_mismatch'
  | 'item_mismatch'
  | 'answer_mismatch'
  | 'option_out_of_range'
  | 'invalid_timestamps';

export interface RestoreError {
  readonly code: RestoreErrorCode;
  readonly message: string;
  /** Present for 'invalid_shape' and 'invalid_form': every problem found. */
  readonly details?: readonly string[];
  /** Present for 'invalid_form': the form problems, as validateExamForm reports them. */
  readonly formErrors?: readonly ExamFormError[];
}

export type RestoreResult =
  | {
      readonly ok: true;
      readonly session: ExamSession;
      /**
       * True when the session is still "in_progress" but now >= endsAt. The caller must call
       * submit(session, now) at once, which records it as "expired_submitted".
       */
      readonly mustAutoSubmit: boolean;
    }
  | { readonly ok: false; readonly error: RestoreError };

export interface RestoreSessionInput {
  /** The stored session: a JSON string, or the value JSON.parse returned. Never trusted. */
  readonly stored: unknown;
  /** The form the session claims to be for. */
  readonly form: unknown;
  readonly examConfig: unknown;
  readonly questionsById: QuestionLookup;
  /** Epoch milliseconds. */
  readonly now: number;
}

function fail(
  code: RestoreErrorCode,
  message: string,
  extra?: Partial<RestoreError>,
): RestoreResult {
  return { ok: false, error: { code, message, ...extra } };
}

const MAX_JSON_DEPTH = 32;

/**
 * True when the value contains only what JSON can carry: null, booleans, finite numbers, strings,
 * arrays and plain objects. Rejects undefined, functions, symbols, bigints, NaN, Infinity, Date, Map,
 * Set, class instances, sparse arrays and nesting deeper than MAX_JSON_DEPTH.
 */
export function isPlainJson(value: unknown, depth = 0): boolean {
  if (depth > MAX_JSON_DEPTH) return false;
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype) return false;
    for (let i = 0; i < value.length; i += 1) {
      if (!(i in value) || !isPlainJson(value[i], depth + 1)) return false;
    }
    return true;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  return Object.values(value).every((child) => isPlainJson(child, depth + 1));
}

/** Parses a JSON string, or checks an already-parsed value. Never throws. */
function toPlainJson(stored: unknown): { ok: true; value: unknown } | { ok: false } {
  let value = stored;
  if (typeof stored === 'string') {
    try {
      value = JSON.parse(stored) as unknown;
    } catch {
      return { ok: false };
    }
  }
  return isPlainJson(value) ? { ok: true, value } : { ok: false };
}

function sameOptions(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((option, i) => option === b[i]);
}

/** Every stored item must match the form item at the same position, with the current options. */
function checkItems(
  items: readonly SessionItem[],
  formItems: readonly ExamFormItem[],
  questions: ReadonlyMap<string, Question>,
): RestoreResult | null {
  const sorted = [...formItems].sort((a, b) => a.position - b.position);
  if (items.length !== sorted.length) {
    return fail(
      'item_mismatch',
      `the session has ${items.length} items; the form has ${sorted.length}`,
    );
  }
  for (const [i, item] of items.entries()) {
    const expected = sorted[i]!;
    if (item.position !== expected.position) {
      return fail(
        'item_mismatch',
        `item ${i + 1} has position ${item.position}; the form expects position ${expected.position}`,
      );
    }
    const question = questions.get(expected.questionId)!;
    if (
      item.questionId !== expected.questionId ||
      item.isPretest !== expected.isPretest ||
      !sameOptions(item.options, question.options)
    ) {
      return fail('item_mismatch', `position ${item.position} does not match the form`);
    }
  }
  return null;
}

/** The latest moment an answer may have been given: the end of the session. */
function closedAt(session: ExamSession): number {
  return session.submittedAt ?? session.abandonedAt ?? session.endsAt - 1;
}

function checkAnswers(session: ExamSession): RestoreResult | null {
  if (session.answers.length !== session.items.length) {
    return fail(
      'answer_mismatch',
      `the session has ${session.answers.length} answers for ${session.items.length} items`,
    );
  }
  const latest = Math.min(closedAt(session), session.endsAt - 1);
  for (const [i, answer] of session.answers.entries()) {
    const item = session.items[i]!;
    const { selectedIndex, answeredAt } = answer;
    if (selectedIndex !== null && selectedIndex >= item.options.length) {
      return fail(
        'option_out_of_range',
        `position ${item.position}: option ${selectedIndex} is out of range for ${item.options.length} options`,
      );
    }
    if ((selectedIndex === null) !== (answeredAt === null)) {
      return fail(
        'answer_mismatch',
        `position ${item.position}: answeredAt must be set exactly when an option is selected`,
      );
    }
    if (answeredAt !== null && (answeredAt < session.startedAt || answeredAt > latest)) {
      return fail(
        'invalid_timestamps',
        `position ${item.position}: answeredAt is outside the session window`,
      );
    }
  }
  return null;
}

function inWindow(time: number | null, session: ExamSession): boolean {
  return time !== null && time >= session.startedAt && time < session.endsAt;
}

/** endsAt and the status timestamps must agree with the exam and the status. */
function checkTimestamps(session: ExamSession, exam: ExamConfig): RestoreResult | null {
  if (session.endsAt !== session.startedAt + exam.minutes * MS_PER_MINUTE) {
    return fail('invalid_timestamps', 'endsAt must be startedAt plus the exam duration');
  }
  const { status, submittedAt, abandonedAt } = session;
  const consistent =
    (status === 'in_progress' && submittedAt === null && abandonedAt === null) ||
    (status === 'submitted' && inWindow(submittedAt, session) && abandonedAt === null) ||
    (status === 'expired_submitted' && submittedAt === session.endsAt && abandonedAt === null) ||
    (status === 'abandoned' && inWindow(abandonedAt, session) && submittedAt === null);
  if (!consistent) {
    return fail('invalid_timestamps', `submittedAt and abandonedAt do not fit status "${status}"`);
  }
  return null;
}

function restoreChecked(input: RestoreSessionInput): RestoreResult {
  if (!isValidTime(input.now)) {
    return fail('invalid_time', 'now must be a whole number of milliseconds since the epoch');
  }
  const json = toPlainJson(input.stored);
  if (!json.ok) {
    return fail('invalid_json', 'the stored session is not valid JSON data');
  }
  const parsed = storedSessionSchema.safeParse(json.value);
  if (!parsed.success) {
    const details = formatZodIssues(parsed.error);
    return fail('invalid_shape', `the stored session has ${details.length} problem(s)`, {
      details,
    });
  }
  const session: ExamSession = parsed.data;

  const checked = validateExamForm(input.form, input.examConfig, input.questionsById);
  if (!checked.ok) {
    return fail('invalid_form', `the form is not valid: ${checked.errors.length} problem(s)`, {
      details: checked.errors.map((e) => e.message),
      formErrors: checked.errors,
    });
  }
  if (session.examId !== checked.exam.id) {
    return fail(
      'exam_mismatch',
      `session is for exam "${session.examId}", not "${checked.exam.id}"`,
    );
  }
  if (session.formId !== checked.form.id) {
    return fail(
      'form_mismatch',
      `session is for form "${session.formId}", not "${checked.form.id}"`,
    );
  }

  const problem =
    checkTimestamps(session, checked.exam) ??
    checkItems(session.items, checked.form.items, checked.questions) ??
    checkAnswers(session);
  if (problem !== null) return problem;

  const mustAutoSubmit = session.status === 'in_progress' && input.now >= session.endsAt;
  return { ok: true, session, mustAutoSubmit };
}

/**
 * Restores a stored session (D17). Treats every input as untrusted: checks that it is plain JSON
 * data, matches the strict stored-session shape, belongs to this exam and form, uses the current
 * options, and has consistent timestamps. Never throws. If the session is still in progress but
 * time is up, the result says mustAutoSubmit so the caller submits it (it is never silently
 * dropped). Messages name ids and positions only, never question text.
 */
export function restoreSession(input: RestoreSessionInput): RestoreResult {
  try {
    return restoreChecked(input);
  } catch {
    // Defence in depth: a hostile value (for example a getter or proxy that throws) must not crash
    // the caller.
    return fail('invalid_json', 'the stored session could not be read');
  }
}
