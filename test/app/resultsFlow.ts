import { expect } from '@jest/globals';
import { ptceExamConfig } from '@exams/ptce/exam.config';

import type { AccessPolicy } from '@/data/services/accessPolicy';
import {
  createExamSessionService,
  type ExamAction,
  type ExamSessionService,
} from '@/data/services/examSessionService';

import { ptceDevBank } from '../data/fixtures';

/*
 * Seeds PTCE simulations straight into the app's database through the real session service
 * (faster than answering 90 questions on screen). Ids come from their own sequence, so they never
 * collide with the ones the app makes.
 */

const MINUTE = 60_000;
export const PTCE_BANK = ptceDevBank();
export const PTCE_FORM = PTCE_BANK.forms[0]!;
export const PTCE_QUESTIONS = new Map(PTCE_BANK.questions.map((q) => [q.id, q] as const));
export const SCORED_ITEMS = PTCE_FORM.items.filter((item) => !item.isPretest);

const allowAll: AccessPolicy = {
  canStartForm: () => ({ allowed: true }),
  canAccessSimulation: () => ({ allowed: true }),
};

export interface SeedClock {
  readonly read: () => number;
  readonly set: (value: number) => void;
}

type Db = Parameters<typeof createExamSessionService>[0]['db'];

export function seedingService(db: Db, clock: SeedClock): ExamSessionService {
  let next = 0;
  return createExamSessionService({
    db,
    clock: clock.read,
    newId: () => {
      next += 1;
      return `00000000-0000-4000-9000-${String(next).padStart(12, '0')}`;
    },
    getExamConfig: (examId) => (examId === ptceExamConfig.id ? ptceExamConfig : undefined),
    accessPolicy: allowAll,
  });
}

export interface SeedPlan {
  /** How many scored questions are answered correctly (the first ones in exam order). */
  readonly correct: number;
  /** The last positions left unanswered; every other question is answered. */
  readonly unanswered?: number;
  readonly flags?: readonly number[];
  /** Minutes from start to submit. */
  readonly minutes?: number;
  /** Leave it in progress instead of submitting. */
  readonly inProgress?: boolean;
}

/** Starts Simulation 1, answers it as planned and submits it; returns the attempt id. */
export function seedSimulation(
  service: ExamSessionService,
  clock: SeedClock,
  plan: SeedPlan,
): string {
  const started = service.startSimulation(ptceExamConfig.id, 1);
  if (!started.ok) throw new Error(`seed start failed: ${started.error.code}`);
  const id = started.attemptId;
  const skip = plan.unanswered ?? 0;
  const answerable = PTCE_FORM.items.slice(0, PTCE_FORM.items.length - skip);
  let scoredSeen = 0;
  const actions: ExamAction[] = [];
  for (const item of answerable) {
    const question = PTCE_QUESTIONS.get(item.questionId)!;
    const right = item.isPretest || scoredSeen < plan.correct;
    if (!item.isPretest) scoredSeen += 1;
    const optionIndex = right
      ? question.correct_index
      : (question.correct_index + 1) % question.options.length;
    actions.push({ type: 'select', position: item.position, optionIndex });
  }
  for (const position of plan.flags ?? []) actions.push({ type: 'flag', position, flagged: true });
  // One save for every answer and flag (as the question screen batches them, D37).
  expect(service.applyActions(id, actions).ok).toBe(true);
  clock.set(started.session.startedAt + (plan.minutes ?? 42) * MINUTE);
  if (plan.inProgress !== true) expect(service.submit(id).ok).toBe(true);
  clock.set(clock.read() + MINUTE);
  return id;
}
