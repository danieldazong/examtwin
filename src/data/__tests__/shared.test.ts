import { describe, expect, it } from '@jest/globals';

import { chunk, failure, isEpochMs, isIsoCalendarDate, parseJson } from '../repositories/shared';

describe('repository helpers', () => {
  it('checks calendar dates, including leap years', () => {
    expect(isIsoCalendarDate('2024-02-29')).toBe(true);
    expect(isIsoCalendarDate('2023-02-29')).toBe(false);
    expect(isIsoCalendarDate('2100-02-29')).toBe(false);
    expect(isIsoCalendarDate('2000-02-29')).toBe(true);
    expect(isIsoCalendarDate('2023-11-31')).toBe(false);
    expect(isIsoCalendarDate('2023-12-31')).toBe(true);
  });

  it('checks epoch milliseconds', () => {
    expect(isEpochMs(0)).toBe(true);
    expect(isEpochMs(1.5)).toBe(false);
    expect(isEpochMs(-1)).toBe(false);
    expect(isEpochMs('1')).toBe(false);
    expect(isEpochMs(Number.MAX_SAFE_INTEGER + 1)).toBe(false);
  });

  it('splits lists into chunks', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 2)).toEqual([]);
  });

  it('parses JSON without throwing', () => {
    expect(parseJson('[1]')).toEqual({ ok: true, value: [1] });
    expect(parseJson('{')).toEqual({ ok: false });
  });

  it('builds failures with and without problems', () => {
    expect(failure('x', 'm')).toEqual({ ok: false, error: { code: 'x', message: 'm' } });
    expect(failure('x', 'm', ['p'])).toEqual({
      ok: false,
      error: { code: 'x', message: 'm', problems: ['p'] },
    });
  });
});
