import { describe, expect, it } from '@jest/globals';

import {
  crossedMark,
  formatRemaining,
  secondsLeft,
  spokenRemaining,
  timerLevel,
} from '@/screens/exam/timerText';

const S = 1000;
const M = 60 * S;
const H = 60 * M;

describe('formatRemaining (3b)', () => {
  it('shows mm:ss under an hour and h:mm:ss from an hour', () => {
    expect(formatRemaining(62 * M + 14 * S)).toBe('1:02:14');
    expect(formatRemaining(H)).toBe('1:00:00');
    expect(formatRemaining(H - S)).toBe('59:59');
    expect(formatRemaining(110 * M)).toBe('1:50:00');
    expect(formatRemaining(10 * H + 5 * S)).toBe('10:00:05');
    expect(formatRemaining(5 * S)).toBe('00:05');
  });

  it('rounds up to the second, so 00:00 shows only when the time is up', () => {
    expect(secondsLeft(1)).toBe(1);
    expect(formatRemaining(1)).toBe('00:01');
    expect(formatRemaining(999)).toBe('00:01');
    expect(formatRemaining(0)).toBe('00:00');
  });

  it('never shows a negative or broken time', () => {
    expect(formatRemaining(-5 * M)).toBe('00:00');
    expect(formatRemaining(Number.NaN)).toBe('00:00');
  });

  it('speaks the time in words for screen readers', () => {
    expect(spokenRemaining(62 * M + 14 * S)).toBe('1 hour 2 minutes 14 seconds remaining');
    expect(spokenRemaining(61 * S)).toBe('1 minute 1 second remaining');
    expect(spokenRemaining(0)).toBe('0 minutes 0 seconds remaining');
  });
});

describe('timerLevel (3c)', () => {
  it('warns from 10 minutes and turns critical from 5', () => {
    expect(timerLevel(10 * M + S)).toBe('normal');
    expect(timerLevel(10 * M)).toBe('warning');
    expect(timerLevel(5 * M + S)).toBe('warning');
    expect(timerLevel(5 * M)).toBe('critical');
    expect(timerLevel(0)).toBe('critical');
  });
});

describe('crossedMark (3c announcements)', () => {
  it('reports 10, 5 and 1 minute only when passed while watching', () => {
    expect(crossedMark(10 * M + S, 10 * M)).toBe(10);
    expect(crossedMark(5 * M + S, 5 * M - S)).toBe(5);
    expect(crossedMark(M + S, M)).toBe(1);
    expect(crossedMark(10 * M, 10 * M - S)).toBeNull();
    expect(crossedMark(9 * M, 8 * M)).toBeNull();
    expect(crossedMark(2 * M, 1 * M + S)).toBeNull();
  });

  it('gives the lowest mark after several at once, and nothing at zero', () => {
    expect(crossedMark(20 * M, 3 * M)).toBe(5);
    expect(crossedMark(2 * M, 0)).toBeNull();
  });
});
