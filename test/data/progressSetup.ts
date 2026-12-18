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
 * Shared setup for the Progress data tests and `npm run bench` (PROMPT 018, step 1).
 * NOW is 2027-01-15 08:00 UTC; with the calendar at offset 0, "today" is 2027-01-15.
 */

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
export const TODAY_START = Date.UTC(2027, 0, 15); // local midnight at offset 0
export const REAL_BUNDLE = {
  ptce: { questions: devQuestions, forms: [devForm], flashcards: devFlashcards },
};
export const QUESTIONS = devQuestions as Question[];
export const inDomain = (domain: string) => QUESTIONS.filter((q) => q.domain === domain);
export const MED = inDomain('medications');
export const SAF = inDomain('patient_safety');

export const freePolicy: AccessPolicy = {
  canStartForm: (_e, form) =>
    form.isFree ? { allowed: true } : { allowed: false, reason: 'premium_required' },
  canAccessSimulation: () => ({ allowed: true }),
};
export const fullAccess: AccessPolicy = { ...freePolicy, flashcardsPerDomain: () => null };

export interface Setup extends TestDatabase {
  readonly app: AppData;
  readonly clock: { now: number };
  readonly zone: { minutes: number };
}

export async function setup(options: { policy?: AccessPolicy } = {}): Promise<Setup> {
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
export function idsFrom(prefix: string) {
  let next = 0;
  return () => {
    next += 1;
    return `00000000-0000-4000-${prefix}-${String(next).padStart(12, '0')}`;
  };
}

export function logger(t: Setup) {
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
export function simulateAt(
  t: Setup,
  submitAt: number,
  correct: number,
  plan: {
    readonly minutes?: number;
    readonly unanswered?: number;
    readonly flags?: readonly number[];
  } = {},
): string {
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
  const minutes = plan.minutes ?? 42;
  t.clock.now = submitAt - minutes * MINUTE;
  const id = seedSimulation(seeder.service, seeder.clock, { correct, ...plan, minutes });
  t.clock.now = NOW;
  return id;
}

export function progressOf(t: Setup): ProgressData {
  const read = t.app.progress.progress('ptce');
  if (!read.ok) throw new Error(JSON.stringify(read));
  return read.progress;
}

/**
 * The large data set of the Progress performance guard and `npm run bench` (PROMPT 017 2g):
 * 20 submitted simulations, 2,000 practice answers and 5,000 flashcard reviews.
 */
export function seedLargeProgressData(t: Setup): void {
  for (let i = 0; i < 20; i += 1) simulateAt(t, NOW - (20 - i) * DAY, 40 + i);
  const log = logger(t);
  for (let i = 0; i < 2000; i += 1) {
    log.answer(QUESTIONS[i % QUESTIONS.length]!, i % 3 !== 0, NOW - (i % 40) * DAY - HOUR);
  }
  for (let i = 0; i < 5000; i += 1) log.review(NOW - (i % 60) * DAY - HOUR);
}

/** Wall time of each run of `work`, in ms. */
export function timeRuns(runs: number, work: () => void): number[] {
  const times: number[] = [];
  for (let i = 0; i < runs; i += 1) {
    const start = performance.now();
    work();
    times.push(performance.now() - start);
  }
  return times;
}

export const median = (times: readonly number[]): number => {
  const sorted = [...times].sort((x, y) => x - y);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

export { NOW };
