import { eq, ne, sql } from 'drizzle-orm';

import type { AppDatabase } from '../db/database';
import {
  attempts,
  examForms,
  flashcardReviews,
  outbox,
  personalCards,
  practiceAnswers,
  syncAccount,
  syncDownloads,
  syncProfile,
  userExams,
} from '../db/schema';
import type { IdGenerator } from '../ids';
import {
  attemptDedupeKey,
  attemptSnapshotEvent,
  createOutboxRepository,
  OUTBOX_EVENT_VERSION,
  type OutboxEvent,
} from './outboxRepository';
import { readStoredSession } from './storedSession';

/*
 * The user's own data as a whole (PROMPT 022): counting it, clearing it when the account on this phone
 * changes, and moving it to a new guest account. Content and app settings are never touched here.
 */

/** Every table that holds the user's own data. Content (questions, forms, flashcards) is not here. */
export const USER_DATA_TABLES = [
  attempts,
  practiceAnswers,
  flashcardReviews,
  personalCards,
  userExams,
  outbox,
  syncProfile,
  syncAccount,
  syncDownloads,
] as const;

export interface LocalProgress {
  /** Simulations of any status, also one still in progress. */
  readonly simulations: number;
  /** Practice and Question of the Day answers. */
  readonly answers: number;
  readonly reviews: number;
  /** Cards in My cards. */
  readonly cards: number;
}

export function localProgress(db: AppDatabase): LocalProgress {
  const count = (
    table:
      typeof attempts | typeof practiceAnswers | typeof flashcardReviews | typeof personalCards,
  ) =>
    Number(
      db
        .select({ n: sql<number>`count(*)` })
        .from(table)
        .get()?.n ?? 0,
    );
  return {
    simulations: count(attempts),
    answers: count(practiceAnswers),
    reviews: count(flashcardReviews),
    cards: count(personalCards),
  };
}

/** True while a simulation is running: it is only on this phone (D62). */
export function hasSimulationInProgress(db: AppDatabase): boolean {
  const running = db
    .select({ id: attempts.id })
    .from(attempts)
    .where(eq(attempts.status, 'in_progress'))
    .get();
  return running !== undefined;
}

/** Inside a transaction: deletes the user's own data. Content stays. */
export function clearUserData(tx: AppDatabase): void {
  for (const table of USER_DATA_TABLES) tx.delete(table).run();
}

/**
 * Inside a transaction: queues everything again for a new guest account, after the old one was lost.
 *
 * The server still holds the old rows under the old account, where nobody can reach them, and it
 * silently ignores a row whose id it already has. So every row gets a new id first. A simulation in
 * progress was never sent, so it keeps its id and its waiting event. The exam choice is queued by the
 * sync itself, because its revision is forgotten here.
 */
export function moveToNewAccount(tx: AppDatabase, newId: IdGenerator, now: number): void {
  const queue = createOutboxRepository({ db: tx });
  const send = (event: OutboxEvent, dedupeKey: string | null = null) => {
    if (!queue.enqueue(event, { now, id: newId(), dedupeKey }).ok) {
      throw new Error('a change could not be queued again');
    }
  };
  const eventVersion = OUTBOX_EVENT_VERSION;

  const running = tx
    .select({ id: attempts.id })
    .from(attempts)
    .where(eq(attempts.status, 'in_progress'))
    .all();
  const kept = new Set(running.map(({ id }) => attemptDedupeKey(id)));
  for (const { id, dedupeKey, status } of tx
    .select({ id: outbox.id, dedupeKey: outbox.dedupeKey, status: outbox.status })
    .from(outbox)
    .all()) {
    const waiting = status === 'pending' && dedupeKey !== null && kept.has(dedupeKey);
    if (!waiting) tx.delete(outbox).where(eq(outbox.id, id)).run();
  }
  tx.delete(syncProfile).run();
  tx.delete(syncDownloads).run();

  for (const { id, ...answer } of tx.select().from(practiceAnswers).all()) {
    const answerId = newId();
    tx.update(practiceAnswers).set({ id: answerId }).where(eq(practiceAnswers.id, id)).run();
    send({ eventType: 'practice.answer', eventVersion, answerId, ...answer });
  }
  for (const { id, ...card } of tx.select().from(personalCards).all()) {
    const cardId = newId();
    tx.update(personalCards).set({ id: cardId }).where(eq(personalCards.id, id)).run();
    tx.update(flashcardReviews).set({ cardId }).where(eq(flashcardReviews.cardId, id)).run();
    send({ eventType: 'personal_card.add', eventVersion, cardId, ...card });
  }
  for (const { id, ...review } of tx.select().from(flashcardReviews).all()) {
    const reviewId = newId();
    tx.update(flashcardReviews).set({ id: reviewId }).where(eq(flashcardReviews.id, id)).run();
    send({ eventType: 'flashcard.review', eventVersion, reviewId, ...review });
  }
  // A simulation whose form is not on this phone has no number to send, so it only stays here.
  const finished = tx
    .select({ id: attempts.id, sessionJson: attempts.sessionJson, scorePct: attempts.scorePct })
    .from(attempts)
    .innerJoin(examForms, eq(examForms.id, attempts.formId))
    .where(ne(attempts.status, 'in_progress'))
    .all();
  for (const { id, sessionJson, scorePct } of finished) {
    const session = readStoredSession(sessionJson);
    if (session === null) continue;
    const attemptId = newId();
    tx.update(attempts).set({ id: attemptId, revision: 1 }).where(eq(attempts.id, id)).run();
    send(attemptSnapshotEvent(attemptId, session, scorePct), attemptDedupeKey(attemptId));
  }
}
