import { describe, expect, it } from '@jest/globals';

import {
  averagePaceSeconds,
  examPaceSeconds,
  lastDays,
  MASTERY_MIN_ANSWERED,
  masteryOf,
  masteryWindowStart,
  PACE_SIMULATIONS,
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

describe('Avg pace (D58, PROMPT 018)', () => {
  const MIN = 60_000;
  const sim = (minutes: number, answered: number) => ({ timeUsedMs: minutes * MIN, answered });

  it('is null ("Not enough data") with no simulation, or none with answers', () => {
    expect(averagePaceSeconds([])).toBeNull();
    expect(averagePaceSeconds([sim(20, 0), sim(5, 0)])).toBeNull();
  });

  it('is total time used ÷ total answered, not an average of averages', () => {
    expect(averagePaceSeconds([sim(120, 90)])).toBe(80);
    // 10 min for 10 answers and 50 min for 90: 3,600 s ÷ 100 = 36 s (averages would give 46.7).
    expect(averagePaceSeconds([sim(10, 10), sim(50, 90)])).toBe(36);
  });

  it('uses only the last 3 simulations, oldest to newest in the input', () => {
    expect(PACE_SIMULATIONS).toBe(3);
    // The first (100 min for 10 answers) is left out: (30 + 60 + 90) min ÷ 270 = 40 s.
    expect(averagePaceSeconds([sim(100, 10), sim(30, 90), sim(60, 90), sim(90, 90)])).toBe(40);
  });

  it('skips simulations with 0 answered, so the 3 counted all have answers', () => {
    // The 0-answered one is skipped and the oldest takes its place: (30 + 60 + 90) ÷ 270 = 40 s.
    expect(averagePaceSeconds([sim(30, 90), sim(60, 90), sim(110, 0), sim(90, 90)])).toBe(40);
  });

  it('rounds to whole seconds, half up, with integer maths', () => {
    const ms = (timeUsedMs: number, answered: number) => ({ timeUsedMs, answered });
    expect(averagePaceSeconds([ms(1499, 1)])).toBe(1);
    expect(averagePaceSeconds([ms(1500, 1)])).toBe(2);
    expect(averagePaceSeconds([ms(2500, 1)])).toBe(3); // half up, not to even
    expect(averagePaceSeconds([ms(250, 1)])).toBe(0);
    expect(averagePaceSeconds([ms(5_000, 3)])).toBe(2); // 1.67
  });

  it("gives the exam's pace from its minutes and question count", () => {
    expect(examPaceSeconds(110, 90)).toBe(73); // 73.3
    expect(examPaceSeconds(90, 90)).toBe(60);
    expect(examPaceSeconds(1, 120)).toBe(1); // 0.5 rounds up
    expect(examPaceSeconds(1, 121)).toBe(0); // 0.496
  });
});
