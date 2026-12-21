import { and, eq, ne } from 'drizzle-orm';

import type { AppDatabase } from '../db/database';
import { outbox, syncProfile, userExams } from '../db/schema';
import { createOutboxRepository, OUTBOX_EVENT_VERSION } from './outboxRepository';

/*
 * The profile on its way to the server (PROMPT 021): the current exam and its date, with a revision
 * that goes up by one on every change (D61). The server's first row has revision 1 (PROMPT 020), so
 * the first change made on a phone is revision 2.
 */

export const FIRST_PROFILE_REVISION = 1;

/** Every pending profile change becomes one: only the newest matters. */
export const PROFILE_DEDUPE_KEY = 'profile:current';

export interface LocalProfile {
  readonly examId: string;
  readonly examDate: string | null;
}

/** The current exam and its date as stored, or null when no exam is chosen. */
export function currentProfile(db: AppDatabase): LocalProfile | null {
  return (
    db
      .select({ examId: userExams.examId, examDate: userExams.examDate })
      .from(userExams)
      .where(eq(userExams.isCurrent, true))
      .get() ?? null
  );
}

/** The revision of the last local profile change, or null when none was ever recorded. */
export function profileRevision(db: AppDatabase): number | null {
  const row = db.select({ revision: syncProfile.revision }).from(syncProfile).get();
  return row?.revision ?? null;
}

/** True while a choice made on this phone has not reached the server. */
export function isProfileWaiting(db: AppDatabase): boolean {
  const waiting = db
    .select({ id: outbox.id })
    .from(outbox)
    .where(and(eq(outbox.dedupeKey, PROFILE_DEDUPE_KEY), ne(outbox.status, 'sent')))
    .get();
  return waiting !== undefined;
}

export function setProfileRevision(db: AppDatabase, revision: number): void {
  db.insert(syncProfile)
    .values({ id: 1, revision })
    .onConflictDoUpdate({ target: syncProfile.id, set: { revision } })
    .run();
}

/**
 * Inside a transaction: records the profile as changed and queues it for the server. Throws when it
 * cannot be queued, which rolls the whole change back (D23).
 */
export function queueProfile(
  tx: AppDatabase,
  profile: LocalProfile,
  now: number,
  id: string,
): void {
  const revision = (profileRevision(tx) ?? FIRST_PROFILE_REVISION) + 1;
  setProfileRevision(tx, revision);
  const queued = createOutboxRepository({ db: tx }).enqueue(
    {
      eventType: 'profile.update',
      eventVersion: OUTBOX_EVENT_VERSION,
      currentExamId: profile.examId,
      examDate: profile.examDate,
      revision,
      changedAt: now,
    },
    { dedupeKey: PROFILE_DEDUPE_KEY, now, id },
  );
  if (!queued.ok) throw new Error('the profile change could not be queued');
}
