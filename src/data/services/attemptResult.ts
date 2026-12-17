import { z } from 'zod';

import { contentIdSchema, slugSchema } from '@/config/schemas/common';
import type { ExamConfig } from '@/config/schemas/examConfig';
import type { Question } from '@/config/schemas/question';
import { pctTenths, readinessFor, type ExamSession, type ScoreReport } from '@/engine';

/*
 * The stored result of a submitted simulation (PROMPT 013). It is built once, when the attempt is
 * submitted (or, for attempts submitted before PROMPT 013, on its first read), and saved in
 * attempts.result_json. From then on the results screen, the answer review statuses, the Exams list
 * and Home read it as stored: a later content or config change never changes it.
 *
 * It holds ids, indexes and counts only, never question text. Which questions were unscored is not
 * stored per item, so nothing downstream can single them out (they are only left out of the
 * scored counts).
 */

export const ATTEMPT_RESULT_VERSION = 1;

const count = z.number().int().min(0);

const tallySchema = z.object({ correct: count, total: count }).refine((t) => t.correct <= t.total, {
  message: 'correct cannot be more than total',
});

const itemSchema = z.object({
  position: z.number().int().min(1),
  questionId: contentIdSchema,
  domainId: slugSchema,
  subtopicId: slugSchema,
  selectedIndex: z.number().int().min(0).nullable(),
  correctIndex: z.number().int().min(0),
  isCorrect: z.boolean(),
  flagged: z.boolean(),
});

export const attemptResultSchema = z
  .object({
    version: z.literal(ATTEMPT_RESULT_VERSION),
    /** Scored questions only. */
    correct: count,
    total: count,
    /** Percent correct on scored questions, in tenths (D16): 788 = 78.8%. */
    scoreTenths: z.number().int().min(0).max(1000),
    readiness: z.enum(['ready', 'close', 'not_ready']),
    /** Every domain of the exam config at submit time, in config order (scored questions only). */
    domains: z.array(tallySchema.and(z.object({ domainId: slugSchema }))),
    /** Subtopics with at least one scored question, in config order. */
    subtopics: z.array(tallySchema.and(z.object({ subtopicId: slugSchema, domainId: slugSchema }))),
    /** Counts over every question of the attempt, scored or not. */
    answered: count,
    unanswered: count,
    flagged: count,
    /** Submitted time minus start time, never more than the time limit. */
    timeUsedMs: count,
    timeLimitMs: count,
    timeRanOut: z.boolean(),
    /** Every question in exam order, for the answer review. */
    items: z.array(itemSchema),
  })
  .refine((r) => r.correct <= r.total, { message: 'correct cannot be more than total' })
  .refine((r) => r.scoreTenths === (r.total === 0 ? 0 : pctTenths(r.correct, r.total)), {
    message: 'scoreTenths does not match correct and total',
  })
  .refine((r) => r.answered + r.unanswered === r.items.length, {
    message: 'answered and unanswered must add up to the number of questions',
  })
  .refine((r) => r.timeUsedMs <= r.timeLimitMs, { message: 'time used is over the time limit' })
  .refine((r) => r.items.every((item, index) => item.position === index + 1), {
    message: 'items must be in exam order',
  });

export type AttemptResult = z.infer<typeof attemptResultSchema>;
export type AttemptResultItem = AttemptResult['items'][number];

export type BuildResult =
  | { readonly ok: true; readonly result: AttemptResult }
  | { readonly ok: false; readonly message: string };

/**
 * Builds the stored result from a scored, submitted session. `questions` must hold every question
 * of the session (the same map the score was computed from). Pure: no clock, no storage.
 */
export function buildAttemptResult(
  session: ExamSession,
  report: ScoreReport,
  exam: ExamConfig,
  questions: ReadonlyMap<string, Question>,
): BuildResult {
  if (session.submittedAt === null) return { ok: false, message: 'the session is not submitted' };
  const items: AttemptResultItem[] = [];
  for (const row of report.items) {
    const question = questions.get(row.questionId);
    if (question === undefined) {
      return { ok: false, message: `question "${row.questionId}" is missing` };
    }
    items.push({
      position: row.position,
      questionId: row.questionId,
      domainId: question.domain,
      subtopicId: question.subtopic,
      selectedIndex: row.selectedIndex,
      correctIndex: row.correctIndex,
      isCorrect: row.isCorrect,
      flagged: row.flagged,
    });
  }
  const scoreTenths = report.total === 0 ? 0 : pctTenths(report.correct, report.total);
  const timeLimitMs = session.endsAt - session.startedAt;
  const answered = items.filter((item) => item.selectedIndex !== null).length;
  const result: AttemptResult = {
    version: ATTEMPT_RESULT_VERSION,
    correct: report.correct,
    total: report.total,
    scoreTenths,
    readiness: readinessFor(scoreTenths / 10, exam.readinessBands),
    domains: report.domains.map(({ domainId, correct, total }) => ({ domainId, correct, total })),
    subtopics: report.subtopics.map(({ subtopicId, domainId, correct, total }) => ({
      subtopicId,
      domainId,
      correct,
      total,
    })),
    answered,
    unanswered: items.length - answered,
    flagged: items.filter((item) => item.flagged).length,
    timeUsedMs: Math.min(Math.max(0, session.submittedAt - session.startedAt), timeLimitMs),
    timeLimitMs,
    timeRanOut: session.status === 'expired_submitted',
    items,
  };
  const checked = attemptResultSchema.safeParse(result);
  return checked.success
    ? { ok: true, result: checked.data }
    : { ok: false, message: 'the built result is not valid' };
}

/** Parses stored result JSON. Null for an absent result; a failure for unreadable data. */
export function parseStoredResult(
  json: string | null,
): { readonly ok: true; readonly result: AttemptResult | null } | { readonly ok: false } {
  if (json === null) return { ok: true, result: null };
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false };
  }
  const parsed = attemptResultSchema.safeParse(raw);
  return parsed.success ? { ok: true, result: parsed.data } : { ok: false };
}
