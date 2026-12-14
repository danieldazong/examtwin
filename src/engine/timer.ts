import type { ExamSession } from './session';

const MS_PER_MINUTE = 60_000;

/**
 * Minutes left at which the exam shows a time warning (PRD F1). A general UX rule for every
 * timed exam, not an exam-specific value.
 */
export const DEFAULT_TIME_WARNING_MINUTES: readonly number[] = [10, 1];

/** Time left, computed from endsAt (never a running counter). Never negative. */
export function remainingMs(session: Pick<ExamSession, 'endsAt'>, now: number): number {
  return Math.max(0, session.endsAt - now);
}

/** True at and after endsAt. */
export function isExpired(session: Pick<ExamSession, 'endsAt'>, now: number): boolean {
  return now >= session.endsAt;
}

/** True when an in-progress session has run out of time and must be submitted (PRD 6.2). */
export function shouldAutoSubmit(
  session: Pick<ExamSession, 'endsAt' | 'status'>,
  now: number,
): boolean {
  return session.status === 'in_progress' && isExpired(session, now);
}

/**
 * The warning that applies with this much time left: the smallest threshold (in minutes) that has
 * been reached, or null if none has. With [10, 1]: 10 from 10:00 down to just above 1:00, then 1
 * from 1:00 down to 0. Thresholds that are not positive numbers are ignored.
 */
export function timeWarning(
  remaining: number,
  thresholdsMinutes: readonly number[] = DEFAULT_TIME_WARNING_MINUTES,
): number | null {
  const reached = thresholdsMinutes
    .filter((minutes) => Number.isFinite(minutes) && minutes > 0)
    .filter((minutes) => remaining <= minutes * MS_PER_MINUTE);
  return reached.length === 0 ? null : Math.min(...reached);
}
