import { describe, expect, it } from '@jest/globals';

import devFlashcards from '@exams/ptce/dev/dev-flashcards.json';
import devForm from '@exams/ptce/dev/dev-form-1.json';
import devQuestions from '@exams/ptce/dev/dev-questions.json';
import type { Question } from '@/config/schemas/question';
import { createAppData, type AppData } from '@/data/appData';
import { createDevContentService } from '@/data/devContent';
import { createFlashcardRepository } from '@/data/repositories/flashcardRepository';
import {
  createPracticeRepository,
  type PracticeSource,
} from '@/data/repositories/practiceRepository';
import type { AccessPolicy } from '@/data/services/accessPolicy';
import type { ProgressData } from '@/data/services/progressService';

import { seedingService, seedSimulation, type SeedClock } from '../app/resultsFlow';
import { offsetCalendar } from '../helpers/calendar';
import { getExamConfig, NOW } from './fixtures';
import { createTestDatabase, type TestDatabase } from './testDb';

/*
 * Progress data (PROMPT 017, step 2): the readiness trend, domain and subtopic mastery (D56), the
 * 7-day activity, the streak (D57) and the flashcard totals. All derived from stored activity.
 * NOW is 2027-01-15 08:00 UTC; with the calendar at offset 0, "today" is 2027-01-15.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const TODAY_START = Date.UTC(2027, 0, 15); // local midnight at offset 0
const REAL_BUNDLE = {
  ptce: { questions: devQuestions, forms: [devForm], flashcards: devFlashcards },
};
const QUESTIONS = devQuestions as Question[];
const inDomain = (domain: string) => QUESTIONS.filter((q) => q.domain === domain);
const MED = inDomain('medications');
const SAF = inDomain('patient_safety');

const freePolicy: AccessPolicy = {
  canStartForm: (_e, form) =>
    form.isFree ? { allowed: true } : { allowed: false, reason: 'premium_required' },
  canAccessSimulation: () => ({ allowed: true }),
};
const fullAccess: AccessPolicy = { ...freePolicy, flashcardsPerDomain: () => null };

interface Setup extends TestDatabase {
  readonly app: AppData;
  readonly clock: { now: number };
  readonly zone: { minutes: number };
}

async function setup(options: { policy?: AccessPolicy } = {}): Promise<Setup> {
  const test = await createTestDatabase();
  const clock = { now: NOW };
  const zone = { minutes: 0 };
  createDevContentService({
    db: test.db,
    clock: () => clock.now,
    getExamConfig,
    isDev: true,
    bundle: REAL_BUNDLE,
  }).load();
  let next = 0;
  const app = createAppData(test.db, {
    clock: () => clock.now,
    newId: () => {
      next += 1;
      return `00000000-0000-4000-8000-${String(next).padStart(12, '0')}`;
    },
    getExamConfig,
    calendar: offsetCalendar(zone),
    accessPolicy: options.policy ?? freePolicy,
  });
  return { ...test, app, clock, zone };
}

/** Ids of their own (b000), so they never collide with the app's or the seeding service's. */
function idsFrom(prefix: string) {
  let next = 0;
  return () => {
    next += 1;
    return `00000000-0000-4000-${prefix}-${String(next).padStart(12, '0')}`;
  };
}

function logger(t: Setup) {
  const answerId = idsFrom('b000');
  const reviewId = idsFrom('a000');
  const practice = createPracticeRepository({ db: t.db });
  const cards = createFlashcardRepository({ db: t.db });
  return {
    answer(
      question: Question,
      isCorrect: boolean,
      at: number,
      source: PracticeSource = 'practice',
    ) {
      const saved = practice.insert({
        id: answerId(),
        examId: 'ptce',
        questionId: question.id,
        selectedIndex: 0,
        isCorrect,
        answeredAt: at,
        source,
      });
      if (!saved.ok) throw new Error(JSON.stringify(saved));
    },
    review(at: number) {
      const saved = cards.insertReview({
        id: reviewId(),
        examId: 'ptce',
        cardId: 'PTCE-FC-MED-D001',
        rating: 'good',
        reviewedAt: at,
        source: 'deck',
      });
      if (!saved.ok) throw new Error(JSON.stringify(saved));
    },
  };
}

/** One seeding service per test database, so its attempt ids never repeat. */
const seeders = new WeakMap<
  Setup,
  { service: ReturnType<typeof seedingService>; clock: SeedClock }
>();

/** Submits Simulation 1 (as planned) so that it is submitted at `submitAt`. */
function simulateAt(t: Setup, submitAt: number, correct: number): string {
  let seeder = seeders.get(t);
  if (seeder === undefined) {
    const clock: SeedClock = {
      read: () => t.clock.now,
      set: (value: number) => {
        t.clock.now = value;
      },
    };
    seeder = { service: seedingService(t.db, clock), clock };
    seeders.set(t, seeder);
  }
  t.clock.now = submitAt - 42 * MINUTE;
  const id = seedSimulation(seeder.service, seeder.clock, { correct });
  t.clock.now = NOW;
  return id;
}

function progressOf(t: Setup): ProgressData {
  const read = t.app.progress.progress('ptce');
  if (!read.ok) throw new Error(JSON.stringify(read));
  return read.progress;
}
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

describe('performance (2g)', () => {
  it('builds the whole Progress data in under 300 ms with 20 simulations, 2,000 answers and 5,000 reviews', async () => {
    const t = await setup();
    for (let i = 0; i < 20; i += 1) simulateAt(t, NOW - (20 - i) * DAY, 40 + i);
    const log = logger(t);
    for (let i = 0; i < 2000; i += 1) {
      log.answer(QUESTIONS[i % QUESTIONS.length]!, i % 3 !== 0, NOW - (i % 40) * DAY - HOUR);
    }
    for (let i = 0; i < 5000; i += 1) log.review(NOW - (i % 60) * DAY - HOUR);

    progressOf(t); // the first read computes nothing new, but warms the code paths
    const runs: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      const start = performance.now();
      const p = progressOf(t);
      runs.push(performance.now() - start);
      expect(p.trend).toHaveLength(10);
      expect(p.questionsAnswered).toBe(20 * 90 + 2000);
    }
    const median = [...runs].sort((a, b) => a - b)[1]!;
    process.stdout.write(
      `Progress build (2g): ${runs.map((ms) => ms.toFixed(1)).join(' ms, ')} ms\n`,
    );
    expect(median).toBeLessThan(300);
  });
});
