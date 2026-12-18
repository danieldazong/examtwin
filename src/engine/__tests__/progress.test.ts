import { describe, expect, it } from '@jest/globals';

import {
  lastDays,
  MASTERY_MIN_ANSWERED,
  masteryOf,
  masteryWindowStart,
  streakDays,
} from '../progress';

/* Progress rules (PROMPT 017): mastery (D56), the last days and the streak (D57). */

describe('masteryOf (D56)', () => {
  it('is "not enough data" (null) below 5 answers, and a whole percent from 5', () => {
    expect(MASTERY_MIN_ANSWERED).toBe(5);
    expect(masteryOf(0, 0)).toEqual({ correct: 0, answered: 0, percent: null });
    expect(masteryOf(4, 4)).toEqual({ correct: 4, answered: 4, percent: null });
    expect(masteryOf(4, 5)).toEqual({ correct: 4, answered: 5, percent: 80 });
    expect(masteryOf(0, 5).percent).toBe(0);
    expect(masteryOf(5, 5).percent).toBe(100);
  });

  it('rounds half up with integer maths', () => {
    expect(masteryOf(1, 8).percent).toBe(13); // 12.5
    expect(masteryOf(2, 3 * 3).percent).toBe(22); // 22.2
    expect(masteryOf(2, 6).percent).toBe(33); // 33.3
    expect(masteryOf(5, 6).percent).toBe(83); // 83.3
  });
});

describe('lastDays and the mastery window', () => {
  it('lists the days ending today, oldest first, across a month and a year end', () => {
    expect(lastDays('2027-01-02', 3)).toEqual(['2026-12-31', '2027-01-01', '2027-01-02']);
    expect(lastDays('2027-03-01', 2)).toEqual(['2027-02-28', '2027-03-01']);
  });

  it('starts the 30-day window 29 days before today', () => {
    expect(masteryWindowStart('2027-01-15')).toBe('2026-12-17');
  });
});

describe('streakDays (D57)', () => {
  const days = (...list: string[]) => new Set(list);
  const today = '2027-01-15';

  it('is 0 with no activity, and 0 when the last active day was before yesterday', () => {
    expect(streakDays(days(), today)).toBe(0);
    expect(streakDays(days('2027-01-13', '2027-01-12'), today)).toBe(0);
  });

  it('is 1 for activity today only, or yesterday only', () => {
    expect(streakDays(days(today), today)).toBe(1);
    expect(streakDays(days('2027-01-14'), today)).toBe(1);
  });

  it('counts a run ending today, and a run ending yesterday', () => {
    expect(streakDays(days('2027-01-13', '2027-01-14', today), today)).toBe(3);
    expect(streakDays(days('2027-01-12', '2027-01-13', '2027-01-14'), today)).toBe(3);
  });

  it('stops at a missed day', () => {
    expect(streakDays(days('2027-01-11', '2027-01-12', '2027-01-14', today), today)).toBe(2);
  });

  it('runs across a month and a year end', () => {
    expect(streakDays(days('2026-12-30', '2026-12-31', '2027-01-01'), '2027-01-01')).toBe(3);
  });
});
