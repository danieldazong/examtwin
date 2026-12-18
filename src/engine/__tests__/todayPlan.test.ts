import { describe, expect, it } from '@jest/globals';

import {
  focusDomain,
  PLAN_MAX_ITEMS,
  practiceGoal,
  todayPlan,
  type PlanDomain,
  type PlanInput,
} from '../todayPlan';

/* Today's plan (PROMPT 018, F13, D59): each item's show and done rules, the order and the goal. */

const TODAY = '2027-01-15';
const DOMAINS: readonly PlanDomain[] = [
  { domainId: 'alpha', percent: null, weight: 28 },
  { domainId: 'beta', percent: null, weight: 19 },
  { domainId: 'gamma', percent: null, weight: 18 },
  { domainId: 'delta', percent: null, weight: 15 },
];

function input(change: Partial<PlanInput> = {}): PlanInput {
  return {
    today: TODAY,
    examDate: { kind: 'none' },
    simulations: {
      active: null,
      startable: [1],
      completed: new Set(),
      latestBeforeToday: null,
      submittedToday: false,
      submittedTodayNumber: null,
    },
    domains: DOMAINS,
    practice: { limit: 10, usedToday: 0 },
    cards: { dueAtStart: 0, dueAtStartLeft: 0, reviewsToday: 0 },
    ...change,
  };
}
const sims = (change: Partial<PlanInput['simulations']>) =>
  input({ simulations: { ...input().simulations, ...change } });
const kinds = (plan: PlanInput) => todayPlan(plan).map((item) => item.kind);
const itemOf = <K extends string>(plan: PlanInput, kind: K) =>
  todayPlan(plan).find((item) => item.kind === kind);

describe('the order and the cap', () => {
  it('lists finish or take, then practice, then flashcards, only those that apply', () => {
    const all = sims({ active: { number: 2, attemptId: 'a' } });
    expect(kinds({ ...all, cards: { dueAtStart: 3, dueAtStartLeft: 3, reviewsToday: 0 } })).toEqual(
      ['finish_simulation', 'practice', 'review_cards'],
    );
    expect(kinds(input())).toEqual(['take_simulation', 'practice']);
    expect(kinds(sims({ startable: [] }))).toEqual(['practice']);
    expect(todayPlan(input()).length).toBeLessThanOrEqual(PLAN_MAX_ITEMS);
  });
});

describe('Finish Simulation N', () => {
  it('shows while a simulation is in progress, never done, and replaces Take', () => {
    const plan = sims({ active: { number: 3, attemptId: 'abc' }, latestBeforeToday: null });
    expect(itemOf(plan, 'finish_simulation')).toEqual({
      kind: 'finish_simulation',
      number: 3,
      attemptId: 'abc',
      done: false,
    });
    expect(itemOf(plan, 'take_simulation')).toBeUndefined();
  });
});

describe('Take Simulation N', () => {
  it('shows when none was submitted in the last 7 local days (today included)', () => {
    // 2027-01-09 is 6 days before today: inside the 7-day window.
    expect(itemOf(sims({ latestBeforeToday: '2027-01-09' }), 'take_simulation')).toBeUndefined();
    // 2027-01-08 is 7 days before: outside it.
    expect(itemOf(sims({ latestBeforeToday: '2027-01-08' }), 'take_simulation')).toMatchObject({
      number: 1,
      done: false,
    });
    expect(itemOf(sims({ latestBeforeToday: null }), 'take_simulation')).toBeDefined();
  });

  it('uses 3 days when the exam is 14 days away or fewer', () => {
    const near = (days: number, latest: string) =>
      itemOf(
        {
          ...sims({ latestBeforeToday: latest }),
          examDate: { kind: 'upcoming', days },
        },
        'take_simulation',
      );
    expect(near(14, '2027-01-13')).toBeUndefined(); // 2 days before: inside 3
    expect(near(14, '2027-01-12')).toBeDefined(); // 3 days before: outside 3
    expect(near(0, '2027-01-12')).toBeDefined(); // the exam is today
    expect(near(15, '2027-01-12')).toBeUndefined(); // 15 days away: still 7
    // A passed date is not "near": 7 days.
    expect(
      itemOf(
        { ...sims({ latestBeforeToday: '2027-01-12' }), examDate: { kind: 'past' } },
        'take_simulation',
      ),
    ).toBeUndefined();
  });

  it('is hidden when nothing can be started', () => {
    expect(itemOf(sims({ startable: [] }), 'take_simulation')).toBeUndefined();
  });

  it('takes the lowest startable simulation not completed, otherwise the lowest startable', () => {
    expect(
      itemOf(sims({ startable: [3, 1, 2], completed: new Set([1]) }), 'take_simulation'),
    ).toMatchObject({ number: 2 });
    expect(
      itemOf(sims({ startable: [2, 1], completed: new Set([1, 2]) }), 'take_simulation'),
    ).toMatchObject({ number: 1 });
    // A completed simulation that is no longer startable is not offered.
    expect(
      itemOf(sims({ startable: [2], completed: new Set([1]) }), 'take_simulation'),
    ).toMatchObject({ number: 2 });
  });

  it('is done when a simulation was submitted today, naming that simulation', () => {
    const done = sims({
      startable: [1, 2],
      completed: new Set([1]),
      submittedToday: true,
      submittedTodayNumber: 1,
    });
    expect(itemOf(done, 'take_simulation')).toEqual({
      kind: 'take_simulation',
      number: 1,
      done: true,
    });
    // Its number unknown (form removed): the next one is named, still done.
    expect(
      itemOf(
        sims({ startable: [1, 2], completed: new Set([1]), submittedToday: true }),
        'take_simulation',
      ),
    ).toMatchObject({ number: 2, done: true });
  });
});

describe('Practice N questions in {domain}', () => {
  it('focuses on the weakest domain with enough data', () => {
    const domains = DOMAINS.map((d, i) => ({ ...d, percent: [70, 40, null, 55][i]! }));
    expect(focusDomain(domains)).toBe('beta');
    expect(itemOf(input({ domains }), 'practice')).toMatchObject({ domainId: 'beta' });
  });

  it('breaks a tie by the larger exam weight, then config order', () => {
    const tie = DOMAINS.map((d, i) => ({ ...d, percent: [60, 40, 40, null][i]! }));
    expect(focusDomain(tie)).toBe('beta'); // weight 19 over 18
    const same = DOMAINS.map((d, i) => ({ ...d, weight: 10, percent: [50, 40, 40, null][i]! }));
    expect(focusDomain(same)).toBe('beta'); // config order
  });

  it('falls back to the largest exam weight when no domain has enough data', () => {
    expect(focusDomain(DOMAINS)).toBe('alpha');
    const reordered = [DOMAINS[3]!, DOMAINS[1]!, DOMAINS[0]!];
    expect(focusDomain(reordered)).toBe('alpha');
    expect(focusDomain([])).toBeNull();
  });

  it('asks free users for the free daily limit, full access for 20, or 30 near the exam', () => {
    expect(practiceGoal(10, { kind: 'none' })).toBe(10);
    expect(practiceGoal(10, { kind: 'upcoming', days: 3 })).toBe(10);
    expect(practiceGoal(null, { kind: 'none' })).toBe(20);
    expect(practiceGoal(null, { kind: 'past' })).toBe(20);
    expect(practiceGoal(null, { kind: 'upcoming', days: 15 })).toBe(20);
    expect(practiceGoal(null, { kind: 'upcoming', days: 14 })).toBe(30);
    expect(itemOf(input({ practice: { limit: null, usedToday: 0 } }), 'practice')).toMatchObject({
      count: 20,
      remaining: 20,
      done: false,
    });
  });

  it('is done once N practice answers were checked today', () => {
    expect(itemOf(input({ practice: { limit: 10, usedToday: 9 } }), 'practice')).toMatchObject({
      remaining: 1,
      done: false,
    });
    expect(itemOf(input({ practice: { limit: 10, usedToday: 10 } }), 'practice')).toMatchObject({
      remaining: 0,
      done: true,
    });
    expect(itemOf(input({ practice: { limit: null, usedToday: 25 } }), 'practice')).toMatchObject({
      count: 20,
      done: true,
    });
  });
});

describe('Review your due flashcards (x)', () => {
  const cards = (dueAtStart: number, dueAtStartLeft: number, reviewsToday: number) =>
    itemOf(input({ cards: { dueAtStart, dueAtStartLeft, reviewsToday } }), 'review_cards');

  it('is hidden when no card was due at the start of today', () => {
    expect(cards(0, 0, 0)).toBeUndefined();
    expect(cards(0, 0, 12)).toBeUndefined();
  });

  it('shows the due count, capped at 20', () => {
    expect(cards(7, 7, 0)).toEqual({ kind: 'review_cards', count: 7, done: false });
    expect(cards(45, 45, 0)).toMatchObject({ count: 20 });
  });

  it('is done when every card due at the start of today was reviewed, or after 20 reviews', () => {
    expect(cards(7, 1, 6)).toMatchObject({ done: false });
    expect(cards(7, 0, 7)).toMatchObject({ done: true });
    expect(cards(45, 26, 19)).toMatchObject({ done: false });
    expect(cards(45, 25, 20)).toMatchObject({ done: true });
  });
});
