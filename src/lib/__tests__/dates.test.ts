import { describe, expect, it } from '@jest/globals';

import { systemClock } from '../clock';
import {
  daysBetween,
  deviceCalendar,
  localDayBounds,
  daysUntil,
  isBeforeToday,
  isoDateOfLocalDate,
  localDateFromIso,
  localIsoDate,
  parseIsoDate,
} from '../dates';

/** An instant at a given local wall-clock time, whatever the machine's time zone. */
const local = (y: number, m: number, d: number, h = 12, min = 0, s = 0) =>
  new Date(y, m - 1, d, h, min, s).getTime();

describe('systemClock', () => {
  it('returns the current time in milliseconds', () => {
    const before = new Date(2020, 0, 1).getTime();
    expect(systemClock()).toBeGreaterThan(before);
    expect(Number.isInteger(systemClock())).toBe(true);
  });
});

describe('local calendar dates', () => {
  it('parses real dates and rejects impossible or malformed ones', () => {
    expect(parseIsoDate('2027-01-03')).toEqual({ year: 2027, month: 1, day: 3 });
    expect(parseIsoDate('2028-02-29')).not.toBeNull();
    expect(parseIsoDate('2027-02-29')).toBeNull();
    expect(parseIsoDate('2027-13-01')).toBeNull();
    expect(parseIsoDate('2027-1-3')).toBeNull();
    expect(parseIsoDate('')).toBeNull();
  });

  it('uses the local date, not the UTC date', () => {
    expect(localIsoDate(local(2026, 12, 15, 0, 0, 1))).toBe('2026-12-15');
    expect(localIsoDate(local(2026, 12, 15, 23, 59, 59))).toBe('2026-12-15');
    expect(isoDateOfLocalDate(new Date(2027, 0, 3, 18))).toBe('2027-01-03');
    expect(localDateFromIso('2027-01-03')?.getTime()).toBe(local(2027, 1, 3, 0));
    expect(localDateFromIso('nope')).toBeNull();
  });

  it('counts calendar days, including across months, years and DST changes', () => {
    expect(daysBetween('2026-12-15', '2027-01-07')).toBe(23);
    expect(daysBetween('2027-03-01', '2027-04-01')).toBe(31);
    expect(daysBetween('2027-10-20', '2027-11-10')).toBe(21);
    expect(daysBetween('2027-01-07', '2026-12-15')).toBe(-23);
    expect(daysBetween('bad', '2027-01-01')).toBeNull();
  });

  it('counts days until a date from the clock, changing exactly at local midnight', () => {
    const justBeforeMidnight = local(2026, 12, 15, 23, 59, 59);
    const justAfterMidnight = local(2026, 12, 16, 0, 0, 0);
    expect(daysUntil('2026-12-16', justBeforeMidnight)).toBe(1);
    expect(daysUntil('2026-12-16', justAfterMidnight)).toBe(0);
    expect(daysUntil('2027-01-07', local(2026, 12, 15))).toBe(23);
  });

  it('treats dates before today, and invalid dates, as before today', () => {
    const now = local(2026, 12, 15, 23, 59, 59);
    expect(isBeforeToday('2026-12-14', now)).toBe(true);
    expect(isBeforeToday('2026-12-15', now)).toBe(false);
    expect(isBeforeToday('2026-12-16', now)).toBe(false);
    expect(isBeforeToday('2026-12-15', local(2026, 12, 16, 0, 0, 0))).toBe(true);
    expect(isBeforeToday('2026-02-30', now)).toBe(true);
  });
});

describe('localDayBounds and deviceCalendar (PROMPT 015)', () => {
  it('returns local midnight at the start and the next local midnight at the end', () => {
    const noon = local(2027, 3, 10);
    expect(localDayBounds(noon)).toEqual({
      start: local(2027, 3, 10, 0),
      end: local(2027, 3, 11, 0),
    });
    // Midnight belongs to the day it starts; one millisecond earlier to the day before.
    expect(localDayBounds(local(2027, 3, 11, 0)).start).toBe(local(2027, 3, 11, 0));
    expect(localDayBounds(local(2027, 3, 11, 0) - 1).end).toBe(local(2027, 3, 11, 0));
    // Month and year ends roll over.
    expect(localDayBounds(local(2027, 12, 31, 23, 59)).end).toBe(local(2028, 1, 1, 0));
  });

  it('the device calendar uses the same local day for the date and the bounds', () => {
    const at = local(2027, 7, 4, 23, 30);
    expect(deviceCalendar.isoDate(at)).toBe('2027-07-04');
    expect(deviceCalendar.dayBounds(at)).toEqual(localDayBounds(at));
  });
});
