import { addDays } from './leitner';

/*
 * Progress rules (PROMPT 017). Pure: dates are local ISO dates (YYYY-MM-DD) worked out by the
 * caller's calendar (D29), and nothing here reads a clock.
 */

/** How many of the latest submitted simulations the readiness trend shows (2a). */
export const TREND_SIMULATIONS = 10;
/** Domain and subtopic mastery look at answers from the last 30 local days, today included (D56). */
export const MASTERY_WINDOW_DAYS = 30;
/** Below this many answers a domain or subtopic shows "Not enough data" (D56). */
export const MASTERY_MIN_ANSWERED = 5;
/** The activity row covers the last 7 local days, today included (2d). */
export const ACTIVITY_DAYS = 7;

/** Correct and answered counts, with the accuracy once there are enough answers. */
export interface Mastery {
  readonly correct: number;
  readonly answered: number;
  /** Whole percent (rounded half up, integer maths, D16), or null below MASTERY_MIN_ANSWERED. */
  readonly percent: number | null;
}

/** Accuracy = correct ÷ answered as a whole percent, or null when there are too few answers. */
export function masteryOf(correct: number, answered: number): Mastery {
  const percent =
    answered < MASTERY_MIN_ANSWERED
      ? null
      : Math.floor((correct * 200 + answered) / (answered * 2));
  return { correct, answered, percent };
}

/** The `count` local dates ending today, oldest first. */
export function lastDays(today: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => addDays(today, i - (count - 1)));
}

/** The first local date inside the mastery window (today minus 29 days). */
export function masteryWindowStart(today: string): string {
  return addDays(today, -(MASTERY_WINDOW_DAYS - 1));
}

/**
 * The study streak (D57): consecutive local days with any activity, ending today, or ending
 * yesterday when today has none yet. 0 when the last active day was before yesterday.
 */
export function streakDays(activeDays: ReadonlySet<string>, today: string): number {
  let day = activeDays.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (activeDays.has(day)) {
    streak += 1;
    day = addDays(day, -1);
  }
  return streak;
}
