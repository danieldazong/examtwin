import { describe, expect, it } from '@jest/globals';

import { createAttemptRepository } from '@/data/repositories/attemptRepository';
import { createExamSessionService } from '@/data/services/examSessionService';

import { contentRepo, fakeBank, getExamConfig, NOW, sequentialUuids } from './fixtures';
import { createTestDatabase } from './testDb';

const MINUTE = 60_000;

async function setup() {
  const test = await createTestDatabase();
  expect(contentRepo(test.db).replaceExamContent('fake', fakeBank(), 1, 'free').ok).toBe(true);
  const clock = { now: NOW };
  const sessions = createExamSessionService({
    db: test.db,
    clock: () => clock.now,
    newId: sequentialUuids(),
    getExamConfig,
  });
  return { ...test, clock, sessions, attempts: createAttemptRepository({ db: test.db }) };
}

describe('attemptRepository.latestScoredByForm (Exams list, PROMPT 011)', () => {
  it('is empty when nothing was submitted, and ignores attempts in progress or abandoned', async () => {
    const { sessions, attempts, clock } = await setup();
    const first = sessions.startSimulation('fake', 1);
    if (!first.ok) throw new Error('start');
    expect(attempts.latestScoredByForm('fake')).toEqual({
      ok: true,
      byForm: new Map(),
      countByForm: new Map(),
    });
    clock.now += MINUTE;
    sessions.abandon(first.attemptId);
    expect(attempts.latestScoredByForm('fake')).toEqual({
      ok: true,
      byForm: new Map(),
      countByForm: new Map(),
    });
  });

  it('returns the most recently submitted attempt of each form', async () => {
    const { sessions, attempts, clock } = await setup();
    const first = sessions.startSimulation('fake', 1);
    if (!first.ok) throw new Error('start');
    clock.now += MINUTE;
    sessions.answer(first.attemptId, 1, 0);
    sessions.submit(first.attemptId);

    clock.now += MINUTE;
    const second = sessions.startSimulation('fake', 1);
    if (!second.ok) throw new Error('start');
    clock.now += MINUTE;
    sessions.submit(second.attemptId);

    const latest = attempts.latestScoredByForm('fake');
    expect(latest.ok).toBe(true);
    if (!latest.ok) return;
    expect([...latest.byForm.keys()]).toEqual(['FAKE-FORM-1']);
    expect(latest.byForm.get('FAKE-FORM-1')).toMatchObject({
      id: second.attemptId,
      status: 'submitted',
    });
  });

  it('includes an attempt submitted automatically when time ran out', async () => {
    const { sessions, attempts, clock } = await setup();
    const first = sessions.startSimulation('fake', 1);
    if (!first.ok) throw new Error('start');
    clock.now = first.session.endsAt + MINUTE;
    sessions.resumeActive('fake');
    const latest = attempts.latestScoredByForm('fake');
    expect(latest.ok && latest.byForm.get('FAKE-FORM-1')?.status).toBe('expired_submitted');
  });

  it('only reads the given exam', async () => {
    const { sessions, attempts } = await setup();
    const first = sessions.startSimulation('fake', 1);
    if (!first.ok) throw new Error('start');
    sessions.submit(first.attemptId);
    expect(attempts.latestScoredByForm('ptce')).toEqual({
      ok: true,
      byForm: new Map(),
      countByForm: new Map(),
    });
  });
});
