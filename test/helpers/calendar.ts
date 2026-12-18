import type { LocalCalendar } from '@/lib/dates';

const MINUTE = 60_000;
const DAY = 86_400_000;

/**
 * A calendar at a fixed UTC offset that a test can change (a time-zone change). Jest gives each
 * test file its own process.env, so setting TZ there does not change the time zone of Date.
 */
export function offsetCalendar(offset: { minutes: number }): LocalCalendar {
  const wall = (epochMs: number) => new Date(epochMs + offset.minutes * MINUTE);
  return {
    isoDate(epochMs) {
      const d = wall(epochMs);
      const pad = (n: number) => String(n).padStart(2, '0');
      return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    },
    dayBounds(epochMs) {
      const d = wall(epochMs);
      const start =
        Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - offset.minutes * MINUTE;
      return { start, end: start + DAY };
    },
  };
}
