import type { AppDatabase } from '../db/database';
import { syncAccount } from '../db/schema';
import type { IdGenerator } from '../ids';
import {
  createAttemptSyncRepository,
  type AttemptForSync,
} from '../repositories/attemptSyncRepository';
import {
  createOutboxRepository,
  OUTBOX_MAX_BACKOFF_MS,
  type OutboxCounts,
  type OutboxEvent,
  type FailedChange,
  type OutboxFailureGroup,
  type SendableEvent,
  type SentRef,
} from '../repositories/outboxRepository';
import {
  currentProfile,
  profileRevision,
  queueProfile,
  setProfileRevision,
} from '../repositories/profileQueue';
import { createUserExamRepository } from '../repositories/userExamRepository';
import type { ExamSessionService } from '../services/examSessionService';
import type { SaveListeners } from './saveListeners';
import type { ServerAttempt, ServerProfile } from './serverRows';

/** Tries in one round before an event the server refuses is marked failed (PROMPT 021, D69). */
export const MAX_REFUSALS = 3;
/** Failed changes listed one by one in Diagnostics. */
const MAX_LISTED_FAILURES = 50;
/** Events per batch, oldest first. */
export const BATCH_SIZE = 50;

/** Sent events are kept this long (PROMPT 023). The study data itself is never removed. */
export const SENT_KEPT_MS = 30 * 24 * 60 * 60_000;
/** Old events are looked for at most this often. */
export const CLEAN_UP_EVERY_MS = 24 * 60 * 60_000;

/**
 * D82: a report over the server's daily limit is tried again this long after, and not counted as a
 * failure, until the server takes it. The longest wait the outbox trusts after a clock change.
 */
export const REPORT_LIMIT_WAIT_MS = OUTBOX_MAX_BACKOFF_MS;

/** The database refused a read or a write: the sender stops and tries again later. */
export class SyncStorageError extends Error {}

/** What became of a server copy: used, too late (the event changed meanwhile), or not usable. */
export type ApplyOutcome = 'applied' | 'changed' | 'unusable';

export interface SyncStore {
  /** Calls back after every local save; returns the function that stops it. */
  onSaved(listener: () => void): () => void;
  counts(): OutboxCounts;
  failures(): readonly OutboxFailureGroup[];
  failedChanges(): readonly FailedChange[];
  /** Gives failed events a new round of tries (D69). Returns how many. */
  reviveFailed(which: 'due' | 'all', now: number): number;
  /** The next batch that is due, oldest first. Simulations in progress are never in it (D62). */
  next(now: number): {
    readonly events: readonly SendableEvent[];
    readonly invalid: readonly SentRef[];
  };
  /**
   * Queues the current exam once if no change of it was ever queued: choices made before PROMPT 021
   * were saved without an event.
   */
  queueFirstProfile(now: number): void;
  /** The attempt as it is now, with its result worked out if it is an old one. */
  readAttempt(id: string): AttemptForSync | null;
  /** When the phone removed this personal card, or null if it did not. */
  cardRemovedAt(cardId: string): number | null;
  markSent(refs: readonly SentRef[], now: number): void;
  /**
   * Deletes events sent more than 30 days ago, at most once a day (PROMPT 023). What waits or failed
   * stays, and so does the newest sent event: the backup line in Settings reads its time.
   */
  removeOldSent(now: number): void;
  /** D82: the server will take this report later. It waits, and its tries are not counted. */
  markLimited(ref: SentRef, now: number): void;
  /** Counts a refusal. After MAX_REFUSALS the event is failed and stays on the phone. */
  markRefused(ref: SentRef, code: string, now: number): void;
  applyAttempt(ref: SentRef, copy: ServerAttempt, now: number): ApplyOutcome;
  applyProfile(ref: SentRef, copy: ServerProfile, fieldId: string, now: number): ApplyOutcome;
}

export interface SyncStoreDeps {
  readonly db: AppDatabase;
  readonly newId: IdGenerator;
  readonly getExamConfig: (examId: string) => unknown;
  readonly sessions: Pick<ExamSessionService, 'getAttemptResult'>;
  readonly saves: SaveListeners;
  readonly appVersion: string;
}

/** Thrown inside a transaction to roll it back with an outcome. */
class Stop extends Error {
  constructor(readonly outcome: ApplyOutcome) {
    super(outcome);
  }
}

/** Takes the value out of a repository's answer, or stops the sender. */
function must<T extends { readonly ok: boolean }>(result: T): Extract<T, { readonly ok: true }> {
  if (!result.ok) throw new SyncStorageError('the database refused the sync');
  return result as Extract<T, { readonly ok: true }>;
}

/** The sender's side of the database. It uses `db` directly, so its own writes are no "local save". */
export function createSyncStore(deps: SyncStoreDeps): SyncStore {
  const { db, newId } = deps;
  const outbox = createOutboxRepository({ db });
  const attempts = createAttemptSyncRepository({ db });

  /**
   * D61, in one transaction: writes the server's copy and marks the event as sent, unless the event
   * changed while it was being sent. No new event is queued.
   */
  function apply(ref: SentRef, now: number, write: (tx: AppDatabase) => boolean): ApplyOutcome {
    try {
      db.transaction((tx) => {
        const queue = createOutboxRepository({ db: tx });
        if (!queue.isUnchanged(ref)) throw new Stop('changed');
        if (!write(tx)) throw new Stop('unusable');
        must(queue.markSent([ref], now));
      });
      return 'applied';
    } catch (error) {
      if (error instanceof Stop) return error.outcome;
      throw new SyncStorageError('the server copy could not be saved');
    }
  }

  return {
    onSaved: deps.saves.subscribe,

    counts: () => outbox.counts(),
    failures: () => outbox.failures(),
    failedChanges: () => outbox.failedChanges(MAX_LISTED_FAILURES),

    reviveFailed: (which, now) => must(outbox.reviveFailed(which, now, deps.appVersion)).revived,

    next(now) {
      const { events, invalid } = must(outbox.listSendable(now, BATCH_SIZE));
      return { events, invalid };
    },

    queueFirstProfile(now) {
      if (profileRevision(db) !== null) return;
      // D81: the guest's choice waits for the first look at the account's profile (meetProfile).
      if (db.select().from(syncAccount).get()?.profileFromAccount === true) return;
      const profile = currentProfile(db);
      if (profile === null) return;
      try {
        db.transaction((tx) => queueProfile(tx, profile, now, newId()));
      } catch {
        throw new SyncStorageError('the profile could not be queued');
      }
    },

    readAttempt(id) {
      const attempt = attempts.read(id);
      if (attempt === null || attempt.result !== null) return attempt;
      if (attempt.session.submittedAt === null) return attempt;
      // Submitted before results were stored (PROMPT 013). Without its questions there is none.
      const computed = deps.sessions.getAttemptResult(id);
      return computed.ok ? { ...attempt, result: computed.result } : attempt;
    },

    cardRemovedAt: (cardId) => outbox.cardRemovedAt(cardId),

    markSent(refs, now) {
      if (refs.length > 0) must(outbox.markSent(refs, now));
    },

    removeOldSent(now) {
      const [owner] = db.select({ at: syncAccount.outboxCleanedAt }).from(syncAccount).all();
      // No account was ever met, so nothing was ever sent.
      if (owner === undefined) return;
      // A time in the future means that the phone's clock was set back since.
      const { at } = owner;
      if (at !== null && at <= now && now - at < CLEAN_UP_EVERY_MS) return;
      db.transaction((tx) => {
        const queue = createOutboxRepository({ db: tx });
        const newest = queue.counts().lastSentAt ?? 0;
        must(queue.purgeSent(Math.max(0, Math.min(now - SENT_KEPT_MS, newest))));
        tx.update(syncAccount).set({ outboxCleanedAt: now }).run();
      });
    },

    markLimited(ref, now) {
      must(outbox.postpone(ref, 'report_limit', now + REPORT_LIMIT_WAIT_MS));
    },

    markRefused(ref, code, now) {
      const marked = outbox.markFailed(ref.id, code, now, {
        maxAttempts: MAX_REFUSALS,
        revision: ref.revision,
        appVersion: deps.appVersion,
      });
      // not_found: the event changed while it was being sent, so this refusal is not about it.
      if (!marked.ok && marked.error.code !== 'not_found') must(marked);
    },

    applyAttempt: (ref, copy, now) =>
      apply(ref, now, (tx) =>
        createAttemptSyncRepository({ db: tx }).applyServerCopy(copy.id, copy, now),
      ),

    applyProfile: (ref, copy, fieldId, now) =>
      apply(ref, now, (tx) => {
        const { current_exam_id: examId, exam_date: examDate } = copy;
        const known = examId !== null && deps.getExamConfig(examId) !== undefined;
        if (copy.field_id !== fieldId || !known) return false;
        // Without newId this repository queues nothing.
        must(createUserExamRepository({ db: tx }).saveExamSelection(examId, examDate, now));
        setProfileRevision(tx, copy.revision);
        return true;
      }),
  };
}

export type { OutboxEvent, SendableEvent, SentRef };
