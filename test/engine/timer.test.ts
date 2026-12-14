import { describe, expect, it } from '@jest/globals';

import {
  abandon,
  DEFAULT_TIME_WARNING_MINUTES,
  isExpired,
  remainingMs,
  shouldAutoSubmit,
  startSession,
  submit,
  timeWarning,
} from '@/engine';

import { buildValidForm, ENGINE_EXAMS, sessionOf } from '../helpers/examBuilders';

const START = 1_800_000_000_000;
const MINUTE = 60_000;

describe.each(ENGINE_EXAMS)('timer helpers (%s)', (_name, exam) => {
  const { form, questionsById } = buildValidForm(exam);
  const session = sessionOf(startSession({ form, examConfig: exam, questionsById, now: START }));

  it('remainingMs counts down from endsAt and is never negative', () => {
    expect(remainingMs(session, START)).toBe(exam.minutes * MINUTE);
    expect(remainingMs(session, session.endsAt - 1)).toBe(1);
    expect(remainingMs(session, session.endsAt)).toBe(0);
    expect(remainingMs(session, session.endsAt + 10 * MINUTE)).toBe(0);
  });

  it('isExpired is false 1 ms before endsAt and true exactly at endsAt', () => {
    expect(isExpired(session, session.endsAt - 1)).toBe(false);
    expect(isExpired(session, session.endsAt)).toBe(true);
    expect(isExpired(session, session.endsAt + 1)).toBe(true);
  });

  it('shouldAutoSubmit only for an in-progress session at or after endsAt', () => {
    expect(shouldAutoSubmit(session, session.endsAt - 1)).toBe(false);
    expect(shouldAutoSubmit(session, session.endsAt)).toBe(true);
    const submitted = sessionOf(submit(session, START + 1));
    expect(shouldAutoSubmit(submitted, submitted.endsAt + 1)).toBe(false);
  });

  it('shouldAutoSubmit is false for an abandoned session, even after endsAt', () => {
    const abandoned = sessionOf(abandon(session, START + 1));
    expect(shouldAutoSubmit(abandoned, abandoned.endsAt)).toBe(false);
    expect(shouldAutoSubmit(abandoned, abandoned.endsAt + 1)).toBe(false);
  });
});

describe('timeWarning', () => {
  it('uses 10 and 1 minutes by default', () => {
    expect(DEFAULT_TIME_WARNING_MINUTES).toEqual([10, 1]);
  });

  it('gives no warning above 10 minutes', () => {
    expect(timeWarning(10 * MINUTE + 1)).toBeNull();
    expect(timeWarning(60 * MINUTE)).toBeNull();
  });

  it('warns 10 from exactly 10:00 until just above 1:00', () => {
    expect(timeWarning(10 * MINUTE)).toBe(10);
    expect(timeWarning(5 * MINUTE)).toBe(10);
    expect(timeWarning(MINUTE + 1)).toBe(10);
  });

  it('warns 1 from exactly 1:00 down to 0', () => {
    expect(timeWarning(MINUTE)).toBe(1);
    expect(timeWarning(30_000)).toBe(1);
    expect(timeWarning(0)).toBe(1);
  });

  it('accepts custom thresholds in any order and ignores invalid ones', () => {
    expect(timeWarning(4 * MINUTE, [2, 5])).toBe(5);
    expect(timeWarning(2 * MINUTE, [5, 2])).toBe(2);
    expect(timeWarning(4 * MINUTE, [0, -3, Number.NaN])).toBeNull();
    expect(timeWarning(4 * MINUTE, [])).toBeNull();
  });
});
