import { devContent as bundledDevContent } from '@dev-content';
import { z } from 'zod';

import { formatZodIssues, slugSchema } from '@/config/schemas/common';
import { examConfigSchema } from '@/config/schemas/examConfig';

import type { AppDatabase } from './db/database';
import { createAttemptRepository } from './repositories/attemptRepository';
import { createContentRepository } from './repositories/contentRepository';
import { createFlashcardRepository } from './repositories/flashcardRepository';
import { createOutboxRepository } from './repositories/outboxRepository';
import type { Clock } from './repositories/shared';

/*
 * Development content on the device (D18, D33). The ONLY file allowed to import "@dev-content"
 * (lint). Two locks keep the AI-drafted questions out of release builds:
 *   1. Bundle time: metro.config.js resolves "@dev-content" to the content only when
 *      EXPO_PUBLIC_DEV_CONTENT=1; otherwise to a stub that exports null.
 *   2. Run time: load() refuses unless this is a development build (__DEV__) AND the bundle holds
 *      the content (not the stub). Any refusal throws DevContentError and writes nothing.
 */

export type DevContentErrorCode =
  | 'not_development_build'
  | 'not_bundled'
  | 'invalid_bundle'
  | 'invalid_content'
  | 'simulation_in_progress'
  | 'storage_error';

/** Why development content could not be loaded or removed. Never contains question text. */
export class DevContentError extends Error {
  override readonly name = 'DevContentError';

  constructor(
    readonly code: DevContentErrorCode,
    message: string,
    readonly problems: readonly string[] = [],
  ) {
    super(message);
  }
}

export interface DevContentLoaded {
  readonly questionCount: number;
  readonly formCount: number;
  /** Development flashcards written (PROMPT 016). */
  readonly flashcardCount: number;
}

export interface DevContentRemoved {
  readonly questionCount: number;
  readonly formCount: number;
  readonly attemptCount: number;
  /** Development flashcards deleted (PROMPT 016). */
  readonly flashcardCount: number;
}

export interface DevContentService {
  /** Validates and writes the bundled development content as drafts. Throws DevContentError. */
  load(): DevContentLoaded;
  /**
   * Deletes every draft question, the forms that use them and their attempts, and every draft
   * flashcard. Throws too.
   */
  remove(): DevContentRemoved;
}

export interface DevContentDeps {
  readonly db: AppDatabase;
  readonly clock: Clock;
  /** Returns the (untrusted) config of an exam id, or undefined if the exam is unknown. */
  readonly getExamConfig: (examId: string) => unknown;
  /** True only in development builds (__DEV__). */
  readonly isDev: boolean;
  /** What "@dev-content" resolved to: the content, or null (the stub). Untrusted. */
  readonly bundle: unknown;
}

/** What "@dev-content" resolved to in this bundle. */
export const bundledContent: unknown = bundledDevContent;

const bundleSchema = z.record(
  slugSchema,
  z.strictObject({
    questions: z.array(z.unknown()),
    forms: z.array(z.unknown()),
    /** Development flashcards (PROMPT 016, D51); optional so an exam may have none. */
    flashcards: z.array(z.unknown()).optional(),
  }),
);

/** Just enough of a bundled form to compare it with the installed one. Full checks come later. */
const formItemsSchema = z.object({
  id: z.string(),
  items: z.array(
    z.object({ position: z.number(), questionId: z.string(), isPretest: z.boolean() }),
  ),
});

type FormItem = z.infer<typeof formItemsSchema>['items'][number];

const itemKey = (items: readonly FormItem[]) =>
  [...items]
    .sort((a, b) => a.position - b.position)
    .map((i) => `${i.position}:${i.questionId}:${i.isPretest ? 1 : 0}`)
    .join('|');

/**
 * A simulation in progress is restored against its form's installed items, so a load that changes
 * them would leave it impossible to resume or submit (PROMPT 026). Such a load is refused: the
 * simulation is finished first, and nothing is lost.
 */
function refuseIfActiveFormChanges(tx: AppDatabase, examId: string, forms: readonly unknown[]) {
  const active = createAttemptRepository({ db: tx }).getActiveSummary(examId);
  if (!active.ok) throw new RollBack(new DevContentError('storage_error', active.error.message));
  const formId = active.attempt?.formId ?? null;
  if (formId === null) return;
  const installed = createContentRepository({
    db: tx,
    clock: () => 0, // never used: this instance only reads
    getExamConfig: () => undefined,
  }).getFormById(formId);
  if (!installed.ok || installed.form === null) return;
  const incoming = forms
    .map((raw) => formItemsSchema.safeParse(raw))
    .find((parsed) => parsed.success && parsed.data.id === formId);
  if (incoming?.data === undefined) return;
  if (itemKey(incoming.data.items) === itemKey(installed.form.items)) return;
  throw new RollBack(
    new DevContentError(
      'simulation_in_progress',
      `${examId}: a simulation in progress uses form "${formId}", which this content changes`,
    ),
  );
}

/** Carries a typed failure out of a transaction, rolling it back. */
class RollBack extends Error {
  constructor(readonly error: DevContentError) {
    super(error.code);
  }
}

function inTransaction<T>(db: AppDatabase, work: (tx: AppDatabase) => T): T {
  try {
    return db.transaction((tx) => work(tx));
  } catch (error) {
    if (error instanceof RollBack) throw error.error;
    throw new DevContentError(
      'storage_error',
      'the database rejected the change; nothing was written',
    );
  }
}

export function createDevContentService(deps: DevContentDeps): DevContentService {
  const requireDevBuild = () => {
    if (deps.isDev !== true) {
      throw new DevContentError(
        'not_development_build',
        'development content is only available in development builds',
      );
    }
  };

  return {
    load() {
      requireDevBuild();
      if (deps.bundle === null || deps.bundle === undefined) {
        throw new DevContentError(
          'not_bundled',
          'this build does not include development content (set EXPO_PUBLIC_DEV_CONTENT=1 and clear the Metro cache)',
        );
      }
      const parsed = bundleSchema.safeParse(deps.bundle);
      if (!parsed.success) {
        throw new DevContentError(
          'invalid_bundle',
          'the development content bundle is not valid',
          formatZodIssues(parsed.error),
        );
      }
      const exams = Object.entries(parsed.data).filter(
        ([examId]) => deps.getExamConfig(examId) !== undefined,
      );
      if (exams.length === 0) {
        throw new DevContentError(
          'invalid_bundle',
          'the bundle has no development content for this app’s exams',
        );
      }
      return inTransaction(deps.db, (tx) => {
        const content = createContentRepository({
          db: tx,
          clock: deps.clock,
          getExamConfig: deps.getExamConfig,
        });
        let questionCount = 0;
        let formCount = 0;
        let flashcardCount = 0;
        for (const [examId, bank] of exams) {
          refuseIfActiveFormChanges(tx, examId, bank.forms);
          const written = content.upsertDraftContent(examId, {
            questions: bank.questions,
            forms: bank.forms,
          });
          if (!written.ok) {
            throw new RollBack(
              new DevContentError(
                written.error.code === 'database_error' ? 'storage_error' : 'invalid_content',
                `${examId}: ${written.error.message}`,
                written.error.problems ?? [],
              ),
            );
          }
          questionCount += written.questionCount;
          formCount += written.formCount;
          const exam = examConfigSchema.safeParse(deps.getExamConfig(examId));
          if (!exam.success) {
            throw new RollBack(
              new DevContentError('invalid_content', `${examId}: the exam config is not valid`),
            );
          }
          const cards = createFlashcardRepository({ db: tx }).upsertDraftCards(
            exam.data,
            bank.flashcards ?? [],
          );
          if (!cards.ok) {
            throw new RollBack(
              new DevContentError(
                cards.error.code === 'database_error' ? 'storage_error' : 'invalid_content',
                `${examId}: ${cards.error.message}`,
                cards.error.problems ?? [],
              ),
            );
          }
          flashcardCount += cards.cardCount;
        }
        return { questionCount, formCount, flashcardCount };
      });
    },

    remove() {
      requireDevBuild();
      return inTransaction(deps.db, (tx) => {
        const content = createContentRepository({
          db: tx,
          clock: deps.clock,
          getExamConfig: deps.getExamConfig,
        });
        const drafts = content.deleteDraftContent();
        if (!drafts.ok)
          throw new RollBack(new DevContentError('storage_error', drafts.error.message));
        const deletedAttempts = createAttemptRepository({ db: tx }).deleteAttemptsOfForms(
          drafts.formIds,
        );
        if (!deletedAttempts.ok) {
          throw new RollBack(new DevContentError('storage_error', deletedAttempts.error.message));
        }
        const events = createOutboxRepository({ db: tx }).deleteForAttempts(
          deletedAttempts.attemptIds,
        );
        if (!events.ok)
          throw new RollBack(new DevContentError('storage_error', events.error.message));
        const cards = createFlashcardRepository({ db: tx }).deleteDraftCards();
        if (!cards.ok)
          throw new RollBack(new DevContentError('storage_error', cards.error.message));
        return {
          questionCount: drafts.questionCount,
          formCount: drafts.formIds.length,
          attemptCount: deletedAttempts.attemptIds.length,
          flashcardCount: cards.cardCount,
        };
      });
    },
  };
}
