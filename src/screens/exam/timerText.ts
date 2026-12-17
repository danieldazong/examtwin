import { appStrings } from '@/strings';

/*
 * Pure helpers for the exam timer (D36). The time left is always computed from the session's end
 * time and the clock; nothing here counts intervals. These minute marks are general exam UX rules,
 * not values of any one exam.
 */

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** The timer changes style (and shows the warning icon) at these minutes left. */
export const TIMER_WARNING_MINUTES = { warning: 10, critical: 5 } as const;
/** Screen readers hear the time left at these minutes only (PROMPT 012, 3c). */
export const TIMER_ANNOUNCE_MINUTES: readonly number[] = [10, 5, 1];
/** The one-time banner appears at this many minutes left. */
export const TIMER_BANNER_MINUTES = 5;

export type TimerLevel = 'normal' | 'warning' | 'critical';

/** Whole seconds left, rounded up, so the display reads 00:00 only when the time is up. */
export function secondsLeft(remainingMs: number): number {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return 0;
  return Math.ceil(remainingMs / SECOND);
}

function split(remainingMs: number) {
  const total = secondsLeft(remainingMs);
  return {
    hours: Math.floor(total / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  };
}

const two = (value: number) => String(value).padStart(2, '0');

/** h:mm:ss from one hour left, otherwise mm:ss. */
export function formatRemaining(remainingMs: number): string {
  const { hours, minutes, seconds } = split(remainingMs);
  return hours > 0 ? `${hours}:${two(minutes)}:${two(seconds)}` : `${two(minutes)}:${two(seconds)}`;
}

/** "62 minutes 14 seconds remaining", for the timer's accessibility label. */
export function spokenRemaining(remainingMs: number): string {
  const { hours, minutes, seconds } = split(remainingMs);
  return appStrings.timer.remainingLabel(hours, minutes, seconds);
}

export function timerLevel(remainingMs: number): TimerLevel {
  if (remainingMs <= TIMER_WARNING_MINUTES.critical * MINUTE) return 'critical';
  if (remainingMs <= TIMER_WARNING_MINUTES.warning * MINUTE) return 'warning';
  return 'normal';
}

/**
 * The announcement minute crossed between two readings, or null. Only a mark passed while the
 * screen was watching counts (from more than the mark to the mark or less); several marks crossed
 * at once (after the app was in the background) give the lowest one.
 */
export function crossedMark(
  previousMs: number,
  currentMs: number,
  marks: readonly number[] = TIMER_ANNOUNCE_MINUTES,
): number | null {
  const crossed = marks.filter(
    (minutes) => previousMs > minutes * MINUTE && currentMs <= minutes * MINUTE && currentMs > 0,
  );
  return crossed.length === 0 ? null : Math.min(...crossed);
}
