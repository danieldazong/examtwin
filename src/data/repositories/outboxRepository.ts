import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { z } from 'zod';

import { contentIdSchema, formatZodIssues, slugSchema } from '@/config/schemas/common';
import { SESSION_STATUSES, type ExamSession } from '@/engine';

import type { AppDatabase } from '../db/database';
import {
  FLASHCARD_RATINGS,
  FLASHCARD_REVIEW_SOURCES,
  outbox,
  PRACTICE_SOURCES,
} from '../db/schema';
import {
  chunk,
  DATABASE_ERROR_MESSAGE,
  failure,
  isEpochMs,
  isoDateSchema,
  parseJson,
  type Failure,
} from './shared';

/*
 * The outbox holds changes waiting to be sent to the server (src/data/sync sends them). Every event
 * is validated before it is written and again when it is read. Events carry ids, positions,
 * indexes and times only: never question text and never personal data. The one exception is the
 * comment of a question report (D82), which the user writes, and which is asked not to hold
 * personal data. It is never shown in Diagnostics, logs or crash reports.
 */

export const OUTBOX_EVENT_VERSION = 1;

/** Retries before a row is given up on (status "failed"). */
export const OUTBOX_MAX_ATTEMPTS = 10;
export const OUTBOX_BASE_BACKOFF_MS = 30_000;
export const OUTBOX_MAX_BACKOFF_MS = 30 * 60_000;
export const MAX_DUE_LIMIT = 100;
/** A failed event gets a new round of tries this long after its last one (D69). */
export const FAILED_RETRY_MS = 24 * 60 * 60_000;
/** Rounds after which an event is no longer tried by itself. It is kept. */
export const MAX_FAILED_ROUNDS = 7;

const epochMs = z
  .number()
  .refine(isEpochMs, 'must be a whole number of milliseconds since the epoch');

const snapshotAnswerSchema = z.strictObject({
  position: z.number().int().min(1),
  questionId: contentIdSchema,
  selectedIndex: z.number().int().min(0).nullable(),
  flagged: z.boolean(),
  answeredAt: epochMs.nullable(),
});

/** Version 1 of "attempt.snapshot": the whole state of one attempt, replacing any earlier one. */
export const attemptSnapshotEventSchema = z.strictObject({
  eventType: z.literal('attempt.snapshot'),
  eventVersion: z.literal(OUTBOX_EVENT_VERSION),
  attemptId: z.uuid('must be a UUID'),
  examId: slugSchema,
  formId: contentIdSchema,
  status: z.enum(SESSION_STATUSES),
  startedAt: epochMs,
  endsAt: epochMs,
  submittedAt: epochMs.nullable(),
  abandonedAt: epochMs.nullable(),
  /** Tenths of a percent (750 = 75.0%), or null when not scored. */
  scorePct: z.number().int().min(0).max(1000).nullable(),
  answers: z.array(snapshotAnswerSchema).max(1000),
});

/**
 * Version 1 of "practice.answer" (PROMPT 015): one checked practice or Question of the Day answer.
 * Ids, an index, a flag and a time only.
 */
export const practiceAnswerEventSchema = z.strictObject({
  eventType: z.literal('practice.answer'),
  eventVersion: z.literal(OUTBOX_EVENT_VERSION),
  answerId: z.uuid('must be a UUID'),
  examId: slugSchema,
  questionId: contentIdSchema,
  selectedIndex: z.number().int().min(0),
  isCorrect: z.boolean(),
  answeredAt: epochMs,
  source: z.enum(PRACTICE_SOURCES),
});

/** A card id: a content flashcard id, or the UUID of a personal card. */
const cardIdSchema = z.union([contentIdSchema, z.uuid()]);

/**
 * Version 1 of "flashcard.review" (PROMPT 016): one rating of one card. Ids, a rating, a time and
 * the deck kind only, never card text.
 */
export const flashcardReviewEventSchema = z.strictObject({
  eventType: z.literal('flashcard.review'),
  eventVersion: z.literal(OUTBOX_EVENT_VERSION),
  reviewId: z.uuid('must be a UUID'),
  examId: slugSchema,
  cardId: cardIdSchema,
  rating: z.enum(FLASHCARD_RATINGS),
  reviewedAt: epochMs,
  source: z.enum(FLASHCARD_REVIEW_SOURCES),
});

/** Version 1 of "personal_card.add" (PROMPT 016, D54): a question added to My cards. Ids only. */
export const personalCardAddEventSchema = z.strictObject({
  eventType: z.literal('personal_card.add'),
  eventVersion: z.literal(OUTBOX_EVENT_VERSION),
  cardId: z.uuid('must be a UUID'),
  examId: slugSchema,
  questionId: contentIdSchema,
  createdAt: epochMs,
});

/** Version 1 of "personal_card.remove" (PROMPT 016, D54): a personal card removed. Ids only. */
export const personalCardRemoveEventSchema = z.strictObject({
  eventType: z.literal('personal_card.remove'),
  eventVersion: z.literal(OUTBOX_EVENT_VERSION),
  cardId: z.uuid('must be a UUID'),
  examId: slugSchema,
  removedAt: epochMs,
});

/**
 * Version 1 of "profile.update" (PROMPT 021): the exam choice and its date after a change. Its
 * revision is one higher than the change before it (D61).
 */
export const profileUpdateEventSchema = z.strictObject({
  eventType: z.literal('profile.update'),
  eventVersion: z.literal(OUTBOX_EVENT_VERSION),
  currentExamId: slugSchema,
  examDate: isoDateSchema.nullable(),
  revision: z.number().int().min(1),
  changedAt: epochMs,
});

/** The reasons a user may give (D82, decision 12). The server accepts exactly these. */
export const REPORT_REASONS = ['wrong_answer', 'unclear', 'typo', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
/** Characters in a report's comment (decision 12). The server checks the same. */
export const REPORT_COMMENT_MAX = 500;

/**
 * Version 1 of "question_report.add" (PROMPT 024.2, D82): a problem reported with a question. The
 * question, a reason, an optional comment and the version of the question: never the option chosen.
 */
export const questionReportEventSchema = z.strictObject({
  eventType: z.literal('question_report.add'),
  eventVersion: z.literal(OUTBOX_EVENT_VERSION),
  reportId: z.uuid('must be a UUID'),
  examId: slugSchema,
  questionId: contentIdSchema,
  reason: z.enum(REPORT_REASONS),
  comment: z
    .string()
    .min(1)
    .max(REPORT_COMMENT_MAX)
    .refine((text) => !text.includes('\u0000'), 'must not hold a NUL character')
    .nullable(),
  contentVersion: z
    .string()
    .regex(/^[A-Za-z0-9._-]{1,64}$/, 'must be a short version code')
    .nullable(),
  createdAt: epochMs,
});

export const outboxEventSchema = z.discriminatedUnion('eventType', [
  attemptSnapshotEventSchema,
  practiceAnswerEventSchema,
  flashcardReviewEventSchema,
  personalCardAddEventSchema,
  personalCardRemoveEventSchema,
  profileUpdateEventSchema,
  questionReportEventSchema,
]);

export type OutboxEvent = z.infer<typeof outboxEventSchema>;
export type AttemptSnapshotEvent = z.infer<typeof attemptSnapshotEventSchema>;
export type PracticeAnswerEvent = z.infer<typeof practiceAnswerEventSchema>;
export type FlashcardReviewEvent = z.infer<typeof flashcardReviewEventSchema>;
export type QuestionReportEvent = z.infer<typeof questionReportEventSchema>;

/** The entity and operation columns written for each event type. */
const EVENT_TARGETS: Record<OutboxEvent['eventType'], { entity: string; operation: string }> = {
  'attempt.snapshot': { entity: 'attempt', operation: 'snapshot' },
  'practice.answer': { entity: 'practice_answer', operation: 'insert' },
  'flashcard.review': { entity: 'flashcard_review', operation: 'insert' },
  'personal_card.add': { entity: 'personal_card', operation: 'insert' },
  'personal_card.remove': { entity: 'personal_card', operation: 'delete' },
  'profile.update': { entity: 'profile', operation: 'update' },
  'question_report.add': { entity: 'question_report', operation: 'insert' },
};

/** Builds the snapshot event for a session. Copies ids, positions, indexes and times only. */
export function attemptSnapshotEvent(
  attemptId: string,
  session: ExamSession,
  scorePct: number | null,
): AttemptSnapshotEvent {
  return {
    eventType: 'attempt.snapshot',
    eventVersion: OUTBOX_EVENT_VERSION,
    attemptId,
    examId: session.examId,
    formId: session.formId,
    status: session.status,
    startedAt: session.startedAt,
    endsAt: session.endsAt,
    submittedAt: session.submittedAt,
    abandonedAt: session.abandonedAt,
    scorePct,
    answers: session.items.map((item, i) => {
      const answer = session.answers[i];
      return {
        position: item.position,
        questionId: item.questionId,
        selectedIndex: answer?.selectedIndex ?? null,
        flagged: answer?.flagged ?? false,
        answeredAt: answer?.answeredAt ?? null,
      };
    }),
  };
}

/** The dedupe key that coalesces every pending snapshot of one attempt. */
export function attemptDedupeKey(attemptId: string): string {
  return `attempt:${attemptId}`;
}

/**
 * Wait before retry number `attemptCount` (1 = after the first failure): 30 s, 1 min, 2 min, ...
 * doubling, capped at 30 min.
 */
export function backoffMs(attemptCount: number): number {
  const exponent = Math.max(0, Math.min(attemptCount - 1, 20));
  return Math.min(OUTBOX_BASE_BACKOFF_MS * 2 ** exponent, OUTBOX_MAX_BACKOFF_MS);
}

export type OutboxErrorCode = 'invalid_input' | 'invalid_event' | 'not_found' | 'database_error';
export type OutboxFailure = Failure<OutboxErrorCode>;

export interface EnqueueOptions {
  /** Pending events with the same key are coalesced: the newest payload replaces the older one. */
  readonly dedupeKey?: string | null;
  readonly now: number;
  /** The new row id (a UUID). Unused when the event is coalesced into an existing row. */
  readonly id: string;
}

export interface DueEvent {
  readonly id: string;
  readonly event: OutboxEvent;
  readonly dedupeKey: string | null;
  readonly createdAt: number;
  readonly attemptCount: number;
}

/** An event as it was when it was read: the outbox row and the revision of its payload. */
export interface SentRef {
  readonly id: string;
  readonly revision: number;
}

export interface SendableEvent extends DueEvent, SentRef {}

/** How the outbox stands. A simulation in progress is not counted: it is never sent (D62). */
export interface OutboxCounts {
  readonly pending: number;
  readonly sent: number;
  readonly failed: number;
  readonly lastSentAt: number | null;
  /** The earliest time a refused, still waiting event may be tried again, or null. */
  readonly nextAttemptAt: number | null;
}

/** Failed events of one type with one error code. Never a payload. */
export interface OutboxFailureGroup {
  readonly eventType: string;
  readonly code: string;
  readonly count: number;
}

/** One failed event, for Diagnostics: its type, code and retries. Never a payload. */
export interface FailedChange {
  readonly eventType: string;
  readonly code: string;
  readonly rounds: number;
  /** When the next round may start; null when only "Try again" starts one. */
  readonly nextRetryAt: number | null;
}

export interface MarkFailedOptions {
  /** Failures before the row is given up on. Default: OUTBOX_MAX_ATTEMPTS. */
  readonly maxAttempts?: number;
  /** Only when the payload is still the one that was sent; 'not_found' otherwise. */
  readonly revision?: number;
  /** The running app version: giving up then ends a round and plans the next one (D69). */
  readonly appVersion?: string;
}

export interface MarkFailedResult {
  readonly ok: true;
  readonly status: 'pending' | 'failed';
  readonly attemptCount: number;
  readonly nextAttemptAt: number | null;
}

export interface OutboxRepository {
  /** Validates and writes an event, or replaces the payload of the pending row with its key. */
  enqueue(
    event: unknown,
    options: EnqueueOptions,
  ): { readonly ok: true; readonly id: string; readonly coalesced: boolean } | OutboxFailure;
  /** Pending rows that are due (no retry time, or one at or before `now`), oldest first. */
  listDue(
    now: number,
    limit: number,
  ):
    | {
        readonly ok: true;
        readonly events: readonly DueEvent[];
        /** Rows whose stored payload no longer validates; never returned as events. */
        readonly invalid: readonly { readonly id: string; readonly problems: readonly string[] }[];
      }
    | OutboxFailure;
  /**
   * What the sender may send now: listDue without the simulations in progress (D62), and with each
   * event's revision.
   */
  listSendable(
    now: number,
    limit: number,
  ):
    | {
        readonly ok: true;
        readonly events: readonly SendableEvent[];
        readonly invalid: readonly SentRef[];
      }
    | OutboxFailure;
  /**
   * Marks pending rows as sent, each only if its revision is still the one that was sent: an event
   * that changed meanwhile stays pending and is sent again. Rows that are not pending are left alone.
   */
  markSent(sent: readonly SentRef[], now: number): { readonly ok: true } | OutboxFailure;
  /** True while the row is pending with this revision. */
  isUnchanged(ref: SentRef): boolean;
  /**
   * D82: the row waits until `until` without counting as a failed try, because the server will take it
   * later (a report over the daily limit). Only while it is pending with this revision.
   */
  postpone(ref: SentRef, code: string, until: number): { readonly ok: true } | OutboxFailure;
  /** Question reports made on this phone at or after `since`, sent or not (D82). */
  reportsSince(since: number): number;
  /** When this question was last reported on this phone, or null (D82). */
  lastReportAt(examId: string, questionId: string): number | null;
  /** Records a failed send: counts it, schedules the retry, and gives up after 10 attempts. */
  markFailed(
    id: string,
    safeErrorCode: string,
    now: number,
    options?: MarkFailedOptions,
  ): MarkFailedResult | OutboxFailure;
  counts(): OutboxCounts;
  failures(): readonly OutboxFailureGroup[];
  /** The failed events one by one, oldest first, at most `limit`. */
  failedChanges(limit: number): readonly FailedChange[];
  /**
   * Gives failed events a new round (D69). 'due': those whose day has passed or that another app
   * version gave up on, up to MAX_FAILED_ROUNDS. 'all': every one, counting from zero again. A failed
   * event that a newer event with its key has replaced is deleted: the newer one holds its data.
   */
  reviveFailed(
    which: 'due' | 'all',
    now: number,
    appVersion: string,
  ): { readonly ok: true; readonly revived: number } | OutboxFailure;
  /** When this personal card was removed on the phone, or null: a removal always wins. */
  cardRemovedAt(cardId: string): number | null;
  /** Every personal card with a removal in the outbox, sent or not. */
  removedCardIds(): Set<string>;
  /**
   * Deletes sent rows sent before `olderThan`. Returns how many were deleted. The removal of a personal
   * card stays while an "add" of the same card is still here: without it, sending that one again would
   * bring the card back.
   */
  purgeSent(olderThan: number): { readonly ok: true; readonly deleted: number } | OutboxFailure;
  /**
   * Development content only (D33): deletes every event of these attempts, whatever its status.
   * One that was sent before stays on the server (PROMPT 021). Returns how many were deleted.
   */
  deleteForAttempts(
    attemptIds: readonly string[],
  ): { readonly ok: true; readonly deleted: number } | OutboxFailure;
}

const uuidSchema = z.uuid('must be a UUID');

const enqueueOptionsSchema = z.strictObject({
  dedupeKey: z
    .string()
    .regex(/^[a-z][a-z0-9_.]{0,31}:[A-Za-z0-9_-]{1,128}$/, 'must look like "attempt:<id>"')
    .nullable()
    .optional(),
  now: epochMs,
  id: uuidSchema,
});

/** Error codes are short machine codes ("network_error"), never driver or server messages. */
const safeErrorCodeSchema = z.string().regex(/^[a-z0-9_]{1,64}$/, 'must be a short error code');

function checkNow(now: number): OutboxFailure | null {
  return isEpochMs(now)
    ? null
    : failure('invalid_input', 'now must be a whole number of milliseconds since the epoch');
}

/** A field of the stored payload, or null when the payload is not JSON. */
const payloadField = (path: string): SQL =>
  sql`CASE WHEN json_valid(${outbox.payloadJson}) THEN json_extract(${outbox.payloadJson}, ${path}) END`;

/** Not a simulation in progress. */
const sendable = sql`NOT (${outbox.entity} = 'attempt' AND coalesce(${payloadField('$.status')}, '') = 'in_progress')`;

function parseStoredEvent(
  payloadJson: string,
): { ok: true; event: OutboxEvent } | { ok: false; problems: string[] } {
  const json = parseJson(payloadJson);
  if (!json.ok) return { ok: false, problems: ['payload: is not valid JSON'] };
  const parsed = outboxEventSchema.safeParse(json.value);
  return parsed.success
    ? { ok: true, event: parsed.data }
    : { ok: false, problems: formatZodIssues(parsed.error) };
}

export function createOutboxRepository(deps: { readonly db: AppDatabase }): OutboxRepository {
  const { db } = deps;

  /** The type of an event from its columns, so that no payload is read. */
  function eventTypeOf(entity: string, operation: string): string {
    const known = Object.entries(EVENT_TARGETS).find(
      ([, target]) => target.entity === entity && target.operation === operation,
    );
    return known?.[0] ?? `${entity}.${operation}`;
  }

  /** Pending rows that are due and match, oldest first, split into valid events and invalid rows. */
  function readDue(now: number, limit: number, only?: SQL, orDue?: SQL) {
    const rows = db
      .select()
      .from(outbox)
      .where(
        and(
          eq(outbox.status, 'pending'),
          or(isNull(outbox.nextAttemptAt), lte(outbox.nextAttemptAt, now), orDue),
          only,
        ),
      )
      .orderBy(asc(outbox.createdAt), asc(outbox.id))
      .limit(limit)
      .all();
    const events: SendableEvent[] = [];
    const invalid: { id: string; revision: number; problems: string[] }[] = [];
    for (const { id, revision, payloadJson, dedupeKey, createdAt, attemptCount } of rows) {
      const stored = parseStoredEvent(payloadJson);
      if (stored.ok) {
        events.push({ id, revision, event: stored.event, dedupeKey, createdAt, attemptCount });
      } else invalid.push({ id, revision, problems: stored.problems });
    }
    return { events, invalid };
  }

  /** Bad input for a list, or null. */
  function checkList(now: number, limit: number): OutboxFailure | null {
    const badNow = checkNow(now);
    if (badNow !== null) return badNow;
    return !Number.isInteger(limit) || limit < 1 || limit > MAX_DUE_LIMIT
      ? failure('invalid_input', `limit must be a whole number from 1 to ${MAX_DUE_LIMIT}`)
      : null;
  }

  return {
    enqueue(event, options) {
      const parsedOptions = enqueueOptionsSchema.safeParse(options);
      if (!parsedOptions.success) {
        return failure(
          'invalid_input',
          'the enqueue options are not valid',
          formatZodIssues(parsedOptions.error),
        );
      }
      const parsed = outboxEventSchema.safeParse(event);
      if (!parsed.success) {
        return failure('invalid_event', 'the event is not valid', formatZodIssues(parsed.error));
      }
      const { dedupeKey = null, now, id } = parsedOptions.data;
      const target = EVENT_TARGETS[parsed.data.eventType];
      const payloadJson = JSON.stringify(parsed.data);
      try {
        return db.transaction((tx) => {
          const existing =
            dedupeKey === null
              ? undefined
              : tx
                  .select({ id: outbox.id })
                  .from(outbox)
                  .where(and(eq(outbox.dedupeKey, dedupeKey), eq(outbox.status, 'pending')))
                  .get();
          if (existing !== undefined) {
            tx.update(outbox)
              // A new payload is a new event to the sender: earlier failures were not about it.
              .set({
                ...target,
                payloadJson,
                revision: sql`${outbox.revision} + 1`,
                attemptCount: 0,
                nextAttemptAt: null,
                lastError: null,
                failedRounds: 0,
                failedVersion: null,
              })
              .where(eq(outbox.id, existing.id))
              .run();
            return { ok: true, id: existing.id, coalesced: true } as const;
          }
          tx.insert(outbox)
            .values({ id, ...target, payloadJson, createdAt: now, dedupeKey })
            .run();
          return { ok: true, id, coalesced: false } as const;
        });
      } catch {
        return failure('database_error', DATABASE_ERROR_MESSAGE);
      }
    },

    listDue(now, limit) {
      const problem = checkList(now, limit);
      if (problem !== null) return problem;
      const { events, invalid } = readDue(now, limit);
      return {
        ok: true,
        events: events.map(({ revision: _revision, ...event }) => event),
        invalid: invalid.map(({ id, problems }) => ({ id, problems })),
      };
    },

    listSendable(now, limit) {
      const problem = checkList(now, limit);
      if (problem !== null) return problem;
      const { events, invalid } = readDue(
        now,
        limit,
        sendable,
        // Further away than any wait: the phone's clock was set back since. Do not wait for it.
        gt(outbox.nextAttemptAt, now + OUTBOX_MAX_BACKOFF_MS),
      );
      return { ok: true, events, invalid: invalid.map(({ id, revision }) => ({ id, revision })) };
    },

    isUnchanged({ id, revision }) {
      const row = db
        .select({ revision: outbox.revision })
        .from(outbox)
        .where(and(eq(outbox.id, id), eq(outbox.status, 'pending')))
        .get();
      return row?.revision === revision;
    },

    postpone({ id, revision }, code, until) {
      const badTime = checkNow(until);
      if (badTime !== null) return badTime;
      if (!uuidSchema.safeParse(id).success) {
        return failure('invalid_input', 'the outbox id must be a UUID');
      }
      if (!safeErrorCodeSchema.safeParse(code).success) {
        return failure('invalid_input', 'the error code must be a short code like "network_error"');
      }
      try {
        db.update(outbox)
          .set({ nextAttemptAt: until, lastError: code })
          .where(
            and(eq(outbox.id, id), eq(outbox.revision, revision), eq(outbox.status, 'pending')),
          )
          .run();
        return { ok: true };
      } catch {
        return failure('database_error', DATABASE_ERROR_MESSAGE);
      }
    },

    reportsSince(since) {
      const [row] = db
        .select({ n: sql<number>`count(*)` })
        .from(outbox)
        .where(and(eq(outbox.entity, 'question_report'), gte(outbox.createdAt, since)))
        .all();
      return Number(row?.n ?? 0);
    },

    lastReportAt(examId, questionId) {
      const [row] = db
        .select({ at: sql<number | null>`max(${outbox.createdAt})` })
        .from(outbox)
        .where(
          and(
            eq(outbox.entity, 'question_report'),
            eq(payloadField('$.examId'), examId),
            eq(payloadField('$.questionId'), questionId),
          ),
        )
        .all();
      return row?.at ?? null;
    },

    markSent(sent, now) {
      const badNow = checkNow(now);
      if (badNow !== null) return badNow;
      if (!sent.every(({ id }) => uuidSchema.safeParse(id).success)) {
        return failure('invalid_input', 'every outbox id must be a UUID');
      }
      try {
        db.transaction((tx) => {
          for (const { id, revision } of sent) {
            tx.update(outbox)
              .set({ status: 'sent', sentAt: now, nextAttemptAt: null })
              .where(
                and(eq(outbox.id, id), eq(outbox.revision, revision), eq(outbox.status, 'pending')),
              )
              .run();
          }
        });
        return { ok: true };
      } catch {
        return failure('database_error', DATABASE_ERROR_MESSAGE);
      }
    },

    markFailed(id, safeErrorCode, now, options = {}) {
      const { maxAttempts = OUTBOX_MAX_ATTEMPTS, revision, appVersion } = options;
      const badNow = checkNow(now);
      if (badNow !== null) return badNow;
      if (!uuidSchema.safeParse(id).success) {
        return failure('invalid_input', 'the outbox id must be a UUID');
      }
      if (!safeErrorCodeSchema.safeParse(safeErrorCode).success) {
        return failure('invalid_input', 'the error code must be a short code like "network_error"');
      }
      try {
        return db.transaction((tx) => {
          const row = tx
            .select({ attemptCount: outbox.attemptCount, failedRounds: outbox.failedRounds })
            .from(outbox)
            .where(
              and(
                eq(outbox.id, id),
                eq(outbox.status, 'pending'),
                revision === undefined ? undefined : eq(outbox.revision, revision),
              ),
            )
            .get();
          if (row === undefined) return failure('not_found', 'no pending outbox row has this id');
          const attemptCount = row.attemptCount + 1;
          const gaveUp = attemptCount >= maxAttempts;
          const status = gaveUp ? 'failed' : 'pending';
          const endOfRound = gaveUp && appVersion !== undefined;
          const failedRounds = row.failedRounds + (endOfRound ? 1 : 0);
          const nextRound =
            endOfRound && failedRounds < MAX_FAILED_ROUNDS ? now + FAILED_RETRY_MS : null;
          const nextAttemptAt = gaveUp ? nextRound : now + backoffMs(attemptCount);
          tx.update(outbox)
            .set({
              attemptCount,
              lastError: safeErrorCode,
              status,
              nextAttemptAt,
              failedRounds,
              ...(endOfRound ? { failedVersion: appVersion } : {}),
            })
            .where(eq(outbox.id, id))
            .run();
          return { ok: true, status, attemptCount, nextAttemptAt } as const;
        });
      } catch {
        return failure('database_error', DATABASE_ERROR_MESSAGE);
      }
    },

    counts() {
      const [row] = db
        .select({
          pending: sql<number>`coalesce(sum(${outbox.status} = 'pending' AND ${sendable}), 0)`,
          sent: sql<number>`coalesce(sum(${outbox.status} = 'sent'), 0)`,
          failed: sql<number>`coalesce(sum(${outbox.status} = 'failed'), 0)`,
          lastSentAt: sql<number | null>`max(${outbox.sentAt})`,
          nextAttemptAt: sql<
            number | null
          >`min(CASE WHEN ${outbox.status} = 'pending' AND ${sendable} THEN ${outbox.nextAttemptAt} END)`,
        })
        .from(outbox)
        .all();
      return {
        pending: Number(row?.pending ?? 0),
        sent: Number(row?.sent ?? 0),
        failed: Number(row?.failed ?? 0),
        lastSentAt: row?.lastSentAt ?? null,
        nextAttemptAt: row?.nextAttemptAt ?? null,
      };
    },

    failures() {
      return db
        .select({
          entity: outbox.entity,
          operation: outbox.operation,
          code: outbox.lastError,
          count: sql<number>`count(*)`,
        })
        .from(outbox)
        .where(eq(outbox.status, 'failed'))
        .groupBy(outbox.entity, outbox.operation, outbox.lastError)
        .orderBy(asc(outbox.entity), asc(outbox.operation), asc(outbox.lastError))
        .all()
        .map(({ entity, operation, code, count }) => ({
          eventType: eventTypeOf(entity, operation),
          code: code ?? 'unknown',
          count: Number(count),
        }));
    },

    failedChanges(limit) {
      return db
        .select({
          entity: outbox.entity,
          operation: outbox.operation,
          code: outbox.lastError,
          rounds: outbox.failedRounds,
          nextRetryAt: outbox.nextAttemptAt,
        })
        .from(outbox)
        .where(eq(outbox.status, 'failed'))
        .orderBy(asc(outbox.createdAt), asc(outbox.id))
        .limit(limit)
        .all()
        .map(({ entity, operation, code, rounds, nextRetryAt }) => ({
          eventType: eventTypeOf(entity, operation),
          code: code ?? 'unknown',
          rounds,
          nextRetryAt,
        }));
    },

    reviveFailed(which, now, appVersion) {
      const badNow = checkNow(now);
      if (badNow !== null) return badNow;
      const due = and(
        lt(outbox.failedRounds, MAX_FAILED_ROUNDS),
        or(
          isNull(outbox.nextAttemptAt),
          lte(outbox.nextAttemptAt, now),
          // Further away than a day: the phone's clock was set back since.
          gt(outbox.nextAttemptAt, now + FAILED_RETRY_MS),
          sql`${outbox.failedVersion} IS NOT ${appVersion}`,
        ),
      );
      try {
        return db.transaction((tx) => {
          const failed = tx
            .select({
              id: outbox.id,
              dedupeKey: outbox.dedupeKey,
              rowid: sql<number>`${outbox}.rowid`,
              due: sql<number>`${due ?? sql`0`}`,
            })
            .from(outbox)
            .where(eq(outbox.status, 'failed'))
            .orderBy(desc(sql`${outbox}.rowid`))
            .all();
          let revived = 0;
          for (const row of failed) {
            const newer =
              row.dedupeKey === null
                ? undefined
                : tx
                    .select({ id: outbox.id })
                    .from(outbox)
                    .where(
                      and(eq(outbox.dedupeKey, row.dedupeKey), sql`${outbox}.rowid > ${row.rowid}`),
                    )
                    .get();
            if (newer !== undefined) {
              tx.delete(outbox).where(eq(outbox.id, row.id)).run();
            } else if (which === 'all' || Number(row.due) === 1) {
              tx.update(outbox)
                .set({
                  status: 'pending',
                  attemptCount: 0,
                  nextAttemptAt: null,
                  ...(which === 'all' ? { failedRounds: 0 } : {}),
                })
                .where(eq(outbox.id, row.id))
                .run();
              revived += 1;
            }
          }
          return { ok: true, revived } as const;
        });
      } catch {
        return failure('database_error', DATABASE_ERROR_MESSAGE);
      }
    },

    cardRemovedAt(cardId) {
      const [row] = db
        .select({ at: sql<number | null>`min(${payloadField('$.removedAt')})` })
        .from(outbox)
        .where(
          and(
            eq(outbox.entity, 'personal_card'),
            eq(outbox.operation, 'delete'),
            eq(payloadField('$.cardId'), cardId),
          ),
        )
        .all();
      return row?.at ?? null;
    },

    removedCardIds() {
      const found = db
        .select({ id: sql<string | null>`${payloadField('$.cardId')}` })
        .from(outbox)
        .where(and(eq(outbox.entity, 'personal_card'), eq(outbox.operation, 'delete')))
        .all();
      return new Set(found.flatMap(({ id }) => (id === null ? [] : [id])));
    },

    deleteForAttempts(attemptIds) {
      const keys = attemptIds.map(attemptDedupeKey);
      try {
        return db.transaction((tx) => {
          let deleted = 0;
          for (const part of chunk(keys)) {
            const found = tx
              .select({ n: sql<number>`count(*)` })
              .from(outbox)
              .where(inArray(outbox.dedupeKey, part))
              .get();
            tx.delete(outbox).where(inArray(outbox.dedupeKey, part)).run();
            deleted += Number(found?.n ?? 0);
          }
          return { ok: true, deleted } as const;
        });
      } catch {
        return failure('database_error', DATABASE_ERROR_MESSAGE);
      }
    },

    purgeSent(olderThan) {
      const badTime = checkNow(olderThan);
      if (badTime !== null) return badTime;
      // Rows sent before migration 0001 have no sent_at; their creation time stands in for it.
      const old = and(
        eq(outbox.status, 'sent'),
        lt(sql`coalesce(${outbox.sentAt}, ${outbox.createdAt})`, olderThan),
        or(
          ne(outbox.entity, 'personal_card'),
          ne(outbox.operation, 'delete'),
          sql`${payloadField('$.cardId')} NOT IN (
            SELECT json_extract(other.payload_json, '$.cardId') FROM outbox AS other
            WHERE other.entity = 'personal_card' AND other.status <> 'sent')`,
        ),
      );
      try {
        return db.transaction((tx) => {
          const found = tx
            .select({ n: sql<number>`count(*)` })
            .from(outbox)
            .where(old)
            .get();
          tx.delete(outbox).where(old).run();
          return { ok: true, deleted: Number(found?.n ?? 0) } as const;
        });
      } catch {
        return failure('database_error', DATABASE_ERROR_MESSAGE);
      }
    },
  };
}
