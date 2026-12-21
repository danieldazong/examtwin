import { describe, expect, it } from '@jest/globals';

import type { ExamConfig } from '@/config/schemas/examConfig';
import { createAttemptRepository } from '@/data/repositories/attemptRepository';
import { createOutboxRepository } from '@/data/repositories/outboxRepository';
import type { AccessPolicy } from '@/data/services/accessPolicy';
import {
  createExamSessionService,
  effectiveNow,
  latestRecordedTime,
  storedScorePct,
  type ExamSessionServiceDeps,
} from '@/data/services/examSessionService';
import { scoreSession, type ExamSession } from '@/engine';

import { STEM_MARKER } from '../helpers/examBuilders';
import {
  contentRepo,
  EXAM_CONFIGS,
  fakeBank,
  getExamConfig,
  NOW,
  ptceDevBank,
  sequentialUuids,
  type Bank,
} from './fixtures';
import { createTestDatabase, rows } from './testDb';

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;
const FIRST_ID = '00000000-0000-4000-8000-000000000001';

type Raw = Parameters<typeof rows>[0];

function count(raw: Raw, table: string): number {
  return Number(rows(raw, `SELECT COUNT(*) AS n FROM ${table}`)[0]!.n);
}

function outboxRows(raw: Raw): (Record<string, unknown> & { payload: Record<string, unknown> })[] {
  return rows(raw, 'SELECT * FROM outbox ORDER BY created_at, id').map((row) => ({
    ...row,
    payload: JSON.parse(String(row.payload_json)) as Record<string, unknown>,
  }));
}

function attemptRow(raw: Raw, id: string) {
  return rows(raw, 'SELECT * FROM attempts WHERE id = ?', [id])[0];
}

/** Makes every write to the outbox fail, as a full disk or a driver error would. */
function breakOutbox(raw: Raw): void {
  raw.run(
    `CREATE TRIGGER outbox_no_insert BEFORE INSERT ON outbox BEGIN SELECT RAISE(ABORT, 'x'); END;`,
  );
  raw.run(
    `CREATE TRIGGER outbox_no_update BEFORE UPDATE ON outbox BEGIN SELECT RAISE(ABORT, 'x'); END;`,
  );
}

function expectNoQuestionText(value: unknown, bank: Bank): void {
  const text = JSON.stringify(value);
  expect(text).not.toContain(STEM_MARKER);
  for (const question of bank.questions.slice(0, 5)) expect(text).not.toContain(question.stem);
}

async function setup(
  examId: string,
  makeBank: () => Bank,
  extra: Partial<ExamSessionServiceDeps> = {},
) {
  const test = await createTestDatabase();
  const bank = makeBank();
  expect(contentRepo(test.db).replaceExamContent(examId, bank, 1, 'free').ok).toBe(true);
  const clock = { now: NOW };
  const service = createExamSessionService({
    db: test.db,
    clock: () => clock.now,
    newId: sequentialUuids(),
    getExamConfig,
    ...extra,
  });
  const examConfig = EXAM_CONFIGS[examId] as ExamConfig;
  const questionsById = new Map(bank.questions.map((q) => [q.id, q] as const));
  /** A fresh repository read, to prove each change was written through. */
  function reread(attemptId: string, now = clock.now) {
    const read = createAttemptRepository({ db: test.db }).getAttempt(attemptId, {
      examConfig,
      now,
    });
    if (!read.ok) throw new Error(`read failed: ${read.error.code}`);
    return read;
  }
  function start(): { attemptId: string; session: ExamSession } {
    const started = service.startSimulation(examId, 1);
    if (!started.ok) throw new Error(`start failed: ${started.error.code}`);
    return started;
  }
  return { ...test, bank, clock, service, examConfig, questionsById, reread, start };
}

describe('clock policy helpers (D24)', () => {
  const base = {
    startedAt: NOW,
    submittedAt: null,
    abandonedAt: null,
    answers: [
      { selectedIndex: 1, flagged: false, answeredAt: NOW + 7 * SECOND },
      { selectedIndex: null, flagged: true, answeredAt: null },
    ],
  } as unknown as ExamSession;

  it('takes the latest recorded time of the session', () => {
    expect(latestRecordedTime(base)).toBe(NOW + 7 * SECOND);
    expect(latestRecordedTime(base, NOW + 9 * SECOND)).toBe(NOW + 9 * SECOND);
    expect(latestRecordedTime({ ...base, submittedAt: NOW + 20 * SECOND })).toBe(NOW + 20 * SECOND);
  });

  it('never goes back from the recorded times, but follows the clock forwards', () => {
    expect(effectiveNow(NOW, base)).toBe(NOW + 7 * SECOND);
    expect(effectiveNow(NOW + DAY, base)).toBe(NOW + DAY);
  });
});

describe.each([
  ['fake', fakeBank],
  ['ptce', ptceDevBank],
] as const)('exam session service (%s)', (examId, makeBank) => {
  const durationMs = (EXAM_CONFIGS[examId] as ExamConfig).minutes * MINUTE;

  describe('startSimulation', () => {
    it('starts a free form, saving the attempt and its first snapshot', async () => {
      const { service, raw, reread } = await setup(examId, makeBank);
      const started = service.startSimulation(examId, 1);
      expect(started.ok).toBe(true);
      if (!started.ok) return;
      expect(started.attemptId).toBe(FIRST_ID);
      expect(started.session).toMatchObject({ status: 'in_progress', startedAt: NOW });
      expect(started.session.endsAt).toBe(NOW + durationMs);
      expect(reread(started.attemptId).session).toEqual(started.session);
      const queued = outboxRows(raw);
      expect(queued).toHaveLength(1);
      expect(queued[0]).toMatchObject({ status: 'pending', dedupe_key: `attempt:${FIRST_ID}` });
      expect(queued[0]!.payload).toMatchObject({
        eventType: 'attempt.snapshot',
        attemptId: FIRST_ID,
        status: 'in_progress',
        scorePct: null,
      });
    });

    it('returns the simulation in progress instead of starting a second one (PROMPT 011)', async () => {
      const { service, raw, clock, start } = await setup(examId, makeBank);
      const first = start();
      clock.now = NOW + MINUTE;
      const answered = service.answer(first.attemptId, 2, 1);
      clock.now = NOW + 2 * MINUTE;
      const second = service.startSimulation(examId, 1);
      expect(second).toEqual({
        ok: true,
        attemptId: first.attemptId,
        session: answered.ok ? answered.session : null,
        resumed: true,
      });
      // Nothing new was written: no second attempt and no new outbox event.
      expect(count(raw, 'attempts')).toBe(1);
      expect(count(raw, 'outbox')).toBe(1);
      expect(attemptRow(raw, first.attemptId)!.updated_at).toBe(NOW + MINUTE);
    });

    it('marks a new start as not resumed', async () => {
      const { service } = await setup(examId, makeBank);
      const started = service.startSimulation(examId, 1);
      expect(started.ok && started.resumed).toBe(false);
    });

    it('auto-submits an expired simulation as expired_submitted, then starts a new one (PROMPT 011)', async () => {
      const { service, raw, clock, start, reread, examConfig, questionsById } = await setup(
        examId,
        makeBank,
      );
      const first = start();
      clock.now = first.session.endsAt + 3 * MINUTE;
      const second = service.startSimulation(examId, 1);
      expect(second.ok && second.resumed).toBe(false);
      if (!second.ok) return;
      expect(second.attemptId).not.toBe(first.attemptId);
      expect(second.session).toMatchObject({ status: 'in_progress', startedAt: clock.now });

      // The expired attempt was submitted at its end time and scored.
      const old = reread(first.attemptId).session;
      expect(old).toMatchObject({ status: 'expired_submitted', submittedAt: first.session.endsAt });
      const scored = scoreSession(old, examConfig, questionsById);
      const expectedPct = scored.ok ? storedScorePct(scored.report) : -1;
      expect(attemptRow(raw, first.attemptId)).toMatchObject({
        status: 'expired_submitted',
        score_pct: expectedPct,
      });
      // Its final snapshot (coalesced with the pending one) and the new attempt's first snapshot.
      const queued = outboxRows(raw);
      expect(queued.map((row) => [row.dedupe_key, row.payload.status])).toEqual([
        [`attempt:${first.attemptId}`, 'expired_submitted'],
        [`attempt:${second.attemptId}`, 'in_progress'],
      ]);
      expect(count(raw, 'attempts')).toBe(2);
    });

    it('changes nothing when the expired attempt cannot be submitted (attempt and outbox are atomic)', async () => {
      const { service, raw, clock, start } = await setup(examId, makeBank);
      const first = start();
      const before = attemptRow(raw, first.attemptId);
      const queuedBefore = outboxRows(raw);
      breakOutbox(raw);
      clock.now = first.session.endsAt + MINUTE;
      const second = service.startSimulation(examId, 1);
      expect(second.ok ? 'ok' : second.error.code).toBe('storage_error');
      expect(attemptRow(raw, first.attemptId)).toEqual(before);
      expect(outboxRows(raw)).toEqual(queuedBefore);
      expect(count(raw, 'attempts')).toBe(1);
    });

    it('allows a new start once the previous attempt is finished', async () => {
      const { service, start } = await setup(examId, makeBank);
      const first = start();
      expect(service.submit(first.attemptId).ok).toBe(true);
      expect(service.startSimulation(examId, 1).ok).toBe(true);
    });

    it('saves nothing when the snapshot cannot be enqueued (one transaction)', async () => {
      const { service, raw } = await setup(examId, makeBank);
      breakOutbox(raw);
      const started = service.startSimulation(examId, 1);
      expect(started.ok ? 'ok' : started.error).toEqual({
        code: 'storage_error',
        message: 'the database rejected the change; nothing was written',
      });
      expect(count(raw, 'attempts')).toBe(0);
      expect(count(raw, 'outbox')).toBe(0);
    });

    it.each([
      ['an unknown exam', 'nope', 1, 'unknown_exam'],
      ['an invalid exam id', 'Not A Slug', 1, 'invalid_input'],
      ['form number 0', examId, 0, 'invalid_input'],
      ['a fractional form number', examId, 1.5, 'invalid_input'],
      ['a form that is not installed', examId, 3, 'form_not_found'],
    ] as const)('refuses %s', async (_label, exam, number, code) => {
      const { service, raw } = await setup(examId, makeBank);
      const started = service.startSimulation(exam, number);
      expect(started.ok ? 'ok' : started.error.code).toBe(code);
      expect(count(raw, 'attempts')).toBe(0);
    });

    it('refuses to start when the clock returns an invalid time', async () => {
      const { service, clock, raw } = await setup(examId, makeBank);
      clock.now = Number.NaN;
      const started = service.startSimulation(examId, 1);
      expect(started.ok ? 'ok' : started.error.code).toBe('invalid_clock');
      expect(count(raw, 'attempts')).toBe(0);
    });
  });

  describe('write-through', () => {
    it('saves every change at once, coalescing the pending snapshot', async () => {
      const { service, clock, raw, reread, start } = await setup(examId, makeBank);
      const { attemptId } = start();

      clock.now = NOW + 10 * SECOND;
      expect(service.answer(attemptId, 1, 2).ok).toBe(true);
      expect(reread(attemptId).session.answers[0]).toEqual({
        selectedIndex: 2,
        flagged: false,
        answeredAt: NOW + 10 * SECOND,
      });

      clock.now = NOW + 20 * SECOND;
      expect(service.toggleFlag(attemptId, 2).ok).toBe(true);
      expect(reread(attemptId).session.answers[1]!.flagged).toBe(true);

      clock.now = NOW + 30 * SECOND;
      expect(service.clearAnswer(attemptId, 1).ok).toBe(true);
      expect(reread(attemptId).session.answers[0]).toEqual({
        selectedIndex: null,
        flagged: false,
        answeredAt: null,
      });

      const queued = outboxRows(raw);
      expect(queued).toHaveLength(1);
      const answers = queued[0]!.payload.answers as { flagged: boolean; selectedIndex: unknown }[];
      expect(answers[0]!.selectedIndex).toBeNull();
      expect(answers[1]!.flagged).toBe(true);
      expect(attemptRow(raw, attemptId)!.updated_at).toBe(NOW + 30 * SECOND);
    });

    it('starts a new pending snapshot once the earlier one was sent', async () => {
      const { db, service, raw, start } = await setup(examId, makeBank);
      const { attemptId } = start();
      createOutboxRepository({ db }).markSent(
        [{ id: String(outboxRows(raw)[0]!.id), revision: 1 }],
        NOW,
      );
      expect(service.answer(attemptId, 1, 0).ok).toBe(true);
      expect(outboxRows(raw).map((r) => r.status)).toEqual(['sent', 'pending']);
    });

    it('keeps the attempt unchanged when the snapshot cannot be written', async () => {
      const { service, raw, reread, start } = await setup(examId, makeBank);
      const { attemptId, session } = start();
      breakOutbox(raw);
      const result = service.answer(attemptId, 1, 2);
      expect(result.ok ? 'ok' : result.error.code).toBe('storage_error');
      expect(reread(attemptId).session).toEqual(session);
    });

    it.each([
      ['a position out of range', 0, 1],
      ['an option out of range', 1, 9],
      ['a fractional option', 1, 0.5],
    ])('refuses %s without writing', async (_label, position, option) => {
      const { service, raw, start } = await setup(examId, makeBank);
      const { attemptId } = start();
      const before = attemptRow(raw, attemptId);
      const result = service.answer(attemptId, position, option);
      expect(result.ok ? 'ok' : result.error.code).toBe('invalid_input');
      expect(attemptRow(raw, attemptId)).toEqual(before);
    });

    it.each([
      ['an unknown attempt', '99999999-9999-4999-8999-999999999999', 'not_found'],
      ['a malformed attempt id', 'not-a-uuid', 'invalid_input'],
    ])('refuses %s', async (_label, attemptId, code) => {
      const { service } = await setup(examId, makeBank);
      const result = service.answer(attemptId, 1, 1);
      expect(result.ok ? 'ok' : result.error.code).toBe(code);
    });
  });

  describe('resumeActive', () => {
    it('returns null when nothing is in progress', async () => {
      const { service } = await setup(examId, makeBank);
      expect(service.resumeActive(examId)).toEqual({ ok: true, resumed: null });
    });

    it('returns the in-progress session as saved', async () => {
      const { service, clock, start } = await setup(examId, makeBank);
      const { attemptId } = start();
      clock.now = NOW + MINUTE;
      const answered = service.answer(attemptId, 3, 1);
      clock.now = NOW + 2 * MINUTE;
      const resumed = service.resumeActive(examId);
      expect(resumed).toEqual({
        ok: true,
        resumed: {
          attemptId,
          session: answered.ok ? answered.session : null,
          autoSubmitted: false,
        },
      });
    });

    it('auto-submits once past endsAt, scores it and enqueues the final snapshot', async () => {
      const { service, clock, raw, reread, start, examConfig, questionsById } = await setup(
        examId,
        makeBank,
      );
      const { attemptId, session } = start();
      clock.now = session.endsAt + 5 * MINUTE;
      const resumed = service.resumeActive(examId);
      expect(resumed.ok && resumed.resumed?.autoSubmitted).toBe(true);
      if (!resumed.ok || resumed.resumed === null || !resumed.resumed.autoSubmitted) return;
      expect(resumed.resumed.session).toMatchObject({
        status: 'expired_submitted',
        submittedAt: session.endsAt,
      });
      const expected = scoreSession(resumed.resumed.session, examConfig, questionsById);
      expect(expected.ok && resumed.resumed.score).toEqual(expected.ok && expected.report);
      expect(reread(attemptId).attempt).toMatchObject({
        status: 'expired_submitted',
        scorePct: storedScorePct(resumed.resumed.score),
      });
      const queued = outboxRows(raw);
      expect(queued).toHaveLength(1);
      expect(queued[0]!.payload).toMatchObject({
        status: 'expired_submitted',
        scorePct: storedScorePct(resumed.resumed.score),
      });

      // A second resume does not submit again.
      const updatedAt = attemptRow(raw, attemptId)!.updated_at;
      clock.now += MINUTE;
      expect(service.resumeActive(examId)).toEqual({ ok: true, resumed: null });
      expect(attemptRow(raw, attemptId)!.updated_at).toBe(updatedAt);
      expect(outboxRows(raw)).toEqual(queued);
    });
  });

  describe('answer after time is up', () => {
    it('returns time_expired_submitted and submits the attempt instead', async () => {
      const { service, clock, reread, start } = await setup(examId, makeBank);
      const { attemptId, session } = start();
      clock.now = session.endsAt;
      const result = service.answer(attemptId, 1, 1);
      expect(result.ok ? 'ok' : result.error.code).toBe('time_expired_submitted');
      if (result.ok || result.error.code !== 'time_expired_submitted' || !('score' in result)) {
        throw new Error('expected time_expired_submitted with a score');
      }
      expect(result.session.status).toBe('expired_submitted');
      expect(result.session.answers[0]!.selectedIndex).toBeNull();
      expect(reread(attemptId).attempt.status).toBe('expired_submitted');
      expectNoQuestionText(result.error, makeBank());
      // The attempt is now locked.
      const again = service.answer(attemptId, 1, 1);
      expect(again.ok ? 'ok' : again.error.code).toBe('not_in_progress');
    });
  });

  describe('submit', () => {
    it('scores with the engine, stores the score and enqueues the final snapshot', async () => {
      const { service, clock, raw, reread, start, examConfig, questionsById } = await setup(
        examId,
        makeBank,
      );
      const { attemptId } = start();
      clock.now = NOW + MINUTE;
      service.answer(attemptId, 1, 0);
      service.answer(attemptId, 2, 1);
      clock.now = NOW + 2 * MINUTE;
      const submitted = service.submit(attemptId);
      expect(submitted.ok).toBe(true);
      if (!submitted.ok) return;
      expect(submitted.session).toMatchObject({
        status: 'submitted',
        submittedAt: NOW + 2 * MINUTE,
      });
      const engine = scoreSession(submitted.session, examConfig, questionsById);
      expect(engine.ok && submitted.score).toEqual(engine.ok && engine.report);
      expect(submitted.scorePct).toBe(storedScorePct(submitted.score));
      expect(reread(attemptId).attempt.scorePct).toBe(submitted.scorePct);
      const queued = outboxRows(raw);
      expect(queued).toHaveLength(1);
      expect(queued[0]!.payload).toMatchObject({
        status: 'submitted',
        submittedAt: NOW + 2 * MINUTE,
        scorePct: submitted.scorePct,
      });
      expectNoQuestionText(queued, makeBank());
    });

    it('refuses to submit twice', async () => {
      const { service, start } = await setup(examId, makeBank);
      const { attemptId } = start();
      expect(service.submit(attemptId).ok).toBe(true);
      const again = service.submit(attemptId);
      expect(again.ok ? 'ok' : again.error.code).toBe('not_in_progress');
    });

    it('records expired_submitted when submitted after endsAt', async () => {
      const { service, clock, start } = await setup(examId, makeBank);
      const { attemptId, session } = start();
      clock.now = session.endsAt + MINUTE;
      const submitted = service.submit(attemptId);
      expect(submitted.ok && submitted.session.status).toBe('expired_submitted');
    });
  });

  describe('abandon', () => {
    it('abandons an attempt in progress, saving it and its snapshot', async () => {
      const { service, clock, raw, reread, start } = await setup(examId, makeBank);
      const { attemptId } = start();
      clock.now = NOW + MINUTE;
      const result = service.abandon(attemptId);
      expect(result.ok && result.session).toMatchObject({
        status: 'abandoned',
        abandonedAt: NOW + MINUTE,
      });
      expect(reread(attemptId).attempt).toMatchObject({ status: 'abandoned', scorePct: null });
      expect(outboxRows(raw)[0]!.payload).toMatchObject({ status: 'abandoned', scorePct: null });
      const resultRead = service.getResult(attemptId);
      expect(resultRead.ok ? 'ok' : resultRead.error.code).toBe('not_scored');
    });

    it('auto-submits instead after time is up', async () => {
      const { service, clock, reread, start } = await setup(examId, makeBank);
      const { attemptId, session } = start();
      clock.now = session.endsAt + SECOND;
      const result = service.abandon(attemptId);
      expect(result.ok ? 'ok' : result.error.code).toBe('time_expired_submitted');
      expect(reread(attemptId).attempt.status).toBe('expired_submitted');
    });
  });

  describe('clock changes (D24)', () => {
    it('uses effectiveNow when the clock is set back, so time never goes backwards', async () => {
      const { service, clock, raw, reread, start } = await setup(examId, makeBank);
      const { attemptId } = start();
      clock.now = NOW + 10 * SECOND;
      expect(service.answer(attemptId, 1, 1).ok).toBe(true);
      clock.now = NOW + 5 * SECOND;
      const result = service.answer(attemptId, 2, 0);
      expect(result.ok).toBe(true);
      expect(reread(attemptId).session.answers[1]!.answeredAt).toBe(NOW + 10 * SECOND);
      expect(attemptRow(raw, attemptId)!.updated_at).toBe(NOW + 10 * SECOND);

      // Even a clock set before the start of the exam is lifted to the recorded time.
      clock.now = NOW - DAY;
      expect(service.toggleFlag(attemptId, 3).ok).toBe(true);
      const submitted = service.submit(attemptId);
      expect(submitted.ok && submitted.session.submittedAt).toBe(NOW + 10 * SECOND);
      const times = reread(attemptId).session.answers.flatMap((a) =>
        a.answeredAt === null ? [] : [a.answeredAt],
      );
      expect(Math.min(...times)).toBeGreaterThanOrEqual(NOW);
    });

    it('auto-submits when the clock is set far forward', async () => {
      const { service, clock, reread, start } = await setup(examId, makeBank);
      const { attemptId, session } = start();
      clock.now = NOW + 30 * DAY;
      const result = service.answer(attemptId, 1, 1);
      expect(result.ok ? 'ok' : result.error.code).toBe('time_expired_submitted');
      expect(reread(attemptId).session).toMatchObject({
        status: 'expired_submitted',
        submittedAt: session.endsAt,
      });
    });
  });

  describe('getResult', () => {
    it('re-scores the attempt and matches the stored score', async () => {
      const { service, start } = await setup(examId, makeBank);
      const { attemptId } = start();
      service.answer(attemptId, 1, 0);
      const submitted = service.submit(attemptId);
      const result = service.getResult(attemptId);
      expect(result).toEqual(submitted);
    });

    it('detects a tampered stored score', async () => {
      const { service, raw, start } = await setup(examId, makeBank);
      const { attemptId } = start();
      const submitted = service.submit(attemptId);
      const tampered = submitted.ok && submitted.scorePct === 1000 ? 999 : 1000;
      raw.run('UPDATE attempts SET score_pct = ? WHERE id = ?', [tampered, attemptId]);
      const result = service.getResult(attemptId);
      expect(result.ok ? 'ok' : result.error.code).toBe('score_mismatch');
    });

    it('detects a tampered session', async () => {
      const { service, raw, start } = await setup(examId, makeBank);
      const { attemptId } = start();
      service.submit(attemptId);
      raw.run(`UPDATE attempts SET session_json = '{"broken":true}' WHERE id = ?`, [attemptId]);
      const result = service.getResult(attemptId);
      expect(result.ok ? 'ok' : result.error.code).toBe('invalid_stored_data');
    });

    it('refuses an attempt still in progress', async () => {
      const { service, start } = await setup(examId, makeBank);
      const { attemptId } = start();
      const result = service.getResult(attemptId);
      expect(result.ok ? 'ok' : result.error.code).toBe('not_in_progress');
    });
  });
});

describe('access policy (fake exam: form 1 free, form 2 premium)', () => {
  it('denies a premium form by default, writing nothing', async () => {
    const { service, raw } = await setup('fake', fakeBank);
    const started = service.startSimulation('fake', 2);
    expect(started.ok ? 'ok' : started.error).toEqual({
      code: 'access_denied',
      message: 'form 2 cannot be started',
      reason: 'premium_required',
    });
    expect(count(raw, 'attempts')).toBe(0);
    expect(count(raw, 'outbox')).toBe(0);
  });

  it('starts a premium form only when an injected policy allows it', async () => {
    const asked: [string, number][] = [];
    const allowAll: AccessPolicy = {
      canStartForm: (examId, form) => {
        asked.push([examId, form.number]);
        return { allowed: true };
      },
      canAccessSimulation: () => ({ allowed: true }),
    };
    const { service } = await setup('fake', fakeBank, { accessPolicy: allowAll });
    const started = service.startSimulation('fake', 2);
    expect(started.ok && started.session.formId).toBe('FAKE-FORM-2');
    expect(asked).toEqual([['fake', 2]]);
  });

  it('denies a premium form without touching the simulation in progress', async () => {
    const { service, raw, start } = await setup('fake', fakeBank);
    const first = start();
    const before = attemptRow(raw, first.attemptId);
    const started = service.startSimulation('fake', 2);
    expect(started.ok ? 'ok' : started.error.code).toBe('access_denied');
    expect(count(raw, 'attempts')).toBe(1);
    expect(count(raw, 'outbox')).toBe(1);
    expect(attemptRow(raw, first.attemptId)).toEqual(before);
  });

  it('can deny a free form too', async () => {
    const denyAll: AccessPolicy = {
      canStartForm: () => ({ allowed: false, reason: 'premium_required' }),
      canAccessSimulation: () => ({ allowed: false, reason: 'premium_required' }),
    };
    const { service } = await setup('fake', fakeBank, { accessPolicy: denyAll });
    const started = service.startSimulation('fake', 1);
    expect(started.ok ? 'ok' : started.error.code).toBe('access_denied');
  });
});

describe('one active simulation per exam (PROMPT 011 review)', () => {
  const inProgress = (raw: Raw) =>
    rows(raw, `SELECT id FROM attempts WHERE status = 'in_progress'`).map((row) => row.id);
  const allowAll: AccessPolicy = {
    canStartForm: () => ({ allowed: true }),
    canAccessSimulation: () => ({ allowed: true }),
  };

  it('leaves exactly one in-progress attempt row after starting the same simulation twice', async () => {
    const { service, raw } = await setup('fake', fakeBank);
    const first = service.startSimulation('fake', 1);
    const second = service.startSimulation('fake', 1);
    expect(first.ok && second.ok && second.attemptId === first.attemptId).toBe(true);
    expect(inProgress(raw)).toEqual([first.ok ? first.attemptId : null]);
    expect(count(raw, 'attempts')).toBe(1);
  });

  it('leaves exactly one in-progress attempt row when another simulation is started meanwhile', async () => {
    const { service, raw } = await setup('fake', fakeBank, { accessPolicy: allowAll });
    const first = service.startSimulation('fake', 1);
    if (!first.ok) throw new Error('start failed');
    const other = service.startSimulation('fake', 2);
    // D35 (owner decision, PROMPT 012): refused, naming the running simulation, so the Intro can
    // offer Resume, End and start, or Cancel. Nothing is written.
    expect(other.ok ? 'ok' : other.error).toEqual({
      code: 'active_exists',
      message: 'exam "fake" already has a simulation in progress',
      active: { attemptId: first.attemptId, formId: 'FAKE-FORM-1' },
    });
    expect(inProgress(raw)).toEqual([first.attemptId]);
    expect(count(raw, 'attempts')).toBe(1);
    expect(count(raw, 'outbox')).toBe(1);
  });
});

describe('one simulation at a time: Resume, End and start, Cancel (D35)', () => {
  const inProgress = (raw: Raw) =>
    rows(raw, `SELECT id FROM attempts WHERE status = 'in_progress'`).map((row) => row.id);
  const allowAll: AccessPolicy = {
    canStartForm: () => ({ allowed: true }),
    canAccessSimulation: () => ({ allowed: true }),
  };
  async function running() {
    const ctx = await setup('fake', fakeBank, { accessPolicy: allowAll });
    const first = ctx.service.startSimulation('fake', 1);
    if (!first.ok) throw new Error('start failed');
    return { ...ctx, first };
  }

  it('Resume: starting the running simulation again returns it, writing nothing', async () => {
    const { service, raw, first } = await running();
    const again = service.startSimulation('fake', 1);
    expect(again.ok && again.resumed && again.attemptId).toBe(first.attemptId);
    expect(inProgress(raw)).toEqual([first.attemptId]);
    expect(count(raw, 'outbox')).toBe(1);
  });

  it('End and start: abandons M and starts N in one go, M never scored', async () => {
    const { service, raw, db, clock, first } = await running();
    clock.now = NOW + MINUTE;
    const started = service.endActiveAndStart('fake', 2, first.attemptId);
    if (!started.ok) throw new Error(started.error.code);
    expect(started.resumed).toBe(false);
    expect(started.session.formId).toBe('FAKE-FORM-2');
    expect(attemptRow(raw, first.attemptId)).toMatchObject({
      status: 'abandoned',
      abandoned_at: NOW + MINUTE,
      score_pct: null,
    });
    expect(inProgress(raw)).toEqual([started.attemptId]);
    expect(count(raw, 'attempts')).toBe(2);
    // Both snapshots are queued (D23).
    expect(outboxRows(raw).map((row) => [row.dedupe_key, row.payload.status])).toEqual([
      [`attempt:${first.attemptId}`, 'abandoned'],
      [`attempt:${started.attemptId}`, 'in_progress'],
    ]);
    // Excluded from scores, readiness and "completed".
    expect(service.getResult(first.attemptId)).toMatchObject({
      ok: false,
      error: { code: 'not_scored' },
    });
    const scored = createAttemptRepository({ db }).latestScoredByForm('fake');
    expect(scored.ok && [...scored.byForm.keys()]).toEqual([]);
  });

  it('End and start changes nothing when a write fails (one transaction)', async () => {
    const { service, raw, first } = await running();
    const before = attemptRow(raw, first.attemptId);
    breakOutbox(raw);
    const started = service.endActiveAndStart('fake', 2, first.attemptId);
    expect(started.ok ? 'ok' : started.error.code).toBe('storage_error');
    expect(attemptRow(raw, first.attemptId)).toEqual(before);
    expect(inProgress(raw)).toEqual([first.attemptId]);
    expect(count(raw, 'attempts')).toBe(1);
  });

  it('End and start refuses when the running attempt is not the one named', async () => {
    const { service, raw, first } = await running();
    const started = service.endActiveAndStart('fake', 2, '00000000-0000-4000-8000-0000000000ff');
    expect(started.ok ? 'ok' : started.error.code).toBe('active_changed');
    expect(inProgress(raw)).toEqual([first.attemptId]);
  });

  it('End and start checks access to N first and leaves M running when denied', async () => {
    const { service, raw, start } = await setup('fake', fakeBank);
    const first = start();
    const started = service.endActiveAndStart('fake', 2, first.attemptId);
    expect(started.ok ? 'ok' : started.error.code).toBe('access_denied');
    expect(inProgress(raw)).toEqual([first.attemptId]);
    expect(count(raw, 'attempts')).toBe(1);
  });

  it('Cancel: nothing is called, so nothing changes (the refused start wrote nothing)', async () => {
    const { service, raw, first } = await running();
    const before = rows(raw, 'SELECT * FROM attempts');
    const refused = service.startSimulation('fake', 2);
    expect(refused.ok ? 'ok' : refused.error.code).toBe('active_exists');
    expect(rows(raw, 'SELECT * FROM attempts')).toEqual(before);
    expect(inProgress(raw)).toEqual([first.attemptId]);
  });

  it('an expired M is submitted as expired_submitted and N starts without asking', async () => {
    const { service, raw, clock, first } = await running();
    clock.now = first.session.endsAt + MINUTE;
    const started = service.startSimulation('fake', 2);
    if (!started.ok) throw new Error(started.error.code);
    expect(attemptRow(raw, first.attemptId)).toMatchObject({ status: 'expired_submitted' });
    expect(inProgress(raw)).toEqual([started.attemptId]);
  });

  it('End and start on an expired M submits it instead of abandoning it', async () => {
    const { service, raw, clock, first } = await running();
    clock.now = first.session.endsAt + MINUTE;
    const started = service.endActiveAndStart('fake', 2, first.attemptId);
    if (!started.ok) throw new Error(started.error.code);
    expect(attemptRow(raw, first.attemptId)).toMatchObject({ status: 'expired_submitted' });
    expect(inProgress(raw)).toEqual([started.attemptId]);
  });
});

describe('content problems', () => {
  it('reports missing questions without starting', async () => {
    const { service, raw } = await setup('fake', fakeBank);
    raw.run('PRAGMA foreign_keys = OFF');
    raw.run(`DELETE FROM questions WHERE id = 'FAKE-SYN-0001'`);
    raw.run('PRAGMA foreign_keys = ON');
    const started = service.startSimulation('fake', 1);
    expect(started.ok ? 'ok' : started.error.code).toBe('content_missing');
    expect(count(raw, 'attempts')).toBe(0);
  });

  it('reports a stored question that no longer validates, without question text', async () => {
    const { service, raw, bank } = await setup('fake', fakeBank);
    raw.run(`UPDATE questions SET correct_index = 99 WHERE id = 'FAKE-SYN-0001'`);
    const started = service.startSimulation('fake', 1);
    expect(started.ok ? 'ok' : started.error.code).toBe('invalid_content');
    expectNoQuestionText(started, bank);
  });
});
