import { describe, expect, it } from '@jest/globals';

import type { ProgressData } from '@/data/services/progressService';

import { getExamConfig } from './fixtures';
import {
  DAY,
  fullAccess,
  HOUR,
  logger,
  MED,
  MINUTE,
  NOW,
  progressOf,
  QUESTIONS,
  SAF,
  seedLargeProgressData,
  setup,
  simulateAt,
  timeRuns,
  TODAY_START,
} from './progressSetup';

/*
 * Progress data (PROMPT 017, step 2): the readiness trend, domain and subtopic mastery (D56), the
 * 7-day activity, the streak (D57) and the flashcard totals. All derived from stored activity.
 * NOW is 2027-01-15 08:00 UTC; with the calendar at offset 0, "today" is 2027-01-15.
 */

const domainOf = (p: ProgressData, id: string) => p.domains.find((d) => d.domainId === id)!;

describe('with no activity', () => {
  it('has no trend, "not enough data" everywhere, 7 empty days, no streak', async () => {
    const t = await setup();
    const p = progressOf(t);
    expect(p.trend).toEqual([]);
    expect(p.domains.map((d) => d.domainId)).toEqual([
      'medications',
      'patient_safety',
      'order_entry',
      'federal_requirements',
    ]);
    expect(p.domains.every((d) => d.percent === null && d.answered === 0)).toBe(true);
    expect(p.subtopics.length).toBeGreaterThan(4);
    expect(p.subtopics.every((s) => s.percent === null)).toBe(true);
    expect(p.activity).toEqual(
      ['09', '10', '11', '12', '13', '14', '15'].map((d) => ({
        date: `2027-01-${d}`,
        questions: 0,
        flashcards: 0,
      })),
    );
    expect(p.streak).toBe(0);
    expect(p.questionsAnswered).toBe(0);
  });
});

describe('readiness trend (2a)', () => {
  it('lists up to the last 10 submitted simulations, oldest to newest; abandoned never count', async () => {
    const t = await setup();
    const ids: string[] = [];
    for (let i = 0; i < 11; i += 1) ids.push(simulateAt(t, NOW - (11 - i) * DAY, i * 5));
    // An abandoned attempt, between them in time, is left out.
    t.clock.now = NOW - 30 * MINUTE;
    const started = t.app.sessions.startSimulation('ptce', 1);
    if (!started.ok) throw new Error('start');
    expect(t.app.sessions.abandon(started.attemptId).ok).toBe(true);
    t.clock.now = NOW;

    const p = progressOf(t);
    expect(p.trend).toHaveLength(10);
    expect(p.trend.map((x) => x.attemptId)).toEqual(ids.slice(1));
    const times = p.trend.map((x) => x.submittedAt);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    // Scores grow with the planned correct count: 5 of 80 scored is 6.3% (63 tenths).
    expect(p.trend[0]!.scoreTenths).toBe(63);
    expect(p.trend.at(-1)!.scoreTenths).toBe(625); // 50 of 80
  });

  it('a simulation still in progress is not in the trend', async () => {
    const t = await setup();
    simulateAt(t, NOW - DAY, 40);
    t.app.sessions.startSimulation('ptce', 1);
    expect(progressOf(t).trend).toHaveLength(1);
  });
});

describe('domain mastery (2b, D56)', () => {
  it('counts scored simulation answers only: unscored questions never count', async () => {
    const t = await setup();
    // correct: 0 answers every scored question wrong; the seed answers unscored ones right.
    simulateAt(t, NOW - HOUR, 0);
    const p = progressOf(t);
    expect(domainOf(p, 'medications')).toMatchObject({ correct: 0, answered: 28, percent: 0 });
    expect(domainOf(p, 'patient_safety')).toMatchObject({ correct: 0, answered: 19 });
    expect(domainOf(p, 'order_entry')).toMatchObject({ correct: 0, answered: 18 });
    expect(domainOf(p, 'federal_requirements')).toMatchObject({ correct: 0, answered: 15 });
    // Nothing in the data names a question.
    expect(JSON.stringify(p)).not.toMatch(/PTCE-[A-Z]+-D\d+/);
  });

  it('adds practice and Question of the Day answers to simulation answers', async () => {
    const t = await setup();
    simulateAt(t, NOW - HOUR, 0);
    const log = logger(t);
    for (let i = 0; i < 4; i += 1) log.answer(MED[i]!, true, NOW - 2 * HOUR);
    log.answer(MED[4]!, true, NOW - HOUR, 'qotd');
    log.answer(MED[5]!, false, NOW - HOUR, 'retake');
    expect(domainOf(progressOf(t), 'medications')).toEqual({
      domainId: 'medications',
      correct: 5,
      answered: 34,
      percent: 15,
    });
  });

  it('shows "not enough data" below 5 answers', async () => {
    const t = await setup();
    const log = logger(t);
    for (let i = 0; i < 4; i += 1) log.answer(SAF[i]!, true, NOW - HOUR);
    expect(domainOf(progressOf(t), 'patient_safety')).toMatchObject({
      answered: 4,
      percent: null,
    });
    log.answer(SAF[4]!, false, NOW - HOUR);
    expect(domainOf(progressOf(t), 'patient_safety')).toMatchObject({
      correct: 4,
      answered: 5,
      percent: 80,
    });
  });

  it('only counts the last 30 local days, today included', async () => {
    const t = await setup();
    const log = logger(t);
    const day29 = TODAY_START - 29 * DAY; // the first day inside the window
    for (let i = 0; i < 5; i += 1) log.answer(MED[i]!, true, day29); // in
    for (let i = 0; i < 5; i += 1) log.answer(MED[i]!, false, day29 - 1); // 23:59:59.999 the day before: out
    simulateAt(t, day29 - HOUR, 0); // a simulation submitted the day before: out
    expect(domainOf(progressOf(t), 'medications')).toMatchObject({
      correct: 5,
      answered: 5,
      percent: 100,
    });
    // A day later, the first day leaves the window too.
    t.clock.now = NOW + DAY;
    expect(domainOf(progressOf(t), 'medications')).toMatchObject({ answered: 0, percent: null });
  });

  it('follows local midnight and a time-zone change (injected calendar)', async () => {
    const t = await setup();
    const log = logger(t);
    // 30 minutes before the window starts at offset 0 (23:30 local, day 30 before today).
    const edge = TODAY_START - 29 * DAY - 30 * MINUTE;
    for (let i = 0; i < 5; i += 1) log.answer(MED[i]!, true, edge);
    expect(domainOf(progressOf(t), 'medications').answered).toBe(0);
    // One hour east, the same instant is 00:30 on the window's first day: inside.
    t.zone.minutes = 60;
    expect(domainOf(progressOf(t), 'medications').answered).toBe(5);
    // One hour west, today itself starts later; the answer is out again.
    t.zone.minutes = -60;
    expect(domainOf(progressOf(t), 'medications').answered).toBe(0);
  });
});

describe('subtopic mastery (2c)', () => {
  it('uses the same rule per subtopic, every subtopic in config order', async () => {
    const t = await setup();
    const log = logger(t);
    const subtopic = MED[0]!.subtopic;
    const same = MED.filter((q) => q.subtopic === subtopic);
    for (let i = 0; i < 5; i += 1) log.answer(same[i % same.length]!, i < 3, NOW - HOUR);
    const p = progressOf(t);
    expect(p.subtopics.find((s) => s.subtopicId === subtopic)).toEqual({
      domainId: 'medications',
      subtopicId: subtopic,
      correct: 3,
      answered: 5,
      percent: 60,
    });
    const config = getExamConfig('ptce') as {
      domains: { id: string; subtopics: { id: string }[] }[];
    };
    expect(p.subtopics.map((s) => `${s.domainId}/${s.subtopicId}`)).toEqual(
      config.domains.flatMap((d) => d.subtopics.map((s) => `${d.id}/${s.id}`)),
    );
  });

  it('leaves unscored simulation questions out per subtopic too', async () => {
    const t = await setup();
    simulateAt(t, NOW - HOUR, 0);
    const p = progressOf(t);
    expect(p.subtopics.reduce((n, s) => n + s.answered, 0)).toBe(80);
    expect(p.subtopics.reduce((n, s) => n + s.correct, 0)).toBe(0);
  });
});

describe('activity (2d)', () => {
  it('counts questions (simulation, practice, QOTD) and reviews for each of the last 7 days', async () => {
    const t = await setup();
    const log = logger(t);
    simulateAt(t, NOW - DAY, 40); // 90 answered, yesterday
    log.answer(MED[0]!, true, NOW - HOUR);
    log.answer(MED[1]!, true, NOW - HOUR, 'qotd');
    log.answer(MED[2]!, false, TODAY_START - 6 * DAY); // the oldest day shown
    log.answer(MED[3]!, false, TODAY_START - 6 * DAY - 1); // the day before: not shown
    log.review(NOW - 2 * HOUR);
    log.review(NOW - 2 * HOUR);
    log.review(TODAY_START - 3 * DAY);
    const p = progressOf(t);
    expect(p.activity).toEqual([
      { date: '2027-01-09', questions: 1, flashcards: 0 },
      { date: '2027-01-10', questions: 0, flashcards: 0 },
      { date: '2027-01-11', questions: 0, flashcards: 0 },
      { date: '2027-01-12', questions: 0, flashcards: 1 },
      { date: '2027-01-13', questions: 0, flashcards: 0 },
      { date: '2027-01-14', questions: 90, flashcards: 0 },
      { date: '2027-01-15', questions: 2, flashcards: 2 },
    ]);
    expect(p.questionsAnswered).toBe(94);
  });

  it('moves an answer to the other day across local midnight in another time zone', async () => {
    const t = await setup();
    const log = logger(t);
    log.answer(MED[0]!, true, TODAY_START - 30 * MINUTE); // 23:30 yesterday at offset 0
    expect(
      progressOf(t)
        .activity.slice(-2)
        .map((d) => d.questions),
    ).toEqual([1, 0]);
    t.zone.minutes = 60; // 00:30 today one hour east
    expect(
      progressOf(t)
        .activity.slice(-2)
        .map((d) => d.questions),
    ).toEqual([0, 1]);
  });
});

describe('streak (2e, D57)', () => {
  it('is 0 with no activity and 0 when the last activity was before yesterday', async () => {
    const t = await setup();
    expect(t.app.progress.streak('ptce')).toEqual({ ok: true, streak: 0 });
    logger(t).answer(MED[0]!, true, TODAY_START - DAY - 1); // 23:59 two days ago
    expect(progressOf(t).streak).toBe(0);
  });

  it('is 1 for one practice answer today', async () => {
    const t = await setup();
    logger(t).answer(MED[0]!, true, NOW);
    expect(progressOf(t).streak).toBe(1);
  });

  it('counts a run ending today, made of different activities', async () => {
    const t = await setup();
    const log = logger(t);
    log.review(TODAY_START - 2 * DAY + HOUR); // a flashcard review
    log.answer(MED[0]!, true, TODAY_START - DAY + HOUR, 'qotd'); // a Question of the Day
    simulateAt(t, NOW - HOUR, 30); // a submitted simulation today
    expect(progressOf(t).streak).toBe(3);
  });

  it('counts a run ending yesterday while today has nothing yet', async () => {
    const t = await setup();
    const log = logger(t);
    log.answer(MED[0]!, true, TODAY_START - 2 * DAY + HOUR);
    log.answer(MED[0]!, true, TODAY_START - DAY + HOUR);
    expect(progressOf(t).streak).toBe(2);
  });

  it('stops at a missed day', async () => {
    const t = await setup();
    const log = logger(t);
    log.review(TODAY_START - 3 * DAY + HOUR);
    log.review(TODAY_START - DAY + HOUR);
    log.review(NOW);
    expect(progressOf(t).streak).toBe(2);
  });

  it('turns over at local midnight: 23:59 and 00:01 are two days', async () => {
    const t = await setup();
    const log = logger(t);
    log.answer(MED[0]!, true, TODAY_START - MINUTE);
    t.clock.now = TODAY_START - 30 * 1000; // still yesterday, 23:59:30
    expect(progressOf(t).streak).toBe(1);
    t.clock.now = TODAY_START + MINUTE; // 00:01 today: yesterday still keeps the streak
    expect(progressOf(t).streak).toBe(1);
    log.answer(MED[1]!, true, TODAY_START + MINUTE);
    expect(progressOf(t).streak).toBe(2);
    t.clock.now = TODAY_START + 2 * DAY + MINUTE; // two days later, nothing since
    expect(progressOf(t).streak).toBe(0);
  });

  it('an abandoned simulation alone is not activity', async () => {
    const t = await setup();
    const started = t.app.sessions.startSimulation('ptce', 1);
    if (!started.ok) throw new Error('start');
    expect(t.app.sessions.abandon(started.attemptId).ok).toBe(true);
    expect(progressOf(t).streak).toBe(0);
  });
});

describe('Home summary (4)', () => {
  it('gives the same domain mastery and streak as the full Progress data', async () => {
    const t = await setup();
    const log = logger(t);
    simulateAt(t, NOW - DAY, 30);
    log.answer(MED[0]!, true, NOW - HOUR, 'qotd');
    const full = progressOf(t);
    expect(t.app.progress.homeSummary('ptce')).toEqual({
      ok: true,
      domains: full.domains,
      streak: full.streak,
    });
    expect(full.streak).toBe(2);
    expect(t.app.progress.homeSummary('nope')).toMatchObject({ ok: false });
  });
});

describe('flashcard totals (2f)', () => {
  it('adds new, learning and mastered across decks, without locked cards for free users', async () => {
    const free = await setup();
    const full = await setup({ policy: fullAccess });
    const decks = free.app.flashcards.decks('ptce');
    if (!decks.ok) throw new Error('decks');
    const available = decks.decks.reduce((n, d) => n + d.available, 0);
    const locked = decks.decks.reduce((n, d) => n + d.locked, 0);
    expect(locked).toBeGreaterThan(0);
    expect(progressOf(free).flashcards).toEqual({ newCount: available, learning: 0, mastered: 0 });
    expect(progressOf(full).flashcards).toEqual({
      newCount: available + locked,
      learning: 0,
      mastered: 0,
    });

    // One rated card moves from new to learning.
    const session = free.app.flashcards.buildSession('ptce', {
      kind: 'domain',
      domainId: 'medications',
    });
    if (!session.ok) throw new Error('session');
    free.app.flashcards.rate(
      'ptce',
      { kind: 'domain', domainId: 'medications' },
      session.cards[0]!.id,
      'good',
    );
    expect(progressOf(free).flashcards).toEqual({
      newCount: available - 1,
      learning: 1,
      mastered: 0,
    });
  });
});

describe('errors', () => {
  it('refuses an unknown or invalid exam and a broken clock, without throwing', async () => {
    const t = await setup();
    expect(t.app.progress.progress('nope')).toMatchObject({
      ok: false,
      error: { code: 'unknown_exam' },
    });
    expect(t.app.progress.progress('NOT A SLUG')).toMatchObject({
      error: { code: 'invalid_input' },
    });
    t.clock.now = Number.NaN;
    expect(t.app.progress.progress('ptce')).toMatchObject({ error: { code: 'invalid_clock' } });
    expect(t.app.progress.streak('ptce')).toMatchObject({ error: { code: 'invalid_clock' } });
  });

  it('reports a stored practice answer that is not valid', async () => {
    const t = await setup();
    t.raw.run(
      "INSERT INTO practice_answers (id, exam_id, question_id, selected_index, is_correct, answered_at, source) VALUES ('00000000-0000-4000-b000-000000000001', 'ptce', 'PTCE-MED-D001', 0, 1, -5, 'practice')",
    );
    expect(t.app.progress.progress('ptce')).toMatchObject({
      error: { code: 'invalid_stored_data' },
    });
  });
});

describe('stored data that is not valid', () => {
  it('reports a simulation whose stored session or result cannot be read', async () => {
    const t = await setup();
    const id = simulateAt(t, NOW - HOUR, 40);
    t.raw.run('UPDATE attempts SET session_json = ? WHERE id = ?', ['{', id]);
    expect(t.app.progress.progress('ptce')).toMatchObject({
      error: { code: 'invalid_stored_data' },
    });
    const other = await setup();
    const second = simulateAt(other, NOW - HOUR, 40);
    other.raw.run('UPDATE attempts SET result_json = ? WHERE id = ?', ['{"answered":-1}', second]);
    expect(other.app.progress.streak('ptce')).toMatchObject({
      error: { code: 'invalid_stored_data' },
    });
  });

  it('reports a stored review time that is not valid', async () => {
    const t = await setup();
    logger(t).review(NOW);
    t.raw.run('UPDATE flashcard_reviews SET reviewed_at = -1');
    expect(t.app.progress.progress('ptce')).toMatchObject({
      error: { code: 'invalid_stored_data' },
    });
  });
});

describe('Avg pace (PROMPT 018, D58)', () => {
  it('is "not enough data" with no simulation; the exam pace comes from config', async () => {
    const t = await setup();
    const config = getExamConfig('ptce') as { minutes: number; totalQuestions: number };
    expect(progressOf(t).pace).toEqual({
      averageSeconds: null,
      examSeconds: Math.round((config.minutes * 60) / config.totalQuestions),
    });
  });

  it('averages the last 3 submitted simulations; abandoned, in progress and 0-answered ones never count', async () => {
    const t = await setup();
    simulateAt(t, NOW - 5 * DAY, 40, { minutes: 10 }); // the 4th latest with answers: left out
    simulateAt(t, NOW - 4 * DAY, 40, { minutes: 60 });
    simulateAt(t, NOW - 3 * DAY, 40, { minutes: 90 });
    // 0 answered (one flag, so the seed saves an action): skipped.
    simulateAt(t, NOW - 2 * DAY, 0, { minutes: 110, unanswered: 90, flags: [1] });
    simulateAt(t, NOW - DAY, 40, { minutes: 100 });
    // An abandoned attempt after them all.
    t.clock.now = NOW - HOUR;
    const started = t.app.sessions.startSimulation('ptce', 1);
    if (!started.ok) throw new Error('start');
    expect(t.app.sessions.abandon(started.attemptId).ok).toBe(true);
    t.clock.now = NOW;
    // (60 + 90 + 100) min ÷ 270 answered = 55.6 s, shown as 56.
    expect(progressOf(t).pace.averageSeconds).toBe(56);
    // A simulation in progress does not count either.
    const progress = t.app.sessions.startSimulation('ptce', 1);
    expect(progress.ok).toBe(true);
    expect(progressOf(t).pace.averageSeconds).toBe(56);
  });

  it('counts only answered questions in a partly answered simulation', async () => {
    const t = await setup();
    simulateAt(t, NOW - DAY, 40, { minutes: 110, unanswered: 10 });
    // 6,600 s ÷ 80 answered = 82.5 s, rounded half up to 83.
    expect(progressOf(t).pace.averageSeconds).toBe(83);
  });

  it('reports a stored result whose time used is not valid', async () => {
    const t = await setup();
    const id = simulateAt(t, NOW - DAY, 40);
    t.raw.run(
      "UPDATE attempts SET result_json = json_set(result_json, '$.timeUsedMs', -5) WHERE id = ?",
      [id],
    );
    expect(t.app.progress.progress('ptce')).toMatchObject({
      error: { code: 'invalid_stored_data' },
    });
  });
});

describe("simulation days for today's plan (PROMPT 018, D59)", () => {
  const days = async (t: Awaited<ReturnType<typeof setup>>) => {
    const read = t.app.progress.simulationDays('ptce');
    if (!read.ok) throw new Error(JSON.stringify(read));
    return read.days;
  };

  it('is empty before any submission', async () => {
    const t = await setup();
    expect(await days(t)).toEqual({
      today: '2027-01-15',
      latestBeforeToday: null,
      submittedTodayAttemptId: null,
    });
  });

  it('gives the latest local day before today and the latest attempt submitted today', async () => {
    const t = await setup();
    simulateAt(t, NOW - 9 * DAY, 40);
    simulateAt(t, NOW - 3 * DAY, 40);
    expect(await days(t)).toMatchObject({
      latestBeforeToday: '2027-01-12',
      submittedTodayAttemptId: null,
    });
    simulateAt(t, TODAY_START + HOUR, 40);
    const latest = simulateAt(t, TODAY_START + 2 * HOUR, 40);
    expect(await days(t)).toEqual({
      today: '2027-01-15',
      latestBeforeToday: '2027-01-12',
      submittedTodayAttemptId: latest,
    });
  });

  it('follows local midnight and ignores abandoned attempts', async () => {
    const t = await setup();
    const late = simulateAt(t, TODAY_START - MINUTE, 40); // 23:59 yesterday
    t.clock.now = NOW;
    const started = t.app.sessions.startSimulation('ptce', 1);
    if (!started.ok) throw new Error('start');
    expect(t.app.sessions.abandon(started.attemptId).ok).toBe(true);
    expect(await days(t)).toMatchObject({
      latestBeforeToday: '2027-01-14',
      submittedTodayAttemptId: null,
    });
    // One hour east, 23:59 UTC is 00:59 on today's date: it was submitted today.
    t.zone.minutes = 60;
    expect(await days(t)).toMatchObject({
      latestBeforeToday: null,
      submittedTodayAttemptId: late,
    });
  });

  it('refuses an unknown exam and a clock that is not valid', async () => {
    const t = await setup();
    expect(t.app.progress.simulationDays('nope')).toMatchObject({ ok: false });
    t.clock.now = Number.NaN;
    expect(t.app.progress.simulationDays('ptce')).toMatchObject({
      error: { code: 'invalid_clock' },
    });
  });
});

/*
 * PROMPT 018 (step 1b): a loose regression guard only. The precise timing (medians and ranges) is in
 * `npm run bench` (bench/progress.bench.ts), outside `npm run check` and CI, because tight timing
 * assertions failed at random under load. 3,000 ms catches a real regression (an accidental
 * query per item, say), never ordinary machine load. PROMPT 023.1 raised it from 1,000 ms after a run
 * under load measured 1,044 ms (docs/TESTING.md).
 */
describe('performance guards (2g data: 20 simulations, 2,000 answers, 5,000 reviews)', () => {
  const GUARD_MS = 3000;

  it('builds the whole Progress data and the Leitner deck reads in under 3,000 ms each', async () => {
    const t = await setup();
    seedLargeProgressData(t);
    progressOf(t); // warms the code paths

    const [progress] = timeRuns(1, () => {
      const p = progressOf(t);
      expect(p.trend).toHaveLength(10);
      expect(p.questionsAnswered).toBe(20 * 90 + 2000);
    });
    expect(progress).toBeLessThan(GUARD_MS);

    const [leitner] = timeRuns(1, () => {
      const decks = t.app.flashcards.decks('ptce');
      const session = t.app.flashcards.buildSession('ptce', {
        kind: 'domain',
        domainId: 'medications',
      });
      expect(decks.ok && session.ok).toBe(true);
    });
    expect(leitner).toBeLessThan(GUARD_MS);
  });
});
