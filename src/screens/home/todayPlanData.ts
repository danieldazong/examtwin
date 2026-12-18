import type { Services } from '@/bootstrap/services';
import type { ExamConfig } from '@/config/schemas/examConfig';
import type { QuestionOfTheDay } from '@/data/services/practiceService';
import type { DomainMastery } from '@/data/services/progressService';
import { todayPlan, type PlanExamDate, type PlanItem } from '@/engine';
import { daysUntil } from '@/lib/dates';
import { appStrings } from '@/strings';

import { DEFAULT_SET_SIZE, PRACTICE_SET_SIZES, sessionHref } from '../practice/practiceData';
import { domainName } from '../results/resultsData';
import type { SimulationRowInputs } from '../simulationRows';

/*
 * Home's Today's plan card (PROMPT 018, F13, D59, provisional). Derived each time Home opens from
 * what is already stored; nothing is saved, so the ticks reset at local midnight by themselves.
 */

const t = appStrings.home.plan;

export interface TodayPlan {
  readonly items: readonly PlanItem[];
  /** How many items are done. */
  readonly done: number;
  readonly examDate: PlanExamDate;
  /** Today's Question of the Day is there and not answered yet (a line points to it). */
  readonly qotdWaiting: boolean;
}

type PlanServices = Pick<Services, 'progress' | 'practice' | 'flashcards'>;

/** The exam date as the plan reads it, by the local calendar (as the Home countdown). */
export function planExamDate(examDate: string | null, now: number): PlanExamDate {
  if (examDate === null) return { kind: 'none' };
  const days = daysUntil(examDate, now);
  if (days === null) return { kind: 'none' };
  return days < 0 ? { kind: 'past' } : { kind: 'upcoming', days };
}

/** Simulation numbers that can be started now: installed and allowed by the access policy. */
function startableNumbers(inputs: SimulationRowInputs): number[] {
  const numbers: number[] = [];
  for (let n = 1; n <= inputs.exam.simulationsCount; n += 1) {
    if (inputs.installed.has(n) && inputs.access(n).allowed) numbers.push(n);
  }
  return numbers;
}

/**
 * Reads the plan, or null when one of its reads fails (then the card is hidden and Home still
 * shows). `domains` is Home's mastery read (null when it failed).
 */
export function loadTodayPlan(
  services: PlanServices,
  context: {
    readonly exam: ExamConfig;
    readonly inputs: SimulationRowInputs;
    readonly domains: readonly DomainMastery[] | null;
    readonly qotd: QuestionOfTheDay | null;
    readonly examDate: string | null;
    readonly now: number;
  },
): TodayPlan | null {
  const { exam, inputs, domains } = context;
  if (domains === null) return null;
  const days = services.progress.simulationDays(exam.id);
  if (!days.ok) return null;
  const usage = services.practice.dailyUsage(exam.id);
  if (!usage.ok) return null;
  const cards = services.flashcards.dueToday(exam.id);
  if (!cards.ok) return null;
  const { submittedTodayAttemptId } = days.days;
  let submittedTodayNumber: number | null = null;
  for (const [number, completed] of inputs.completed) {
    if (completed.attemptId === submittedTodayAttemptId) submittedTodayNumber = number;
  }
  const weights = new Map(exam.domains.map((d) => [d.id, d.scored] as const));
  const examDate = planExamDate(context.examDate, context.now);
  const items = todayPlan({
    today: days.days.today,
    examDate,
    simulations: {
      active:
        inputs.active === null
          ? null
          : { number: inputs.active.number, attemptId: inputs.active.attemptId },
      startable: startableNumbers(inputs),
      completed: new Set(inputs.completed.keys()),
      latestBeforeToday: days.days.latestBeforeToday,
      submittedToday: submittedTodayAttemptId !== null,
      submittedTodayNumber,
    },
    domains: domains.map((d) => ({
      domainId: d.domainId,
      percent: d.percent,
      weight: weights.get(d.domainId) ?? 0,
    })),
    practice: { limit: usage.usage.limit, usedToday: usage.usage.used },
    cards: cards.due,
  });
  return {
    items,
    done: items.filter((item) => item.done).length,
    examDate,
    qotdWaiting: context.qotd !== null && context.qotd.answer === null,
  };
}

/** An item's text. */
export function planItemText(exam: ExamConfig, item: PlanItem): string {
  switch (item.kind) {
    case 'finish_simulation':
      return t.finish(item.number);
    case 'take_simulation':
      return t.take(item.number);
    case 'practice':
      return t.practice(item.count, domainName(exam, item.domainId));
    case 'review_cards':
      return t.review(item.count);
  }
}

/**
 * The practice set an item opens: the smallest offered size that covers what is left today (up to
 * the largest size), or the default size once it is done.
 */
export function planSetSize(remaining: number): number {
  if (remaining <= 0) return DEFAULT_SET_SIZE;
  const largest = PRACTICE_SET_SIZES[PRACTICE_SET_SIZES.length - 1]!;
  return PRACTICE_SET_SIZES.find((size) => size >= Math.min(remaining, largest)) ?? largest;
}

/** Where an item leads. */
export function planItemHref(item: PlanItem): string {
  switch (item.kind) {
    case 'finish_simulation':
      return `/exam/${item.attemptId}`;
    case 'take_simulation':
      return `/simulation/${item.number}`;
    case 'practice':
      return sessionHref({
        scope: { kind: 'domain', domainId: item.domainId },
        size: planSetSize(item.remaining),
        source: 'domain',
      });
    case 'review_cards':
      return '/flashcards';
  }
}
