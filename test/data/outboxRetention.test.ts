import { afterEach, describe, expect, it } from '@jest/globals';

import { databaseError } from '../backend/fakeServer';
import { NOW } from './fixtures';
import { EXAM, MINUTE, SECOND, syncSetup, type SyncPhone } from './syncSetup';
import { rows } from './testDb';

/* PROMPT 023: events sent more than 30 days ago are removed on app start, at most once a day. */

const DAY = 24 * 60 * MINUTE;
const STUDY_TABLES = [
  'attempts',
  'practice_answers',
  'flashcard_reviews',
  'personal_cards',
  'user_exams',
];

let phone: SyncPhone | null = null;
afterEach(() => phone?.stop());

const studyData = (p: SyncPhone) =>
  STUDY_TABLES.map((table) => rows(p.raw, `SELECT * FROM ${table} ORDER BY rowid`));
const byStatus = (p: SyncPhone) =>
  Object.fromEntries(
    rows(p.raw, 'SELECT status, COUNT(*) AS n FROM outbox GROUP BY status').map((r) => [
      r.status,
      r.n,
    ]),
  );

function answer(p: SyncPhone, seed: number) {
  const set = p.data.practice.buildSet(EXAM, { kind: 'mixed' }, { size: 1, seed });
  if (!set.ok) throw new Error(set.error.code);
  expect(p.data.practice.checkAnswer(EXAM, set.questions[0]!.id, 1, 'practice').ok).toBe(true);
}

/** Closes the app, moves the clock and opens it again. */
async function openLater(p: SyncPhone, ms: number) {
  p.stop();
  p.setNow(p.clock() + ms);
  await p.start();
}

/** A phone with everything sent on the first day: a simulation, two answers and the exam choice. */
async function sentPhone() {
  const p = await syncSetup({ now: NOW });
  phone = p;
  p.data.userExams.saveExamSelection(EXAM, '2027-03-01', NOW);
  answer(p, 1);
  answer(p, 2);
  const sim = p.data.sessions.startSimulation(EXAM, 1);
  if (!sim.ok) throw new Error(sim.error.code);
  expect(p.data.sessions.submit(sim.attemptId).ok).toBe(true);
  await p.start();
  expect(byStatus(p)).toEqual({ sent: 4 });
  return p;
}

describe('old sent events', () => {
  it('stay for 30 days and then go; the study data stays', async () => {
    const p = await sentPhone();
    const before = studyData(p);
    await openLater(p, 30 * DAY);
    expect(byStatus(p)).toEqual({ sent: 4 });
    // Sent on the 30th day, so it is new.
    answer(p, 3);
    await p.advance(5 * SECOND);
    expect(byStatus(p)).toEqual({ sent: 5 });
    const with3 = studyData(p);
    expect(with3[1]).toHaveLength(before[1]!.length + 1);
    await openLater(p, DAY);
    expect(byStatus(p)).toEqual({ sent: 1 });
    expect(studyData(p)).toEqual(with3);
    // Nothing is sent a second time because of it.
    expect(p.server.tables.practice_answers.size).toBe(3);
    expect(p.sync.diagnostics()).toMatchObject({ pending: 0, failed: 0 });
  });

  it('that wait or failed are never removed, however old', async () => {
    const p = await sentPhone();
    p.server.refuse((table) => (table === 'practice_answers' ? databaseError(400, '23514') : null));
    answer(p, 4);
    await p.advance(60 * MINUTE);
    expect(byStatus(p)).toEqual({ sent: 4, failed: 1 });
    p.server.setOffline(true);
    answer(p, 5);
    p.raw.run(
      "UPDATE outbox SET failed_rounds = 7, next_attempt_at = NULL WHERE status = 'failed'",
    );
    await openLater(p, 400 * DAY);
    const left = byStatus(p);
    expect(left).toMatchObject({ pending: 1, failed: 1 });
    expect(studyData(p)[1]).toHaveLength(4);
  });

  it('are looked for once a day at most, also after the clock was set back', async () => {
    const p = await sentPhone();
    const old = () =>
      p.raw.run(
        `INSERT INTO outbox (id, entity, operation, payload_json, status, created_at, sent_at)
         VALUES ('eeeeeeee-0000-4000-8000-000000000001', 'practice_answer', 'insert', '{}', 'sent', 1, 1)`,
      );
    const isThere = () =>
      rows(p.raw, "SELECT 1 FROM outbox WHERE id LIKE 'eeeeeeee%'").length === 1;
    await openLater(p, DAY);
    old();
    await openLater(p, DAY - 1);
    expect(isThere()).toBe(true);
    await openLater(p, 1);
    expect(isThere()).toBe(false);
    old();
    await openLater(p, -10 * DAY);
    expect(isThere()).toBe(false);
  });

  it('the newest one stays, so the backup line still has its time', async () => {
    const p = await sentPhone();
    const { lastSentAt } = p.sync.diagnostics();
    await openLater(p, 100 * DAY);
    expect(p.sync.diagnostics().lastSentAt).toBe(lastSentAt);
    expect(p.sync.getStatus()).toEqual({ kind: 'backed_up', at: lastSentAt });
  });

  it('a database error while removing them does not stop the sync', async () => {
    const p = await sentPhone();
    p.raw.run(
      "CREATE TRIGGER no_delete BEFORE DELETE ON outbox BEGIN SELECT RAISE(ABORT, 'no'); END",
    );
    answer(p, 6);
    await openLater(p, 31 * DAY);
    expect(byStatus(p)).toEqual({ sent: 5 });
  });
});
