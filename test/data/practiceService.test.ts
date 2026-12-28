import { describe, expect, it } from '@jest/globals';

import devForm from '@exams/ptce/dev/dev-form-1.json';
import devQuestions from '@exams/ptce/dev/dev-questions.json';
import type { ExamForm } from '@/config/schemas/examForm';
import type { Question } from '@/config/schemas/question';
import { createAppData, type AppData } from '@/data/appData';
import { createDevContentService } from '@/data/devContent';
import type { AccessPolicy } from '@/data/services/accessPolicy';
import type { ExamAction } from '@/data/services/examSessionService';
import { orderPracticeQuestions, pickQuestionOfTheDay } from '@/engine';

import { offsetCalendar } from '../helpers/calendar';
import { buildValidForm, wrongIndex } from '../helpers/examBuilders';
import { contentRepo, getExamConfig, NOW, sequentialUuids } from './fixtures';
import { fakeExamConfig } from '../fixtures/fakeExam.config';
import { createTestDatabase, rows, type TestDatabase } from './testDb';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** The questions practice can offer: every development question except the 2 retired ones (PROMPT 026). */
const PTCE_QUESTIONS = (devQuestions as Question[]).filter((q) => q.status !== 'retired');
const PTCE_BY_ID = new Map(PTCE_QUESTIONS.map((q) => [q.id, q]));
const REAL_BUNDLE = { ptce: { questions: devQuestions, forms: [devForm] } };

const allowAll: AccessPolicy = {
  canStartForm: () => ({ allowed: true }),
  canAccessSimulation: () => ({ allowed: true }),
};

type Raw = TestDatabase['raw'];
const count = (raw: Raw, table: string, where = '1 = 1') =>
  Number(rows(raw, `SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`)[0]!.n);

interface Setup extends TestDatabase {
  readonly app: AppData;
  readonly clock: { now: number };
  /** The UTC offset of the user's time zone, in minutes (change it to change time zone). */
  readonly zone: { minutes: number };
}

async function setup(
  options: { policy?: AccessPolicy; now?: number; ptce?: boolean; offsetMinutes?: number } = {},
): Promise<Setup> {
  const test = await createTestDatabase();
  const clock = { now: options.now ?? NOW };
  const zone = { minutes: options.offsetMinutes ?? 0 };
  if (options.ptce !== false) {
    const loaded = createDevContentService({
      db: test.db,
      clock: () => clock.now,
      getExamConfig,
      isDev: true,
      bundle: REAL_BUNDLE,
    }).load();
    expect(loaded).toEqual({ questionCount: devQuestions.length, formCount: 1, flashcardCount: 0 });
  }
  const app = createAppData(test.db, {
    clock: () => clock.now,
    newId: sequentialUuids(),
    getExamConfig,
    calendar: offsetCalendar(zone),
    accessPolicy: options.policy ?? {
      canStartForm: (_e, form) =>
        form.isFree ? { allowed: true } : { allowed: false, reason: 'premium_required' },
      canAccessSimulation: () => ({ allowed: true }),
    },
  });
  return { ...test, app, clock, zone };
}

/**
 * The fake exam with a free form 1, a premium form 2 of other questions (except one question shared
 * with form 1) and one question in no form.
 */
function installFakeBank(test: Setup, tier: 'free' | 'premium') {
  const one = buildValidForm(fakeExamConfig, 1);
  const premiumId = (id: string) => `${id}-P`;
  const shared = one.questions[0]!.id;
  const premium: Question[] = one.questions
    .filter((q) => q.id !== shared)
    .map((q) => ({ ...q, id: premiumId(q.id) }));
  const form2: ExamForm = {
    ...one.form,
    id: 'FAKE-FORM-2',
    number: 2,
    isFree: false,
    items: one.form.items.map((item) => ({
      ...item,
      questionId: item.questionId === shared ? shared : premiumId(item.questionId),
    })),
  };
  const orphan: Question = { ...one.questions[1]!, id: 'FAKE-ORPHAN-0001' };
  const installed = contentRepo(test.db).replaceExamContent(
    'fake',
    { questions: [...one.questions, ...premium, orphan], forms: [one.form, form2] },
    1,
    tier,
  );
  expect(installed.ok).toBe(true);
  return { one, premium, shared, orphan };
}

function ok<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  if (!result.ok) throw new Error(JSON.stringify(result));
  return result as Extract<T, { ok: true }>;
}

function answer(
  t: Setup,
  id: string,
  correct: boolean,
  source: 'practice' | 'retake' | 'domain' = 'practice',
) {
  const q = PTCE_BY_ID.get(id)!;
  return t.app.practice.checkAnswer('ptce', id, correct ? q.correct_index : wrongIndex(q), source);
}

describe('practice eligibility (PROMPT 015, 2b)', () => {
  it('offers only questions of forms the user may start, never a premium form question', async () => {
    const t = await setup({ ptce: false });
    const { one, shared } = installFakeBank(t, 'premium');
    const ids = ok(t.app.practice.eligibleQuestions('fake')).questions.map((q) => q.id);
    // Form 1 questions, except the one also in premium form 2; no orphan (premium content).
    expect(ids).toEqual(
      one.questions
        .map((q) => q.id)
        .filter((id) => id !== shared)
        .sort(),
    );
  });

  it('with full access offers both forms; a question in no form only when the content is free', async () => {
    const premiumTier = await setup({ ptce: false, policy: allowAll });
    installFakeBank(premiumTier, 'premium');
    const premiumIds = ok(premiumTier.app.practice.eligibleQuestions('fake')).questions;
    expect(premiumIds).toHaveLength(20 + 19);
    expect(premiumIds.map((q) => q.id)).not.toContain('FAKE-ORPHAN-0001');

    const freeTier = await setup({ ptce: false, policy: allowAll });
    installFakeBank(freeTier, 'free');
    expect(
      ok(freeTier.app.practice.eligibleQuestions('fake')).questions.map((q) => q.id),
    ).toContain('FAKE-ORPHAN-0001');
  });

  it('never offers a retired question, even one free content would offer (PROMPT 026, D43)', async () => {
    const t = await setup({ ptce: false, policy: allowAll });
    const one = buildValidForm(fakeExamConfig, 1);
    const retired: Question = { ...one.questions[1]!, id: 'FAKE-RETIRED-0001', status: 'retired' };
    const kept: Question = { ...one.questions[1]!, id: 'FAKE-ORPHAN-0001' };
    expect(
      contentRepo(t.db).replaceExamContent(
        'fake',
        { questions: [...one.questions, retired, kept], forms: [one.form] },
        1,
        'free',
      ).ok,
    ).toBe(true);
    const ids = ok(t.app.practice.eligibleQuestions('fake')).questions.map((q) => q.id);
    expect(ids).toContain('FAKE-ORPHAN-0001');
    expect(ids).not.toContain('FAKE-RETIRED-0001');
    expect(t.app.practice.checkAnswer('fake', 'FAKE-RETIRED-0001', 0, 'practice')).toMatchObject({
      ok: false,
      error: { code: 'not_eligible' },
    });
    expect(count(t.raw, 'practice_answers')).toBe(0);
  });

  it('refuses to check a question the user may not access', async () => {
    const t = await setup({ ptce: false });
    const { premium, shared } = installFakeBank(t, 'premium');
    for (const id of [premium[0]!.id, shared, 'FAKE-ORPHAN-0001']) {
      expect(t.app.practice.checkAnswer('fake', id, 0, 'practice')).toMatchObject({
        ok: false,
        error: { code: 'not_eligible' },
      });
    }
    expect(count(t.raw, 'practice_answers')).toBe(0);
    expect(count(t.raw, 'outbox')).toBe(0);
  });

  it('never offers or shows the questions of a simulation in progress', async () => {
    const t = await setup();
    const started = ok(t.app.sessions.startSimulation('ptce', 1));
    // Every dev question is on the running form. PROMPT 016: the refusal says so (it was
    // 'not_found' in PROMPT 015), and the eligible list names the questions and the simulation.
    expect(t.app.practice.buildSet('ptce', { kind: 'mixed' }, { size: 10, seed: 1 })).toMatchObject(
      { ok: false, error: { code: 'in_simulation' } },
    );
    const eligible = ok(t.app.practice.eligibleQuestions('ptce'));
    expect(eligible.excluded.size).toBe(90);
    expect(eligible.activeSimulation).toEqual({ attemptId: started.attemptId, number: 1 });
    expect(answer(t, PTCE_QUESTIONS[0]!.id, true)).toMatchObject({
      ok: false,
      error: { code: 'not_eligible' },
    });
    expect(ok(t.app.practice.questionOfTheDay('ptce')).today).toBeNull();
  });
});

describe('practice while a simulation is in progress (PROMPT 016, step 1)', () => {
  it('reports nothing excluded and no simulation when none is in progress', async () => {
    const t = await setup();
    const eligible = ok(t.app.practice.eligibleQuestions('ptce'));
    expect(eligible.excluded.size).toBe(0);
    expect(eligible.activeSimulation).toBeNull();
  });

  it("says 'not_found', not 'in_simulation', when a set is empty for another reason", async () => {
    const t = await setup();
    // Simulation 1 answered all right and submitted, then started again (in progress).
    const first = ok(t.app.sessions.startSimulation('ptce', 1));
    const actions: ExamAction[] = (devForm as ExamForm).items.map((item) => ({
      type: 'select',
      position: item.position,
      optionIndex: PTCE_BY_ID.get(item.questionId)!.correct_index,
    }));
    expect(t.app.sessions.applyActions(first.attemptId, actions).ok).toBe(true);
    ok(t.app.sessions.submit(first.attemptId));
    t.clock.now += MINUTE;
    ok(t.app.sessions.startSimulation('ptce', 1));
    // Retaking the all-right attempt has no questions even counting the excluded ones.
    expect(
      t.app.practice.buildSet(
        'ptce',
        { kind: 'retake', attemptId: first.attemptId },
        { size: 10, seed: 1 },
      ),
    ).toMatchObject({ ok: false, error: { code: 'not_found' } });
    // A mixed set is empty only because of the simulation in progress.
    expect(t.app.practice.buildSet('ptce', { kind: 'mixed' }, { size: 10, seed: 1 })).toMatchObject(
      { ok: false, error: { code: 'in_simulation' } },
    );
  });
});

describe('practice sets (PROMPT 015, 2b)', () => {
  it('builds the set in priority order for a fixed seed, with no repeats', async () => {
    const t = await setup();
    // Q0-Q4 answered right just now, Q5-Q9 answered wrong just now, the rest never seen.
    const ids = PTCE_QUESTIONS.map((q) => q.id).sort();
    ids.slice(0, 5).forEach((id) => ok(answer(t, id, true)));
    ids.slice(5, 10).forEach((id) => ok(answer(t, id, false)));
    t.clock.now += DAY; // a new day: the limit is free again

    const set = ok(t.app.practice.buildSet('ptce', { kind: 'mixed' }, { size: 10, seed: 77 }));
    expect(set.questions).toHaveLength(10);
    expect(new Set(set.questions.map((q) => q.id)).size).toBe(10);
    const stats = ok(t.app.practice.questionStats('ptce')).stats;
    expect(set.questions.map((q) => q.id)).toEqual(
      orderPracticeQuestions(ids, stats, t.clock.now, 77, 10),
    );
    // Never seen first: none of the 10 answered questions is in a 10-question set.
    expect(set.questions.some((q) => ids.slice(0, 10).includes(q.id))).toBe(false);
    // The same seed gives the same set; another seed another one.
    expect(
      ok(t.app.practice.buildSet('ptce', { kind: 'mixed' }, { size: 10, seed: 77 })).questions,
    ).toEqual(set.questions);
    expect(
      ok(t.app.practice.buildSet('ptce', { kind: 'mixed' }, { size: 10, seed: 78 })).questions,
    ).not.toEqual(set.questions);
  });

  it('puts last-wrong questions before last-right ones once every question was seen', async () => {
    const t = await setup({ policy: { ...allowAll, dailyPracticeLimit: () => null } });
    const ids = PTCE_QUESTIONS.map((q) => q.id).sort();
    const wrong = new Set(ids.slice(0, 20));
    ids.forEach((id) => ok(answer(t, id, !wrong.has(id))));
    const set = ok(t.app.practice.buildSet('ptce', { kind: 'mixed' }, { size: 20, seed: 3 }));
    expect(set.questions.every((q) => wrong.has(q.id))).toBe(true);
  });

  it('filters by domain and subtopic, and refuses ones the exam does not have', async () => {
    const t = await setup();
    const domainId = PTCE_QUESTIONS[0]!.domain;
    const subtopicId = PTCE_QUESTIONS[0]!.subtopic;
    const byDomain = ok(
      t.app.practice.buildSet('ptce', { kind: 'domain', domainId }, { size: 20, seed: 1 }),
    );
    expect(byDomain.questions.every((q) => q.domain === domainId)).toBe(true);
    const bySubtopic = ok(
      t.app.practice.buildSet('ptce', { kind: 'subtopic', subtopicId }, { size: 20, seed: 1 }),
    );
    expect(bySubtopic.questions.length).toBeGreaterThan(0);
    expect(bySubtopic.questions.every((q) => q.subtopic === subtopicId)).toBe(true);
    expect(
      t.app.practice.buildSet(
        'ptce',
        { kind: 'domain', domainId: 'no-such' },
        { size: 5, seed: 1 },
      ),
    ).toMatchObject({ ok: false, error: { code: 'invalid_input' } });
    expect(t.app.practice.buildSet('ptce', { kind: 'mixed' }, { size: 0, seed: 1 })).toMatchObject({
      ok: false,
      error: { code: 'invalid_input' },
    });
  });

  it("retake: that attempt's wrong and unanswered questions only, capped by size and limit", async () => {
    const t = await setup();
    const started = ok(t.app.sessions.startSimulation('ptce', 1));
    const items = (devForm as ExamForm).items;
    // Positions 1-60 answered right, 61-70 answered wrong, 71-90 left unanswered.
    const actions: ExamAction[] = items.slice(0, 70).map((item) => {
      const q = PTCE_BY_ID.get(item.questionId)!;
      return {
        type: 'select',
        position: item.position,
        optionIndex: item.position <= 60 ? q.correct_index : wrongIndex(q),
      };
    });
    expect(t.app.sessions.applyActions(started.attemptId, actions).ok).toBe(true);
    ok(t.app.sessions.submit(started.attemptId));
    const notRight = new Set(items.slice(60).map((item) => item.questionId));

    const set = ok(
      t.app.practice.buildSet(
        'ptce',
        { kind: 'retake', attemptId: started.attemptId },
        { size: 20, seed: 5 },
      ),
    );
    // 30 wrong or unanswered, capped at the 10 free questions left today.
    expect(set.questions).toHaveLength(10);
    expect(set.questions.every((q) => notRight.has(q.id))).toBe(true);

    expect(
      t.app.practice.buildSet(
        'ptce',
        { kind: 'retake', attemptId: '00000000-0000-4000-8000-0000000000ff' },
        { size: 10, seed: 5 },
      ),
    ).toMatchObject({ ok: false, error: { code: 'not_found' } });
  });
});

describe('checking an answer (PROMPT 015, 1a and 2c)', () => {
  it('decides correctness from the stored question and writes the answer with its outbox event', async () => {
    const t = await setup();
    const q = PTCE_QUESTIONS[3]!;
    const right = ok(t.app.practice.checkAnswer('ptce', q.id, q.correct_index, 'practice'));
    expect(right.answer).toMatchObject({ isCorrect: true, source: 'practice', answeredAt: NOW });
    expect(right.correctIndex).toBe(q.correct_index);
    const wrong = ok(t.app.practice.checkAnswer('ptce', q.id, wrongIndex(q), 'domain'));
    expect(wrong.answer.isCorrect).toBe(false);

    expect(
      rows(
        t.raw,
        'SELECT question_id, selected_index, is_correct, answered_at, source FROM practice_answers ORDER BY rowid',
      ),
    ).toEqual([
      {
        question_id: q.id,
        selected_index: q.correct_index,
        is_correct: 1,
        answered_at: NOW,
        source: 'practice',
      },
      {
        question_id: q.id,
        selected_index: wrongIndex(q),
        is_correct: 0,
        answered_at: NOW,
        source: 'domain',
      },
    ]);
    const events = rows(t.raw, 'SELECT entity, operation, payload_json FROM outbox ORDER BY rowid');
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ entity: 'practice_answer', operation: 'insert' });
    const payload = JSON.parse(String(events[0]!.payload_json)) as Record<string, unknown>;
    expect(payload).toEqual({
      eventType: 'practice.answer',
      eventVersion: 1,
      answerId: right.answer.id,
      examId: 'ptce',
      questionId: q.id,
      selectedIndex: q.correct_index,
      isCorrect: true,
      answeredAt: NOW,
      source: 'practice',
    });
    // No question text in the event.
    expect(String(events[0]!.payload_json)).not.toContain(q.stem);
  });

  it('writes nothing when the outbox write fails (one transaction, D23)', async () => {
    const t = await setup();
    t.raw.run(
      `CREATE TRIGGER no_outbox BEFORE INSERT ON outbox BEGIN SELECT RAISE(ABORT, 'x'); END;`,
    );
    expect(answer(t, PTCE_QUESTIONS[0]!.id, true)).toMatchObject({
      ok: false,
      error: { code: 'storage_error' },
    });
    expect(count(t.raw, 'practice_answers')).toBe(0);
    expect(ok(t.app.practice.dailyUsage('ptce')).usage.used).toBe(0);
  });

  it('refuses an option that does not exist, an unknown question and a bad source', async () => {
    const t = await setup();
    const q = PTCE_QUESTIONS[0]!;
    for (const index of [-1, q.options.length, 1.5]) {
      expect(t.app.practice.checkAnswer('ptce', q.id, index, 'practice')).toMatchObject({
        ok: false,
        error: { code: 'invalid_input' },
      });
    }
    expect(t.app.practice.checkAnswer('ptce', 'NO-SUCH-1', 0, 'practice')).toMatchObject({
      ok: false,
      error: { code: 'not_eligible' },
    });
    expect(
      t.app.practice.checkAnswer('ptce', q.id, 0, 'qotd' as unknown as 'practice'),
    ).toMatchObject({ ok: false, error: { code: 'invalid_input' } });
    expect(count(t.raw, 'practice_answers')).toBe(0);
  });
});

describe('free daily limit (PROMPT 015, step 3)', () => {
  it('counts each checked practice answer once and stops at the configured limit', async () => {
    const t = await setup();
    const ids = PTCE_QUESTIONS.map((q) => q.id);
    expect(ok(t.app.practice.dailyUsage('ptce')).usage).toMatchObject({
      limit: 10,
      used: 0,
      remaining: 10,
    });
    ids.slice(0, 7).forEach((id) => ok(answer(t, id, true)));
    // The set is capped at what is left today.
    const set = ok(t.app.practice.buildSet('ptce', { kind: 'mixed' }, { size: 10, seed: 1 }));
    expect(set.questions).toHaveLength(3);
    ids.slice(7, 9).forEach((id) => ok(answer(t, id, false, 'retake')));
    const last = ok(answer(t, ids[9]!, true, 'domain'));
    expect(last.usage).toMatchObject({ used: 10, remaining: 0 });

    expect(answer(t, ids[10]!, true)).toMatchObject({
      ok: false,
      error: { code: 'daily_limit_reached' },
    });
    expect(t.app.practice.buildSet('ptce', { kind: 'mixed' }, { size: 5, seed: 1 })).toMatchObject({
      ok: false,
      error: { code: 'daily_limit_reached' },
    });
    expect(count(t.raw, 'practice_answers')).toBe(10);
  });

  it('does not count the Question of the Day, and premium (no limit) never stops', async () => {
    const t = await setup();
    const today = ok(t.app.practice.questionOfTheDay('ptce')).today!;
    ok(t.app.practice.answerQuestionOfTheDay('ptce', today.question.id, 0));
    expect(ok(t.app.practice.dailyUsage('ptce')).usage).toMatchObject({ used: 0, remaining: 10 });

    const premium = await setup({ policy: { ...allowAll, dailyPracticeLimit: () => null } });
    PTCE_QUESTIONS.slice(0, 15).forEach((q) => ok(answer(premium, q.id, true)));
    expect(ok(premium.app.practice.dailyUsage('ptce')).usage).toMatchObject({
      limit: null,
      used: 15,
      remaining: null,
    });
  });

  it('resets at local midnight, and reports the next local midnight as the reset time', async () => {
    // 2027-03-10 23:59 in New York (UTC-5) is 2027-03-11 04:59 UTC.
    const beforeMidnight = Date.UTC(2027, 2, 11, 4, 59);
    const t = await setup({ now: beforeMidnight, offsetMinutes: -300 });
    PTCE_QUESTIONS.slice(0, 10).forEach((q) => ok(answer(t, q.id, true)));
    const usage = ok(t.app.practice.dailyUsage('ptce')).usage;
    expect(usage).toMatchObject({ used: 10, remaining: 0 });
    expect(usage.resetsAt).toBe(Date.UTC(2027, 2, 11, 5, 0));

    t.clock.now = Date.UTC(2027, 2, 11, 5, 0); // local midnight
    expect(ok(t.app.practice.dailyUsage('ptce')).usage).toMatchObject({ used: 0, remaining: 10 });
    ok(answer(t, PTCE_QUESTIONS[20]!.id, true));
  });

  it('counts by the local day of the current time zone after a time-zone change', async () => {
    // Noon in London on 2027-01-05 (UTC+0): the 10 free questions are used.
    const noon = Date.UTC(2027, 0, 5, 12, 0);
    const t = await setup({ now: noon, offsetMinutes: 0 });
    PTCE_QUESTIONS.slice(0, 10).forEach((q) => ok(answer(t, q.id, true)));
    expect(ok(t.app.practice.dailyUsage('ptce')).usage).toMatchObject({
      remaining: 0,
      resetsAt: Date.UTC(2027, 0, 6, 0, 0), // London midnight
    });

    // Flying west to New York (UTC-5): the answers were at 07:00 there, the same local day.
    t.zone.minutes = -5 * 60;
    t.clock.now = noon + 2 * HOUR;
    expect(ok(t.app.practice.dailyUsage('ptce')).usage).toMatchObject({
      used: 10,
      remaining: 0,
      resetsAt: Date.UTC(2027, 0, 6, 5, 0), // New York midnight
    });

    // Flying east to Tokyo (UTC+9) instead: four hours later it is 01:00 on 2027-01-06 there, and
    // the answers (21:00 on 2027-01-05 Tokyo time) belong to the day before.
    t.zone.minutes = 9 * 60;
    t.clock.now = noon + 4 * HOUR;
    const usage = ok(t.app.practice.dailyUsage('ptce')).usage;
    expect(usage).toMatchObject({ used: 0, remaining: 10 });
    expect(usage.resetsAt).toBe(Date.UTC(2027, 0, 6, 15, 0)); // Tokyo midnight of 2027-01-07
    // Answers are stored in UTC: nothing stored changed.
    expect(rows(t.raw, 'SELECT DISTINCT answered_at FROM practice_answers')).toEqual([
      { answered_at: noon },
    ]);
  });
});

describe('Question of the Day (PROMPT 015, step 4)', () => {
  it('is the same question all day and picked from the free questions by exam and date', async () => {
    // Chicago in May (UTC-5).
    const morning = Date.UTC(2027, 4, 3, 13, 0); // 08:00 local
    const t = await setup({ now: morning, offsetMinutes: -300 });
    const first = ok(t.app.practice.questionOfTheDay('ptce')).today!;
    const pool = PTCE_QUESTIONS.map((q) => q.id);
    expect(first.question.id).toBe(pickQuestionOfTheDay(pool, 'ptce', '2027-05-03'));
    expect(first.answer).toBeNull();
    t.clock.now = Date.UTC(2027, 4, 4, 4, 59); // 23:59 local, same day
    expect(ok(t.app.practice.questionOfTheDay('ptce')).today!.question.id).toBe(first.question.id);
    t.clock.now = Date.UTC(2027, 4, 4, 5, 0); // local midnight
    expect(ok(t.app.practice.questionOfTheDay('ptce')).today!.question.id).toBe(
      pickQuestionOfTheDay(pool, 'ptce', '2027-05-04'),
    );
  });

  it('changes at local midnight for at least some days', async () => {
    const t = await setup();
    const picks = new Set<string>();
    for (let d = 0; d < 10; d += 1) {
      t.clock.now = NOW + d * DAY;
      picks.add(ok(t.app.practice.questionOfTheDay('ptce')).today!.question.id);
    }
    expect(picks.size).toBeGreaterThan(1);
  });

  it('saves the answer once with source qotd, then shows it as answered today', async () => {
    const t = await setup();
    const { question } = ok(t.app.practice.questionOfTheDay('ptce')).today!;
    const saved = ok(
      t.app.practice.answerQuestionOfTheDay('ptce', question.id, question.correct_index),
    );
    expect(saved.answer).toMatchObject({ source: 'qotd', isCorrect: true });
    expect(t.app.practice.answerQuestionOfTheDay('ptce', question.id, 0)).toMatchObject({
      ok: false,
      error: { code: 'already_answered' },
    });
    expect(
      rows(t.raw, 'SELECT source, COUNT(*) AS n FROM practice_answers GROUP BY source'),
    ).toEqual([{ source: 'qotd', n: 1 }]);
    expect(count(t.raw, 'outbox')).toBe(1);
    const again = ok(t.app.practice.questionOfTheDay('ptce')).today!;
    expect(again.answer).toMatchObject({ id: saved.answer.id, isCorrect: true });
    // The next day it can be answered again.
    t.clock.now += DAY;
    const tomorrow = ok(t.app.practice.questionOfTheDay('ptce')).today!;
    expect(tomorrow.answer).toBeNull();
  });

  it("refuses an answer to a question that is not today's", async () => {
    const t = await setup();
    const { question } = ok(t.app.practice.questionOfTheDay('ptce')).today!;
    const other = PTCE_QUESTIONS.find((q) => q.id !== question.id)!;
    expect(t.app.practice.answerQuestionOfTheDay('ptce', other.id, 0)).toMatchObject({
      ok: false,
      error: { code: 'not_question_of_the_day' },
    });
    expect(count(t.raw, 'practice_answers')).toBe(0);
  });

  it('is hidden when no free question is eligible', async () => {
    const noContent = await setup({ ptce: false });
    expect(ok(noContent.app.practice.questionOfTheDay('ptce')).today).toBeNull();
    // Premium-only access to a premium form: not free, so no Question of the Day.
    const t = await setup({ ptce: false, policy: allowAll });
    const premiumOnly = buildValidForm(fakeExamConfig, 2);
    ok(
      contentRepo(t.db).replaceExamContent(
        'fake',
        { questions: premiumOnly.questions, forms: [premiumOnly.form] },
        1,
        'premium',
      ),
    );
    expect(ok(t.app.practice.questionOfTheDay('fake')).today).toBeNull();
    expect(ok(t.app.practice.eligibleQuestions('fake')).questions).toHaveLength(20);
  });
});

describe('per-question stats (PROMPT 015, 1b)', () => {
  it('combines the practice log and answered simulation questions; the latest answer sets the last result', async () => {
    const t = await setup({ policy: { ...allowAll, dailyPracticeLimit: () => null } });
    const items = (devForm as ExamForm).items;
    const [a, b, c] = items.slice(0, 3).map((item) => PTCE_BY_ID.get(item.questionId)!);
    ok(answer(t, a!.id, false)); // practice at NOW: a wrong
    const started = ok(t.app.sessions.startSimulation('ptce', 1));
    t.clock.now += HOUR;
    const actions: ExamAction[] = [
      { type: 'select', position: items[0]!.position, optionIndex: a!.correct_index },
      { type: 'select', position: items[1]!.position, optionIndex: wrongIndex(b!) },
    ];
    expect(t.app.sessions.applyActions(started.attemptId, actions).ok).toBe(true);
    const submitted = ok(t.app.sessions.submit(started.attemptId));
    void submitted;
    t.clock.now += HOUR;
    ok(answer(t, b!.id, true)); // practice after the simulation: b right

    const stats = ok(t.app.practice.questionStats('ptce')).stats;
    expect(stats.get(a!.id)).toEqual({
      seen: 2,
      correct: 1,
      lastSeenAt: NOW + HOUR,
      lastCorrect: true,
    });
    expect(stats.get(b!.id)).toEqual({
      seen: 2,
      correct: 1,
      lastSeenAt: NOW + 2 * HOUR,
      lastCorrect: true,
    });
    // Unanswered simulation questions do not count as seen.
    expect(stats.has(c!.id)).toBe(false);
  });
});
