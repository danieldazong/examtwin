import { z } from 'zod';

import { contentIdSchema, slugSchema } from '@/config/schemas/common';
import type { Clock } from '@/lib/clock';

import type { AppDatabase } from '../db/database';
import type { IdGenerator } from '../ids';
import type { ContentRepository } from '../repositories/contentRepository';
import {
  createOutboxRepository,
  OUTBOX_EVENT_VERSION,
  REPORT_COMMENT_MAX,
  REPORT_REASONS,
  type ReportReason,
} from '../repositories/outboxRepository';
import { failure, isEpochMs, type Failure } from '../repositories/shared';
import type { PracticeService } from './practiceService';

/*
 * "Report a problem" with a question (PROMPT 024.2, D82). A report is saved on the phone as an outbox
 * event and sent by the sync like any other change, so it waits while offline. It holds the question,
 * a reason, the optional comment and the question's version: never the selected option. The server
 * keeps to REPORTS_PER_DAY in 24 hours; this phone counts its own first, so that it can say so before
 * thanking.
 */

export { REPORT_COMMENT_MAX, REPORT_REASONS, type ReportReason };

/** Reports in any 24 hours (decision 12). The server's limit is the same (serverSchema.test.ts). */
export const REPORTS_PER_DAY = 20;
export const REPORT_WINDOW_MS = 24 * 60 * 60_000;

export type ReportErrorCode =
  'invalid_input' | 'not_eligible' | 'limit_reached' | 'invalid_clock' | 'storage_error';
export type ReportFailure = Failure<ReportErrorCode>;

export interface ReportService {
  /** True when this question may be reported now: it can be seen, and not in a simulation in progress. */
  canReport(examId: string, questionId: string): boolean;
  /** True when this phone sent REPORTS_PER_DAY reports in the last 24 hours. */
  limitReached(): boolean;
  /** When this question was last reported on this phone, or null. */
  reportedAt(examId: string, questionId: string): number | null;
  /** Saves a report to be sent. The comment is trimmed; an empty one is no comment. */
  send(
    examId: string,
    questionId: string,
    reason: ReportReason,
    comment: string,
  ): { readonly ok: true } | ReportFailure;
}

export interface ReportServiceDeps {
  readonly db: AppDatabase;
  readonly clock: Clock;
  readonly newId: IdGenerator;
  readonly content: Pick<ContentRepository, 'getQuestionsByIds'>;
  readonly practice: Pick<PracticeService, 'eligibleQuestions'>;
}

const inputSchema = z.strictObject({
  examId: slugSchema,
  questionId: contentIdSchema,
  reason: z.enum(REPORT_REASONS),
  comment: z.string().max(REPORT_COMMENT_MAX * 4),
});

/** The comment as it is stored: no NUL (the server cannot hold one), trimmed, null when empty. */
export function cleanComment(comment: string): string | null {
  const text = comment.replace(/\u0000/g, '').trim();
  return text.length === 0 ? null : text;
}

export function createReportService(deps: ReportServiceDeps): ReportService {
  const { db, clock, newId, content, practice } = deps;
  const outbox = createOutboxRepository({ db });

  function open(examId: string, questionId: string): boolean {
    try {
      const eligible = practice.eligibleQuestions(examId);
      return (
        eligible.ok &&
        !eligible.excluded.has(questionId) &&
        eligible.questions.some((q) => q.id === questionId)
      );
    } catch {
      return false;
    }
  }

  function sentSince(now: number): number {
    return outbox.reportsSince(now - REPORT_WINDOW_MS);
  }

  return {
    canReport: open,

    limitReached() {
      const now = clock();
      try {
        return isEpochMs(now) && sentSince(now) >= REPORTS_PER_DAY;
      } catch {
        // Unknown: sending says so if it cannot be saved.
        return false;
      }
    },

    reportedAt(examId, questionId) {
      try {
        return outbox.lastReportAt(examId, questionId);
      } catch {
        return null;
      }
    },

    send(examId, questionId, reason, comment) {
      const input = inputSchema.safeParse({ examId, questionId, reason, comment });
      if (!input.success) return failure('invalid_input', 'the report is not valid');
      const text = cleanComment(input.data.comment);
      if (text !== null && text.length > REPORT_COMMENT_MAX) {
        return failure('invalid_input', `the comment is longer than ${REPORT_COMMENT_MAX}`);
      }
      const now = clock();
      if (!isEpochMs(now)) return failure('invalid_clock', 'the clock did not return a valid time');
      if (!open(examId, questionId)) {
        return failure('not_eligible', 'this question cannot be reported now');
      }
      const read = content.getQuestionsByIds([questionId]);
      const question = read.questions.find((q) => q.id === questionId && q.exam === examId);
      if (question === undefined) return failure('not_eligible', 'the question is not here');
      try {
        return db.transaction((tx) => {
          const queue = createOutboxRepository({ db: tx });
          if (queue.reportsSince(now - REPORT_WINDOW_MS) >= REPORTS_PER_DAY) {
            return failure('limit_reached', 'the daily report limit is reached');
          }
          const queued = queue.enqueue(
            {
              eventType: 'question_report.add',
              eventVersion: OUTBOX_EVENT_VERSION,
              reportId: newId(),
              examId,
              questionId,
              reason,
              comment: text,
              contentVersion: String(question.version),
              createdAt: now,
            },
            { now, id: newId() },
          );
          return queued.ok
            ? ({ ok: true } as const)
            : failure('storage_error', 'the report could not be saved');
        });
      } catch {
        return failure('storage_error', 'the report could not be saved');
      }
    },
  };
}
