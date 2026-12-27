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
  questionReportEventSchema,
  type OutboxEvent,
  type QuestionReportEvent,
} from './outboxRepository';
import { parseJson } from './shared';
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
 * sync itself, because its revision is forgotten here. Returns the ids of the events it queued.
 *
 * D82: question reports that were not sent yet move too, each with a new id: the old one may already
 * be stored under the old account, which is then deleted. They are not among the returned ids, so a
 * report held back by the daily limit never holds up anything that waits for those. Sent ones stay
 * with the old account.
 */
export function moveToNewAccount(tx: AppDatabase, newId: IdGenerator, now: number): string[] {
  const queue = createOutboxRepository({ db: tx });
  const queued: string[] = [];
  const send = (event: OutboxEvent, dedupeKey: string | null = null) => {
    const id = newId();
    if (!queue.enqueue(event, { now, id, dedupeKey }).ok) {
      throw new Error('a change could not be queued again');
    }
    queued.push(id);
  };
  const eventVersion = OUTBOX_EVENT_VERSION;

  const running = tx
    .select({ id: attempts.id })
    .from(attempts)
    .where(eq(attempts.status, 'in_progress'))
    .all();
  const kept = new Set(running.map(({ id }) => attemptDedupeKey(id)));
  const reports: QuestionReportEvent[] = [];
  for (const { id, dedupeKey, status, payloadJson } of tx
    .select({
      id: outbox.id,
      dedupeKey: outbox.dedupeKey,
      status: outbox.status,
      payloadJson: outbox.payloadJson,
    })
    .from(outbox)
    .all()) {
    const waiting = status === 'pending' && dedupeKey !== null && kept.has(dedupeKey);
    if (waiting) continue;
    if (status !== 'sent') {
      const report = unsentReport(payloadJson);
      if (report !== null) reports.push(report);
    }
    tx.delete(outbox).where(eq(outbox.id, id)).run();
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
  for (const report of reports) {
    if (!queue.enqueue({ ...report, reportId: newId() }, { now, id: newId() }).ok) {
      throw new Error('a report could not be queued again');
    }
  }
  return queued;
}

/** The report an outbox payload holds, or null when it holds something else. */
function unsentReport(payloadJson: string): QuestionReportEvent | null {
  const json = parseJson(payloadJson);
  if (!json.ok) return null;
  const parsed = questionReportEventSchema.safeParse(json.value);
  return parsed.success ? parsed.data : null;
}

/**
 * Inside a transaction (D81): adds this phone's guest progress to an email account. Everything is
 * queued again with new ids, as for a new guest (D73). A guest card for a question the account already
 * has a card for is dropped, and its reviews move to the account's card (`accountCards`: guest card id
 * to account card id). The exam choice is not queued here: the caller notes that the account's wins
 * (sync_account.profile_from_account). Returns the ids of the events queued for the merged rows.
 */
export function mergeIntoAccount(
  tx: AppDatabase,
  newId: IdGenerator,
  now: number,
  accountCards: ReadonlyMap<string, string>,
): string[] {
  for (const [guestCard, accountCard] of accountCards) {
    const here = tx
      .select({ id: personalCards.id })
      .from(personalCards)
      .where(eq(personalCards.id, guestCard))
      .get();
    if (here === undefined) continue;
    tx.update(flashcardReviews)
      .set({ cardId: accountCard })
      .where(eq(flashcardReviews.cardId, guestCard))
      .run();
    tx.delete(personalCards).where(eq(personalCards.id, guestCard)).run();
  }
  return moveToNewAccount(tx, newId, now);
}
