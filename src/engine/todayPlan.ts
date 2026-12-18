import { addDays } from './leitner';

/*
 * Today's plan (PROMPT 018, F13, D59, provisional). Pure: the caller passes what is stored and the
 * local dates its calendar worked out (D29); nothing here reads a clock or stores anything. The
 * plan is derived again each time Home opens, so its ticks reset at local midnight by themselves.
 */

/** At most this many items. */
export const PLAN_MAX_ITEMS = 4;
/** "Take Simulation N" shows when none was submitted in this many local days, today included. */
export const PLAN_SIMULATION_GAP_DAYS = 7;
/** The same window once the exam is near (PLAN_SOON_DAYS or fewer days away). */
export const PLAN_SIMULATION_GAP_DAYS_SOON = 3;
/** The exam is "near" when it is this many days away or fewer (today counts as 0). */
export const PLAN_SOON_DAYS = 14;
/** Practice questions a day with full access; free users get the exam's free daily limit. */
export const PLAN_PRACTICE_FULL = 20;
/** The same once the exam is near. */
export const PLAN_PRACTICE_FULL_SOON = 30;
/** The due-card count shown is capped here, and this many reviews today also completes it. */
export const PLAN_REVIEW_CAP = 20;

/** The exam date as the plan reads it: none set, passed, or days away (0 = today). */
export type PlanExamDate =
  | { readonly kind: 'none' }
  | { readonly kind: 'past' }
  | { readonly kind: 'upcoming'; readonly days: number };

/** A domain with its mastery (D56) and its exam weight (scored questions in the config). */
export interface PlanDomain {
  readonly domainId: string;
  /** Whole percent, or null when there is not enough data. */
  readonly percent: number | null;
  readonly weight: number;
}

export interface PlanInput {
  /** Today's local date, YYYY-MM-DD. */
  readonly today: string;
  readonly examDate: PlanExamDate;
  readonly simulations: {
    /** The simulation in progress, or null. */
    readonly active: { readonly number: number; readonly attemptId: string } | null;
    /** Simulation numbers that can be started now (installed and allowed). */
    readonly startable: readonly number[];
    /** Simulation numbers with a submitted attempt. */
    readonly completed: ReadonlySet<number>;
    /** The local date of the latest submission before today, or null. */
    readonly latestBeforeToday: string | null;
    /** Whether a simulation was submitted today. */
    readonly submittedToday: boolean;
    /** The number of the simulation submitted today (the latest), when it is known. */
    readonly submittedTodayNumber: number | null;
  };
  /** Domains in config order. */
  readonly domains: readonly PlanDomain[];
  readonly practice: {
    /** The free daily limit, or null with full access. */
    readonly limit: number | null;
    /** Practice answers checked today (any domain; the Question of the Day is not counted). */
    readonly usedToday: number;
  };
  readonly cards: {
    /** Cards that were due at the start of today (before today's reviews). */
    readonly dueAtStart: number;
    /** How many of those have not been reviewed today. */
    readonly dueAtStartLeft: number;
    /** Reviews given today. */
    readonly reviewsToday: number;
  };
}

export type PlanItem =
  | {
      readonly kind: 'finish_simulation';
      readonly number: number;
      readonly attemptId: string;
      readonly done: false;
    }
  | { readonly kind: 'take_simulation'; readonly number: number; readonly done: boolean }
  | {
      readonly kind: 'practice';
      readonly domainId: string;
      readonly count: number;
      /** Questions still to answer today for this item (0 once done). */
      readonly remaining: number;
      readonly done: boolean;
    }
  | { readonly kind: 'review_cards'; readonly count: number; readonly done: boolean };

/** True when the exam is PLAN_SOON_DAYS or fewer days away (not when it has passed). */
export function examIsNear(examDate: PlanExamDate): boolean {
  return examDate.kind === 'upcoming' && examDate.days <= PLAN_SOON_DAYS;
}

/** The days in the simulation window: 7, or 3 when the exam is near. */
export function simulationGapDays(examDate: PlanExamDate): number {
  return examIsNear(examDate) ? PLAN_SIMULATION_GAP_DAYS_SOON : PLAN_SIMULATION_GAP_DAYS;
}

/** Lower first; for an equal value, the larger exam weight; then config order. */
function pickDomain(domains: readonly PlanDomain[], value: (d: PlanDomain) => number): string {
  let best = domains[0]!;
  for (const domain of domains.slice(1)) {
    const a = value(domain);
    const b = value(best);
    if (a < b || (a === b && domain.weight > best.weight)) best = domain;
  }
  return best.domainId;
}

/**
 * The focus domain: the weakest by D56 (lowest mastery among domains with enough data; ties go to
 * the larger exam weight, then config order). When no domain has enough data, the domain with the
 * largest exam weight (ties: config order). Null only for an exam without domains.
 */
export function focusDomain(domains: readonly PlanDomain[]): string | null {
  if (domains.length === 0) return null;
  const known = domains.filter((d) => d.percent !== null);
  return known.length > 0
    ? pickDomain(known, (d) => d.percent!)
    : pickDomain(domains, (d) => -d.weight);
}

/** The practice goal: the free daily limit, or 20 with full access (30 when the exam is near). */
export function practiceGoal(limit: number | null, examDate: PlanExamDate): number {
  if (limit !== null) return limit;
  return examIsNear(examDate) ? PLAN_PRACTICE_FULL_SOON : PLAN_PRACTICE_FULL;
}

function simulationItem(input: PlanInput): PlanItem | null {
  const sims = input.simulations;
  if (sims.active !== null) {
    return {
      kind: 'finish_simulation',
      number: sims.active.number,
      attemptId: sims.active.attemptId,
      done: false,
    };
  }
  if (sims.startable.length === 0) return null;
  // The window is judged as it stood at the start of today, so a submission today ticks it.
  const windowStart = addDays(input.today, -(simulationGapDays(input.examDate) - 1));
  if (sims.latestBeforeToday !== null && sims.latestBeforeToday >= windowStart) return null;
  const startable = [...sims.startable].sort((a, b) => a - b);
  const next = startable.find((n) => !sims.completed.has(n)) ?? startable[0]!;
  return {
    kind: 'take_simulation',
    number: sims.submittedToday ? (sims.submittedTodayNumber ?? next) : next,
    done: sims.submittedToday,
  };
}

function practiceItem(input: PlanInput): PlanItem | null {
  const domainId = focusDomain(input.domains);
  if (domainId === null) return null;
  const count = practiceGoal(input.practice.limit, input.examDate);
  const remaining = Math.max(0, count - input.practice.usedToday);
  return { kind: 'practice', domainId, count, remaining, done: remaining === 0 };
}

function reviewItem(input: PlanInput): PlanItem | null {
  const { dueAtStart, dueAtStartLeft, reviewsToday } = input.cards;
  if (dueAtStart === 0) return null;
  return {
    kind: 'review_cards',
    count: Math.min(dueAtStart, PLAN_REVIEW_CAP),
    done: dueAtStartLeft === 0 || reviewsToday >= PLAN_REVIEW_CAP,
  };
}

/** Today's items, in order, only those that apply: at most PLAN_MAX_ITEMS. */
export function todayPlan(input: PlanInput): PlanItem[] {
  return [simulationItem(input), practiceItem(input), reviewItem(input)]
    .filter((item): item is PlanItem => item !== null)
    .slice(0, PLAN_MAX_ITEMS);
}
