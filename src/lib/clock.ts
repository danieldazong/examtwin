/**
 * The app's only source of the current time (D29). Everything that needs "now" receives a Clock,
 * so tests can use a fake one. ESLint forbids Date.now(), new Date() with no arguments and
 * Math.random() everywhere else in src.
 */

/** Returns the current time in milliseconds since the epoch (UTC). */
export type Clock = () => number;

/** The device clock. The only call to Date.now() in the app. */
export const systemClock: Clock = () => Date.now();
