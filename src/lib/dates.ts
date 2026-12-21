/**
 * Calendar dates in the user's local time zone (PRD 13.1: day boundaries at local midnight).
 * Dates are stored as ISO calendar dates (YYYY-MM-DD) with no time zone. "Now" always comes from
 * an injected clock (D29); nothing here reads the device time itself.
 */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

interface CalendarDate {
  readonly year: number;
  readonly month: number; // 1-12
  readonly day: number;
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

function format({ year, month, day }: CalendarDate): string {
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

/** Parses a real calendar date (rejects 2026-02-30 and other impossible dates), or null. */
export function parseIsoDate(iso: string): CalendarDate | null {
  const match = ISO_DATE.exec(iso);
  if (match === null) return null;
  const date = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
  const check = new Date(Date.UTC(date.year, date.month - 1, date.day));
  const valid =
    check.getUTCFullYear() === date.year &&
    check.getUTCMonth() === date.month - 1 &&
    check.getUTCDate() === date.day;
  return valid ? date : null;
}

/** The local calendar date of an instant, as YYYY-MM-DD. */
export function localIsoDate(epochMs: number): string {
  const local = new Date(epochMs);
  return format({ year: local.getFullYear(), month: local.getMonth() + 1, day: local.getDate() });
}

/** The local calendar date shown by a Date (for example one returned by the date picker). */
export function isoDateOfLocalDate(date: Date): string {
  return localIsoDate(date.getTime());
}

/** Local midnight at the start of an ISO date, as a Date (for the date picker's value). */
export function localDateFromIso(iso: string): Date | null {
  const parsed = parseIsoDate(iso);
  return parsed === null ? null : new Date(parsed.year, parsed.month - 1, parsed.day);
}

/** Whole calendar days from one ISO date to another (negative if `to` is earlier). DST-safe. */
export function daysBetween(fromIso: string, toIso: string): number | null {
  const from = parseIsoDate(fromIso);
  const to = parseIsoDate(toIso);
  if (from === null || to === null) return null;
  const fromUtc = Date.UTC(from.year, from.month - 1, from.day);
  const toUtc = Date.UTC(to.year, to.month - 1, to.day);
  return Math.round((toUtc - fromUtc) / MS_PER_DAY);
}

/** Calendar days from today (local, per the clock's time) to an ISO date; 0 means today. */
export function daysUntil(isoDate: string, nowMs: number): number | null {
  return daysBetween(localIsoDate(nowMs), isoDate);
}

/** True if the ISO date is before today's local date. Invalid dates count as before (rejected). */
export function isBeforeToday(isoDate: string, nowMs: number): boolean {
  const days = daysUntil(isoDate, nowMs);
  return days === null || days < 0;
}

/** An ISO date for display in the user's locale, for example "January 3, 2027". */
export function formatLocalDate(isoDate: string, locale?: string): string {
  const date = localDateFromIso(isoDate);
  if (date === null) return isoDate;
  return date.toLocaleDateString(locale, { year: 'numeric', month: 'long', day: 'numeric' });
}

/** The local time of an instant on a 24-hour clock, for example "10:42". */
export function localClockTime(epochMs: number): string {
  const local = new Date(epochMs);
  return `${pad(local.getHours(), 2)}:${pad(local.getMinutes(), 2)}`;
}

/** How the device writes times and dates. */
export interface DeviceClockFormat {
  /** Undefined: the device's own locale. */
  readonly locale?: string;
  /** The phone's 12/24-hour setting; null when it is not known (then the locale decides). */
  readonly uses24HourClock: boolean | null;
}

/** The local time as the device writes it: "10:15 PM" or "22:15". */
export function localTimeText(epochMs: number, format: DeviceClockFormat): string {
  const { locale, uses24HourClock } = format;
  const hour12 =
    uses24HourClock === null
      ? new Intl.DateTimeFormat(locale, { hour: 'numeric' }).resolvedOptions().hour12 === true
      : !uses24HourClock;
  if (!hour12) return localClockTime(epochMs);
  return (
    new Date(epochMs)
      .toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', hour12: true })
      // Some versions put a narrow no-break space before "PM".
      .replace(/[\u00a0\u202f]/g, ' ')
  );
}

/** A short local date ("Dec 20"), with the year when it is not the year of `nowMs`. */
export function shortLocalDate(epochMs: number, nowMs: number, locale?: string): string {
  const date = new Date(epochMs);
  const sameYear = date.getFullYear() === new Date(nowMs).getFullYear();
  return date.toLocaleDateString(locale, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

/**
 * The exam countdown shown on Home: null (hidden) when there is no date, the date is invalid or it
 * has passed; otherwise the whole days left by the local calendar (0 means the exam is today).
 */
export function examCountdown(isoDate: string | null, nowMs: number): number | null {
  if (isoDate === null) return null;
  const days = daysUntil(isoDate, nowMs);
  return days === null || days < 0 ? null : days;
}

/**
 * The local calendar day that contains an instant: its start (local midnight) and the next local
 * midnight, both epoch ms. Follows the device time zone at the moment it is called, so a day of 23
 * or 25 hours (daylight saving) is handled.
 */
export function localDayBounds(epochMs: number): { readonly start: number; readonly end: number } {
  const local = new Date(epochMs);
  const year = local.getFullYear();
  const month = local.getMonth();
  const day = local.getDate();
  return {
    start: new Date(year, month, day).getTime(),
    end: new Date(year, month, day + 1).getTime(),
  };
}

/**
 * How the app turns an instant into the user's local day (PROMPT 015: the free daily limit and the
 * Question of the Day). The device calendar follows the device time zone; tests inject another one
 * to cross midnight and change time zone.
 */
export interface LocalCalendar {
  /** The local date of an instant, YYYY-MM-DD. */
  isoDate(epochMs: number): string;
  /** The local day that contains an instant: [start, end) in epoch ms. */
  dayBounds(epochMs: number): { readonly start: number; readonly end: number };
}

export const deviceCalendar: LocalCalendar = { isoDate: localIsoDate, dayBounds: localDayBounds };
