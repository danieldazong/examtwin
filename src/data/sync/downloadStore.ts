import { eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { AppDatabase } from '../db/database';
import {
  flashcardReviews,
  personalCards,
  practiceAnswers,
  syncAccount,
  outbox,
  syncDownloads,
} from '../db/schema';
import type { IdGenerator } from '../ids';
import { createAttemptSyncRepository } from '../repositories/attemptSyncRepository';
import type { PersonalCard } from '../repositories/flashcardRepository';
import { createOutboxRepository, OUTBOX_EVENT_VERSION } from '../repositories/outboxRepository';
import {
  currentProfile,
  isProfileWaiting,
  profileRevision,
  queueProfile,
  setProfileRevision,
} from '../repositories/profileQueue';
import {
  clearUserData,
  hasSimulationInProgress,
  localProgress,
  mergeIntoAccount,
  moveToNewAccount,
  type LocalProgress,
} from '../repositories/userDataRepository';
import { createUserExamRepository } from '../repositories/userExamRepository';
import {
  parseServerAnswer,
  parseServerAttempt,
  parseServerCard,
  parseServerReview,
  type ServerProfile,
} from './serverRows';
import { SyncStorageError } from './syncStore';

/*
 * The database side of downloading (PROMPT 022): whose data this phone holds, how far each table was
 * downloaded, and saving what came. Downloaded rows never create an outbox event.
 */

/** The tables that hold many rows, in the order they are downloaded. The profile is one row. */
export const LOG_TABLES = [
  'attempts',
  'practice_answers',
  'flashcard_reviews',
  'personal_cards',
] as const;
export type LogTable = (typeof LOG_TABLES)[number];
export type DownloadTable = 'profiles' | LogTable;

export interface TableRun {
  readonly table: DownloadTable;
  /** Rows received in the run. */
  readonly rows: number;
  /** Rows that were not valid and were left out. */
  readonly skipped: number;
  /** The server's time of the newest row seen, or null when there was none. */
  readonly cursor: string | null;
}

export interface DownloadState {
  readonly lastFullAt: number | null;
  readonly lastIncrementalAt: number | null;
  readonly tables: readonly TableRun[];
}

export interface PageResult {
  /** Rows that were new or changed something on this phone. */
  readonly changed: number;
  readonly skipped: number;
}

/** D81: what adding guest progress to an account did, for the waiting and for the user. */
export interface MergeResult {
  /** The outbox events of the merged rows. The server has them all once every one is sent. */
  readonly events: readonly string[];
  /** The progress added to the account, as this phone counts it. */
  readonly added: LocalProgress;
}

/** sent: the server has every one. failed: one was refused or is gone. waiting: neither yet. */
export type EventsState = 'sent' | 'waiting' | 'failed';

export interface DownloadStore {
  /**
   * Makes sure that the data on this phone belongs to this account before anything is sent or saved.
   * The first account seen takes the data that is there. After that, the old data is cleared (the user
   * agreed to that when signing in), with one exception: when a guest account was lost and a new guest
   * follows, everything is queued again for the new one (D73). Never for an email account, nor for an
   * account whose deletion was asked for (D77). `isGuest` is about `userId`. True when something was done.
   */
  claim(userId: string, isGuest: boolean, now: number): boolean;
  /**
   * D81: true when this phone's data belongs to this guest, and so may be added to an email account.
   * Unknown counts as false.
   */
  holdsGuest(userId: string): boolean;
  /**
   * D81: writes down, before the account's session is adopted, that this guest's data is to be added to
   * that account. `accountCards`: every card the account has. Only for a guest's data: false otherwise.
   */
  markMerge(guestId: string, accountId: string, accountCards: readonly PersonalCard[]): boolean;
  /** D81: the user did not go on with the merge. */
  dropMerge(): void;
  /**
   * D81: once the account's session is this phone's, moves the guest's data to it, as written down by
   * markMerge. Null when nothing was written down for this account (claim may have done it already).
   */
  completeMerge(accountId: string, now: number): MergeResult | null;
  /** D81: where these outbox events stand. */
  eventsState(ids: readonly string[]): EventsState;
  /**
   * Remembers that the server has a request to delete this account (PROMPT 023, D74). If the account is
   * gone at a later start, claim then clears its data instead of sending it again as a new guest's.
   */
  markDeletionRequested(now: number): void;
  /**
   * D78: notes which Supabase project this data belongs to. Called only after that project answered as
   * this user. It fills in a project that is not known yet and never changes one that is.
   */
  confirmProject(userId: string, project: string | null): void;
  /**
   * D78: true only when this phone's data belongs to this user of this project, as far as the phone
   * knows. Unknown counts as false.
   */
  isFromProject(userId: string, project: string | null): boolean;
  deletionRequested(): boolean;
  /** Clears the user's data for this account, whatever is there. */
  startOver(userId: string): void;
  /** Clears the user's data; it belongs to nobody afterwards. */
  clear(): void;
  progress(): LocalProgress;
  hasSimulationInProgress(): boolean;
  /** True once everything was downloaded and nothing was left out that this app version might read. */
  isComplete(): boolean;
  /** True once this phone has had everything from the server at least once. */
  wasDownloaded(): boolean;
  /**
   * The first look at the server's profile, before anything is sent. A choice made on this phone after a
   * reset or as a new guest gets a revision above the server's, so an older choice never replaces it.
   */
  meetProfile(copy: ServerProfile, fieldId: string, now: number): void;
  /** Takes over the server's profile when its revision is not lower. Null when it cannot be used. */
  mergeProfile(copy: ServerProfile, fieldId: string, now: number): boolean | null;
  savePage(table: LogTable, rows: readonly unknown[], now: number): PageResult;
  state(): DownloadState;
  finish(run: readonly TableRun[], full: boolean, now: number): void;
}

export interface DownloadStoreDeps {
  readonly db: AppDatabase;
  readonly newId: IdGenerator;
  readonly getExamConfig: (examId: string) => unknown;
  readonly appVersion: string;
}

const NOTHING: PageResult = { changed: 0, skipped: 0 };

/** D81: the mark's cards, from the guest card's id to the account card's id. */
const mergeCardsSchema = z.record(z.uuid(), z.uuid());

export function createDownloadStore(deps: DownloadStoreDeps): DownloadStore {
  const { db, newId, getExamConfig, appVersion } = deps;

  /** Every write is one transaction; a failure stops the run without a half-saved page. */
  function write<T>(work: (tx: AppDatabase) => T): T {
    try {
      return db.transaction((tx) => work(tx));
    } catch {
      throw new SyncStorageError('the download could not be saved');
    }
  }

  const account = () => db.select().from(syncAccount).get();

  function dropMerge(): void {
    write((tx) => tx.update(syncAccount).set({ mergeInto: null, mergeCards: null }).run());
  }

  function setOwner(tx: AppDatabase, userId: string, isGuest: boolean | null): void {
    tx.delete(syncAccount).run();
    tx.insert(syncAccount).values({ id: 1, userId, ownerIsGuest: isGuest }).run();
  }

  /** D81: the guest's cards the account also has, from the mark. Unreadable counts as none. */
  function markedCards(text: string | null): ReadonlyMap<string, string> {
    if (text === null) return new Map();
    try {
      const parsed = mergeCardsSchema.safeParse(JSON.parse(text));
      return new Map(parsed.success ? Object.entries(parsed.data) : []);
    } catch {
      return new Map();
    }
  }

  /** D81: only a guest's data, written down for this account, and never one asked to be deleted. */
  function mergesInto(row: typeof syncAccount.$inferSelect | undefined, userId: string): boolean {
    return (
      row !== undefined &&
      row.mergeInto === userId &&
      row.ownerIsGuest === true &&
      row.deletionRequestedAt === null
    );
  }

  function merge(tx: AppDatabase, row: typeof syncAccount.$inferSelect, now: number): MergeResult {
    const events = mergeIntoAccount(tx, newId, now, markedCards(row.mergeCards));
    const added = localProgress(tx);
    // An email account: the mark goes with the old row.
    setOwner(tx, row.mergeInto ?? row.userId, false);
    tx.update(syncAccount).set({ profileFromAccount: true }).run();
    return { events, added };
  }

  // Rows --------------------------------------------------------------------------------------

  function saveAnswers(tx: AppDatabase, rows: readonly unknown[]): PageResult {
    const valid = rows.map(parseServerAnswer).filter((row) => row !== null);
    const changed = valid.filter(
      (row) =>
        tx
          .insert(practiceAnswers)
          .values(row)
          .onConflictDoNothing()
          .returning({ id: practiceAnswers.id })
          .all().length > 0,
    ).length;
    return { changed, skipped: rows.length - valid.length };
  }

  function saveReviews(tx: AppDatabase, rows: readonly unknown[]): PageResult {
    const valid = rows.map(parseServerReview).filter((row) => row !== null);
    const changed = valid.filter(
      (row) =>
        tx
          .insert(flashcardReviews)
          .values(row)
          .onConflictDoNothing()
          .returning({ id: flashcardReviews.id })
          .all().length > 0,
    ).length;
    return { changed, skipped: rows.length - valid.length };
  }

  function saveAttempts(tx: AppDatabase, rows: readonly unknown[], now: number): PageResult {
    const repository = createAttemptSyncRepository({ db: tx, getExamConfig });
    let changed = 0;
    let skipped = 0;
    for (const row of rows) {
      const copy = parseServerAttempt(row);
      const outcome = copy === null ? 'unusable' : repository.saveServerCopy(copy, now);
      if (outcome === 'saved') changed += 1;
      if (outcome === 'unusable') skipped += 1;
    }
    return { changed, skipped };
  }

  /**
   * A removal always wins, wherever it was made. Two phones may each have made a card from the same
   * question: both keep the older one, and the other is removed on the server too, so that every phone
   * ends with the same card.
   */
  function saveCards(tx: AppDatabase, rows: readonly unknown[], now: number): PageResult {
    const removedHere = createOutboxRepository({ db: tx }).removedCardIds();
    const removeOnServer = (card: PersonalCard) => {
      const queued = createOutboxRepository({ db: tx }).enqueue(
        {
          eventType: 'personal_card.remove',
          eventVersion: OUTBOX_EVENT_VERSION,
          cardId: card.id,
          examId: card.examId,
          removedAt: Math.max(now, card.createdAt),
        },
        { now, id: newId() },
      );
      if (!queued.ok) throw new Error('the duplicate card could not be queued');
      removedHere.add(card.id);
    };
    let changed = 0;
    let skipped = 0;
    for (const row of rows) {
      const copy = parseServerCard(row);
      if (copy === null) {
        skipped += 1;
        continue;
      }
      const { card, removed } = copy;
      const here = tx.select().from(personalCards).where(eq(personalCards.id, card.id)).get();
      if (removed) {
        if (here === undefined) continue;
        tx.delete(personalCards).where(eq(personalCards.id, card.id)).run();
        changed += 1;
        continue;
      }
      if (here !== undefined || removedHere.has(card.id)) continue;
      const twin = tx
        .select()
        .from(personalCards)
        .where(
          sql`${personalCards.examId} = ${card.examId} AND ${personalCards.questionId} = ${card.questionId}`,
        )
        .get();
      if (twin !== undefined) {
        const twinIsOlder =
          twin.createdAt < card.createdAt ||
          (twin.createdAt === card.createdAt && twin.id < card.id);
        removeOnServer(twinIsOlder ? card : twin);
        if (twinIsOlder) continue;
        tx.delete(personalCards).where(eq(personalCards.id, twin.id)).run();
      }
      tx.insert(personalCards).values(card).run();
      changed += 1;
    }
    return { changed, skipped };
  }

  // The profile -------------------------------------------------------------------------------

  function mergeProfile(
    tx: AppDatabase,
    copy: ServerProfile,
    fieldId: string,
    now: number,
  ): boolean | null {
    const { current_exam_id: examId, exam_date: examDate, revision } = copy;
    const known = examId === null || getExamConfig(examId) !== undefined;
    if (copy.field_id !== fieldId || !known) return null;
    // A choice still waiting here is settled when it is sent (D61).
    if (isProfileWaiting(tx) || revision < (profileRevision(tx) ?? 0)) return false;
    const local = currentProfile(tx);
    if (examId === null) {
      if (local === null) setProfileRevision(tx, revision);
      return false;
    }
    setProfileRevision(tx, revision);
    if (local?.examId === examId && local.examDate === examDate) return false;
    // Without newId this repository queues nothing.
    const saved = createUserExamRepository({ db: tx }).saveExamSelection(examId, examDate, now);
    if (!saved.ok) throw new Error('the profile could not be saved');
    return true;
  }

  return {
    claim(userId, isGuest, now) {
      const before = account();
      const owner = before?.userId ?? null;
      if (owner === userId) {
        // A guest who saved their progress with an email keeps the id and becomes an email account.
        if (before?.ownerIsGuest !== isGuest) {
          write((tx) => tx.update(syncAccount).set({ ownerIsGuest: isGuest }).run());
        }
        // D81: still this guest's session, so the other account's session was never adopted.
        if ((before?.mergeInto ?? null) !== null) dropMerge();
        return false;
      }
      // D81: the app closed after the account's session was adopted, before the data was moved.
      if (before !== undefined && !isGuest && mergesInto(before, userId)) {
        write((tx) => merge(tx, before, now));
        return true;
      }
      const deleted = (before?.deletionRequestedAt ?? null) !== null;
      const lostGuest = before?.ownerIsGuest === true && isGuest && !deleted;
      write((tx) => {
        if (owner !== null) {
          if (lostGuest) moveToNewAccount(tx, newId, now);
          else clearUserData(tx);
        }
        setOwner(tx, userId, isGuest);
      });
      return true;
    },

    holdsGuest(userId) {
      const row = account();
      return (
        row?.userId === userId && row.ownerIsGuest === true && row.deletionRequestedAt === null
      );
    },

    markMerge(guestId, accountId, accountCards) {
      const row = account();
      if (guestId === accountId || row?.userId !== guestId || row.ownerIsGuest !== true)
        return false;
      if (row.deletionRequestedAt !== null) return false;
      // Several cards of the account may have one question: the oldest stays, as when downloading.
      const oldest = new Map<string, PersonalCard>();
      for (const card of accountCards) {
        const key = `${card.examId}/${card.questionId}`;
        const kept = oldest.get(key);
        const older =
          kept === undefined ||
          card.createdAt < kept.createdAt ||
          (card.createdAt === kept.createdAt && card.id < kept.id);
        if (older) oldest.set(key, card);
      }
      const pairs: Record<string, string> = {};
      for (const card of db.select().from(personalCards).all()) {
        const twin = oldest.get(`${card.examId}/${card.questionId}`);
        if (twin !== undefined && twin.id !== card.id) pairs[card.id] = twin.id;
      }
      write((tx) =>
        tx
          .update(syncAccount)
          .set({ mergeInto: accountId, mergeCards: JSON.stringify(pairs) })
          .run(),
      );
      return true;
    },

    dropMerge,

    completeMerge(accountId, now) {
      return write((tx) => {
        const row = tx.select().from(syncAccount).get();
        return mergesInto(row, accountId) && row !== undefined ? merge(tx, row, now) : null;
      });
    },

    eventsState(ids) {
      if (ids.length === 0) return 'sent';
      const found = db
        .select({ status: outbox.status })
        .from(outbox)
        .where(inArray(outbox.id, [...ids]))
        .all();
      if (found.length < new Set(ids).size || found.some((row) => row.status === 'failed')) {
        return 'failed';
      }
      return found.every((row) => row.status === 'sent') ? 'sent' : 'waiting';
    },

    markDeletionRequested(now) {
      write((tx) => tx.update(syncAccount).set({ deletionRequestedAt: now }).run());
    },

    deletionRequested: () => (account()?.deletionRequestedAt ?? null) !== null,

    confirmProject(userId, project) {
      const row = account();
      if (project === null || row?.userId !== userId || row.project !== null) return;
      write((tx) => tx.update(syncAccount).set({ project }).run());
    },

    isFromProject(userId, project) {
      const row = account();
      return project !== null && row?.userId === userId && row.project === project;
    },

    startOver(userId) {
      write((tx) => {
        clearUserData(tx);
        // Filled in by the next claim.
        setOwner(tx, userId, null);
      });
    },

    clear: () => write(clearUserData),
    progress: () => localProgress(db),
    hasSimulationInProgress: () => hasSimulationInProgress(db),

    isComplete() {
      const row = account();
      if (row === undefined || row.lastFullAt === null) return false;
      return row.skippedVersion === null || row.skippedVersion === appVersion;
    },

    wasDownloaded: () => (account()?.lastFullAt ?? null) !== null,

    meetProfile(copy, fieldId, now) {
      write((tx) => {
        const local = currentProfile(tx);
        const revision = profileRevision(tx);
        // D81: after guest progress was added, the account's choice wins; the guest's only fills a gap.
        const fromAccount = tx.select().from(syncAccount).get()?.profileFromAccount === true;
        if (fromAccount) tx.update(syncAccount).set({ profileFromAccount: null }).run();
        if (fromAccount && !isProfileWaiting(tx)) {
          if (local !== null && copy.current_exam_id === null && copy.field_id === fieldId) {
            setProfileRevision(tx, copy.revision);
            queueProfile(tx, local, now, newId());
            return;
          }
          // One this app cannot use stays the account's: the guest's choice is then not sent either.
          if (mergeProfile(tx, copy, fieldId, now) === null) setProfileRevision(tx, copy.revision);
          return;
        }
        const ownChoice = local !== null && (revision === null || isProfileWaiting(tx));
        if (!ownChoice) {
          mergeProfile(tx, copy, fieldId, now);
          return;
        }
        const same = local.examId === copy.current_exam_id && local.examDate === copy.exam_date;
        if (same || copy.revision < (revision ?? 1)) return;
        setProfileRevision(tx, copy.revision);
        queueProfile(tx, local, now, newId());
      });
    },

    mergeProfile: (copy, fieldId, now) => write((tx) => mergeProfile(tx, copy, fieldId, now)),

    savePage(table, rows, now) {
      if (rows.length === 0) return NOTHING;
      return write((tx) => {
        switch (table) {
          case 'attempts':
            return saveAttempts(tx, rows, now);
          case 'practice_answers':
            return saveAnswers(tx, rows);
          case 'flashcard_reviews':
            return saveReviews(tx, rows);
          case 'personal_cards':
            return saveCards(tx, rows, now);
        }
      });
    },

    state() {
      const row = account();
      const tables = db
        .select()
        .from(syncDownloads)
        .where(inArray(syncDownloads.table, ['profiles', ...LOG_TABLES]))
        .all();
      return {
        lastFullAt: row?.lastFullAt ?? null,
        lastIncrementalAt: row?.lastIncrementalAt ?? null,
        tables,
      };
    },

    finish(run, full, now) {
      write((tx) => {
        for (const { table, rows, skipped, cursor } of run) {
          tx.insert(syncDownloads)
            .values({ table, rows, skipped, cursor })
            .onConflictDoUpdate({ target: syncDownloads.table, set: { rows, skipped, cursor } })
            .run();
        }
        const skipped = run.some((table) => table.skipped > 0);
        tx.update(syncAccount)
          .set({
            ...(full ? { lastFullAt: now } : { lastIncrementalAt: now }),
            // A newer app version may be able to read them: it downloads everything once more.
            ...(skipped ? { skippedVersion: appVersion } : full ? { skippedVersion: null } : {}),
          })
          .run();
      });
    },
  };
}
