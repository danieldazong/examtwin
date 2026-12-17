/*
 * The 5-minute banner shows once per attempt for as long as the app runs (PROMPT 012.1): the
 * attempts that already showed it are kept in memory only, never in the saved session.
 */
const shown = new Set<string>();

/** True the first time it is asked for an attempt, false after that (until the app restarts). */
export function claimFiveMinuteBanner(attemptId: string): boolean {
  if (shown.has(attemptId)) return false;
  shown.add(attemptId);
  return true;
}

/** Tests only: forget which attempts showed the banner. */
export function resetFiveMinuteBanner(): void {
  shown.clear();
}
