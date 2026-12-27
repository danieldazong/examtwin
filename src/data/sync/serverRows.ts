import { z } from 'zod';

import { contentIdSchema, slugSchema } from '@/config/schemas/common';

import { FLASHCARD_RATINGS, FLASHCARD_REVIEW_SOURCES, PRACTICE_SOURCES } from '../db/schema';
import type { AttemptForSync } from '../repositories/attemptSyncRepository';
import {
  flashcardReviewSchema,
  personalCardSchema,
  type FlashcardReview,
  type PersonalCard,
} from '../repositories/flashcardRepository';
import {
  REPORT_COMMENT_MAX,
  REPORT_REASONS,
  type OutboxEvent,
} from '../repositories/outboxRepository';
import { practiceAnswerSchema, type PracticeAnswer } from '../repositories/practiceRepository';
import { isoDateSchema } from '../repositories/shared';
import { attemptResultSchema } from '../services/attemptResult';

/*
 * What the app sends to the server and reads back (PROMPT 021): one strict schema per table. A row
 * holds ids, indexes, flags and times only. The schemas are strict and every text field has a fixed
 * form, so question text, card text or an email address cannot get through: the row is refused here,
 * before any request.
 */

const isoTime = z.iso.datetime();
const revision = z.number().int().min(1);

const practiceAnswerRow = z.strictObject({
  id: z.uuid(),
  user_id: z.uuid(),
  exam_id: slugSchema,
  question_id: contentIdSchema,
  /** The option's letter: the app's option 0 is A. */
  selected_option: z.string().regex(/^[A-Z]$/),
  correct: z.boolean(),
  answered_at: isoTime,
  source: z.enum(PRACTICE_SOURCES),
});

const flashcardReviewRow = z.strictObject({
  id: z.uuid(),
  user_id: z.uuid(),
  exam_id: slugSchema,
  card_id: z.union([contentIdSchema, z.uuid()]),
  rating: z.enum(FLASHCARD_RATINGS),
  reviewed_at: isoTime,
  source: z.enum(FLASHCARD_REVIEW_SOURCES),
});

const personalCardRow = z.strictObject({
  id: z.uuid(),
  user_id: z.uuid(),
  exam_id: slugSchema,
  question_id: contentIdSchema,
  created_at: isoTime,
  deleted_at: isoTime.nullable(),
});

const personalCardRemoval = z.strictObject({ id: z.uuid(), deleted_at: isoTime });

/**
 * A question report (D82). No user_id and no time: the server takes both from the request. The comment
 * is the one text the user writes; it is sent as it is and never read back.
 */
const questionReportRow = z.strictObject({
  id: z.uuid(),
  exam_id: slugSchema,
  question_id: contentIdSchema,
  reason: z.enum(REPORT_REASONS),
  comment: z.string().min(1).max(REPORT_COMMENT_MAX).nullable(),
  content_version: z
    .string()
    .regex(/^[A-Za-z0-9._-]{1,64}$/)
    .nullable(),
});

/** One answer inside attempts.answers, in the app's own form (times in epoch ms). */
const attemptAnswer = z.strictObject({
  position: z.number().int().min(1),
  questionId: contentIdSchema,
  selectedIndex: z.number().int().min(0).nullable(),
  flagged: z.boolean(),
  answeredAt: z.number().int().min(0).nullable(),
});

/**
 * The form of attempts.answers this app writes (D71): { schemaVersion, items }. Version 1 was the plain
 * list that PROMPT 021 sent.
 */
export const ANSWERS_VERSION = 2;

const answerItems = z.array(attemptAnswer).max(1000);

/** Only finished simulations have a row (D62): "in_progress" is not a valid status here. */
export const FINISHED_STATUSES = ['submitted', 'expired_submitted', 'abandoned'] as const;

const attemptRow = z.strictObject({
  id: z.uuid(),
  user_id: z.uuid(),
  exam_id: slugSchema,
  form_id: contentIdSchema,
  simulation_number: z.number().int().min(1),
  status: z.enum(FINISHED_STATUSES),
  started_at: isoTime,
  submitted_at: isoTime.nullable(),
  ended_at: isoTime,
  answers: z.strictObject({ schemaVersion: z.literal(ANSWERS_VERSION), items: answerItems }),
  current_position: z.number().int().min(1).nullable(),
  result: attemptResultSchema.nullable(),
  revision,
});

const profileRow = z.strictObject({
  id: z.uuid(),
  field_id: slugSchema,
  current_exam_id: slugSchema,
  exam_date: isoDateSchema.nullable(),
  revision,
});

export type AttemptRow = z.infer<typeof attemptRow>;
export type ProfileRow = z.infer<typeof profileRow>;
export type ServerRow = Readonly<Record<string, unknown>> & { readonly id: string };

/** Epoch ms as the server's timestamp, or undefined when no date can hold it. */
function serverTime(epochMs: number | null): string | null | undefined {
  if (epochMs === null) return null;
  const date = new Date(epochMs);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function checked<T extends ServerRow>(schema: z.ZodType<T>, row: unknown): T | null {
  const parsed = schema.safeParse(row);
  return parsed.success ? parsed.data : null;
}

/** A practice or Question of the Day answer. Null when it is not valid to send. */
export function practiceAnswerRowOf(
  event: Extract<OutboxEvent, { eventType: 'practice.answer' }>,
  userId: string,
): ServerRow | null {
  return checked(practiceAnswerRow, {
    id: event.answerId,
    user_id: userId,
    exam_id: event.examId,
    question_id: event.questionId,
    selected_option: String.fromCharCode('A'.charCodeAt(0) + event.selectedIndex),
    correct: event.isCorrect,
    answered_at: serverTime(event.answeredAt),
    source: event.source,
  });
}

export function flashcardReviewRowOf(
  event: Extract<OutboxEvent, { eventType: 'flashcard.review' }>,
  userId: string,
): ServerRow | null {
  return checked(flashcardReviewRow, {
    id: event.reviewId,
    user_id: userId,
    exam_id: event.examId,
    card_id: event.cardId,
    rating: event.rating,
    reviewed_at: serverTime(event.reviewedAt),
    source: event.source,
  });
}

/** An added personal card. `removedAt` is set when the phone has removed it since: it is born removed. */
export function personalCardRowOf(
  event: Extract<OutboxEvent, { eventType: 'personal_card.add' }>,
  userId: string,
  removedAt: number | null,
): ServerRow | null {
  return checked(personalCardRow, {
    id: event.cardId,
    user_id: userId,
    exam_id: event.examId,
    question_id: event.questionId,
    created_at: serverTime(event.createdAt),
    deleted_at: serverTime(removedAt),
  });
}

export function personalCardRemovalOf(
  event: Extract<OutboxEvent, { eventType: 'personal_card.remove' }>,
): ServerRow | null {
  return checked(personalCardRemoval, {
    id: event.cardId,
    deleted_at: serverTime(event.removedAt),
  });
}

/** A question report. Null when it is not valid to send, or its question is not of its exam. */
export function questionReportRowOf(
  event: Extract<OutboxEvent, { eventType: 'question_report.add' }>,
): ServerRow | null {
  if (!event.questionId.startsWith(`${event.examId.toUpperCase()}-`)) return null;
  return checked(questionReportRow, {
    id: event.reportId,
    exam_id: event.examId,
    question_id: event.questionId,
    reason: event.reason,
    comment: event.comment,
    content_version: event.contentVersion,
  });
}

/** A finished simulation. Null while it is in progress (D62) or when it is not valid to send. */
export function attemptRowOf(attempt: AttemptForSync, userId: string): AttemptRow | null {
  const { session } = attempt;
  return checked(attemptRow, {
    id: attempt.id,
    user_id: userId,
    exam_id: session.examId,
    form_id: session.formId,
    simulation_number: attempt.simulationNumber,
    status: session.status,
    started_at: serverTime(session.startedAt),
    submitted_at: serverTime(session.submittedAt),
    ended_at: serverTime(session.submittedAt ?? session.abandonedAt),
    answers: {
      schemaVersion: ANSWERS_VERSION,
      items: session.items.map((item, i) => ({
        position: item.position,
        questionId: item.questionId,
        selectedIndex: session.answers[i]?.selectedIndex ?? null,
        flagged: session.answers[i]?.flagged ?? false,
        answeredAt: session.answers[i]?.answeredAt ?? null,
      })),
    },
    current_position: attempt.currentPosition,
    result: attempt.result,
    revision: attempt.revision,
  });
}

export function profileRowOf(
  event: Extract<OutboxEvent, { eventType: 'profile.update' }>,
  userId: string,
  fieldId: string,
): ProfileRow | null {
  return checked(profileRow, {
    id: userId,
    field_id: fieldId,
    current_exam_id: event.currentExamId,
    exam_date: event.examDate,
    revision: event.revision,
  });
}

// Reading (D61) ------------------------------------------------------------------------------

/** A server timestamp ("2026-12-21T10:00:00+00:00") as epoch ms. */
const serverTimestamp = z.iso
  .datetime({ offset: true })
  .transform((text) => Math.floor(Date.parse(text)));

/** Both known forms of attempts.answers, read as the list of answers. */
const readAnswers = z.union([
  answerItems,
  z
    .object({ schemaVersion: z.literal(ANSWERS_VERSION), items: answerItems })
    .transform(({ items }) => items),
]);

const newerAnswers = z.object({
  answers: z.object({
    schemaVersion: z
      .number()
      .int()
      .min(ANSWERS_VERSION + 1),
  }),
});

/** True for an attempt whose answers a newer app version wrote, in a form this one cannot read. */
export function hasNewerAnswers(row: unknown): boolean {
  return newerAnswers.safeParse(row).success;
}

const attemptCopy = z.object({
  id: z.uuid(),
  exam_id: slugSchema,
  form_id: contentIdSchema,
  status: z.enum(FINISHED_STATUSES),
  started_at: serverTimestamp,
  submitted_at: serverTimestamp.nullable(),
  ended_at: serverTimestamp,
  answers: readAnswers,
  current_position: z.number().int().min(1).nullable(),
  result: attemptResultSchema.nullable(),
  revision,
});

const profileCopy = z.object({
  id: z.uuid(),
  field_id: slugSchema,
  current_exam_id: slugSchema.nullable(),
  exam_date: isoDateSchema.nullable(),
  revision,
});

const practiceAnswerCopy = practiceAnswerRow
  .omit({ user_id: true })
  .extend({ answered_at: serverTimestamp })
  .strip();
const reviewCopy = flashcardReviewRow
  .omit({ user_id: true })
  .extend({ reviewed_at: serverTimestamp })
  .strip();
const cardCopy = personalCardRow
  .omit({ user_id: true })
  .extend({ created_at: serverTimestamp, deleted_at: serverTimestamp.nullable() })
  .strip();

export type ServerAttempt = z.infer<typeof attemptCopy>;
export type ServerProfile = z.infer<typeof profileCopy>;

/** The columns read back, by table. */
export const ATTEMPT_COLUMNS = Object.keys(attemptCopy.shape).join(',');
export const PROFILE_COLUMNS = Object.keys(profileCopy.shape).join(',');
export const PRACTICE_ANSWER_COLUMNS = Object.keys(practiceAnswerCopy.shape).join(',');
export const REVIEW_COLUMNS = Object.keys(reviewCopy.shape).join(',');
export const CARD_COLUMNS = Object.keys(cardCopy.shape).join(',');

const markSchema = z.object({ id: z.uuid(), changed_at: z.iso.datetime({ offset: true }) });

/** Where a row stands in the server's order (D66), or null when it does not say. */
export function changeMark(row: unknown): { readonly at: string; readonly id: string } | null {
  const parsed = markSchema.safeParse(row);
  return parsed.success ? { at: parsed.data.changed_at, id: parsed.data.id } : null;
}

const versionSchema = z.object({ id: z.uuid(), revision });

/** Only which row it is and its revision: enough when the server already has the same one. */
export function rowVersion(row: unknown): z.infer<typeof versionSchema> | null {
  const parsed = versionSchema.safeParse(row);
  return parsed.success ? parsed.data : null;
}

export function parseServerAttempt(row: unknown): ServerAttempt | null {
  const parsed = attemptCopy.safeParse(row);
  return parsed.success ? parsed.data : null;
}

/** A downloaded answer in the phone's form, checked by the same schema as one given here. */
export function parseServerAnswer(row: unknown): PracticeAnswer | null {
  const { success, data } = practiceAnswerCopy.safeParse(row);
  if (!success) return null;
  const local = practiceAnswerSchema.safeParse({
    id: data.id,
    examId: data.exam_id,
    questionId: data.question_id,
    selectedIndex: data.selected_option.charCodeAt(0) - 'A'.charCodeAt(0),
    isCorrect: data.correct,
    answeredAt: data.answered_at,
    source: data.source,
  });
  return local.success ? local.data : null;
}

export function parseServerReview(row: unknown): FlashcardReview | null {
  const { success, data } = reviewCopy.safeParse(row);
  if (!success) return null;
  const local = flashcardReviewSchema.safeParse({
    id: data.id,
    examId: data.exam_id,
    cardId: data.card_id,
    rating: data.rating,
    reviewedAt: data.reviewed_at,
    source: data.source,
  });
  return local.success ? local.data : null;
}

export function parseServerCard(
  row: unknown,
): { readonly card: PersonalCard; readonly removed: boolean } | null {
  const { success, data } = cardCopy.safeParse(row);
  if (!success) return null;
  const local = personalCardSchema.safeParse({
    id: data.id,
    examId: data.exam_id,
    questionId: data.question_id,
    createdAt: data.created_at,
  });
  return local.success ? { card: local.data, removed: data.deleted_at !== null } : null;
}

export function parseServerProfile(row: unknown): ServerProfile | null {
  const parsed = profileCopy.safeParse(row);
  return parsed.success ? parsed.data : null;
}
