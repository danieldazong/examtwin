import { describe, expect, it } from '@jest/globals';

import {
  hashString,
  NOT_SEEN_WINDOW_DAYS,
  orderPracticeQuestions,
  pickQuestionOfTheDay,
  practiceTier,
  seededRandom,
  seededShuffle,
  type QuestionHistory,
} from '@/engine';

const NOW = 1_800_000_000_000;
const DAY = 86_400_000;
const ids = (n: number, prefix = 'Q') =>
  Array.from({ length: n }, (_, i) => `${prefix}-${String(i + 1).padStart(3, '0')}`);

describe('hashString and seededRandom', () => {
  it('gives the same hash on every run (FNV-1a, 32-bit)', () => {
    expect(hashString('')).toBe(0x811c9dc5);
    expect(hashString('a')).toBe(0xe40c292c);
    expect(hashString('ptce:2027-01-01')).toBe(hashString('ptce:2027-01-01'));
    expect(hashString('ptce:2027-01-01')).not.toBe(hashString('ptce:2027-01-02'));
  });

  it('repeats the same numbers for the same seed, in [0, 1)', () => {
    const a = seededRandom(42);
    const b = seededRandom(42);
    const first = Array.from({ length: 50 }, () => a());
    expect(Array.from({ length: 50 }, () => b())).toEqual(first);
    expect(first.every((x) => x >= 0 && x < 1)).toBe(true);
    const other = seededRandom(43);
    expect(Array.from({ length: 50 }, () => other())).not.toEqual(first);
  });

  it('shuffles to a permutation, the same one for the same seed, without changing the input', () => {
    const input = ids(30);
    const copy = [...input];
    const shuffled = seededShuffle(input, 7);
    expect(input).toEqual(copy);
    expect([...shuffled].sort()).toEqual(copy);
    expect(seededShuffle(input, 7)).toEqual(shuffled);
    expect(seededShuffle(input, 8)).not.toEqual(shuffled);
    expect(shuffled).not.toEqual(copy);
  });
});

describe('practiceTier', () => {
  const seen = (daysAgo: number, lastCorrect: boolean): QuestionHistory => ({
    lastSeenAt: NOW - daysAgo * DAY,
    lastCorrect,
  });

  it('never seen, or not seen for 7 days or more, comes first', () => {
    expect(practiceTier(undefined, NOW)).toBe('not_recent');
    expect(practiceTier(seen(NOT_SEEN_WINDOW_DAYS, true), NOW)).toBe('not_recent');
    expect(practiceTier(seen(NOT_SEEN_WINDOW_DAYS + 30, false), NOW)).toBe('not_recent');
  });

  it('seen within 7 days: last answered wrong, else the rest', () => {
    expect(practiceTier({ lastSeenAt: NOW - 7 * DAY + 1, lastCorrect: false }, NOW)).toBe(
      'last_wrong',
    );
    expect(practiceTier(seen(1, true), NOW)).toBe('rest');
    expect(practiceTier(seen(0, false), NOW)).toBe('last_wrong');
  });
});

describe('orderPracticeQuestions', () => {
  const candidates = ids(12);
  // Q-001..Q-004 seen yesterday and right; Q-005..Q-008 seen yesterday and wrong; the rest never.
  const history = new Map<string, QuestionHistory>([
    ...candidates
      .slice(0, 4)
      .map((id) => [id, { lastSeenAt: NOW - DAY, lastCorrect: true }] as const),
    ...candidates
      .slice(4, 8)
      .map((id) => [id, { lastSeenAt: NOW - DAY, lastCorrect: false }] as const),
  ]);

  it('orders not seen in 7 days, then last wrong, then the rest, with no repeats', () => {
    const order = orderPracticeQuestions([...candidates, ...candidates], history, NOW, 1234, 50);
    expect(order).toHaveLength(12);
    expect(new Set(order).size).toBe(12);
    expect([...order.slice(0, 4)].sort()).toEqual(candidates.slice(8, 12));
    expect([...order.slice(4, 8)].sort()).toEqual(candidates.slice(4, 8));
    expect([...order.slice(8, 12)].sort()).toEqual(candidates.slice(0, 4));
  });

  it('gives a fixed order for a fixed seed (the candidate order does not matter)', () => {
    const order = orderPracticeQuestions(candidates, history, NOW, 1234, 50);
    expect(order).toEqual([
      ...seededShuffle(candidates.slice(8, 12), 1234),
      ...seededShuffle(candidates.slice(4, 8), (1234 ^ 0x9e3779b9) >>> 0),
      ...seededShuffle(candidates.slice(0, 4), (1234 ^ 0x85ebca6b) >>> 0),
    ]);
    expect(orderPracticeQuestions([...candidates].reverse(), history, NOW, 1234, 50)).toEqual(
      order,
    );
    expect(orderPracticeQuestions(candidates, history, NOW, 99, 50)).not.toEqual(order);
  });

  it('takes at most the set size, from the front of the order', () => {
    const full = orderPracticeQuestions(candidates, history, NOW, 5, 50);
    expect(orderPracticeQuestions(candidates, history, NOW, 5, 5)).toEqual(full.slice(0, 5));
    expect(orderPracticeQuestions(candidates, history, NOW, 5, 0)).toEqual([]);
    expect(orderPracticeQuestions([], history, NOW, 5, 10)).toEqual([]);
  });
});

describe('pickQuestionOfTheDay', () => {
  const pool = ids(40);

  it('picks the same question for the same exam and date, whatever the pool order', () => {
    const picked = pickQuestionOfTheDay(pool, 'ptce', '2027-01-01');
    expect(picked).not.toBeNull();
    expect(pool).toContain(picked);
    expect(pickQuestionOfTheDay([...pool].reverse(), 'ptce', '2027-01-01')).toBe(picked);
    expect(picked).toBe(pool[hashString('ptce:2027-01-01') % pool.length]);
  });

  it('changes with the date (over a month, more than one question is picked)', () => {
    const picks = new Set(
      Array.from({ length: 31 }, (_, d) =>
        pickQuestionOfTheDay(pool, 'ptce', `2027-01-${String(d + 1).padStart(2, '0')}`),
      ),
    );
    expect(picks.size).toBeGreaterThan(10);
  });

  it('is null for an empty pool', () => {
    expect(pickQuestionOfTheDay([], 'ptce', '2027-01-01')).toBeNull();
  });
});
