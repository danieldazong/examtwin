import { afterEach, beforeEach } from '@jest/globals';

/*
 * Console guard (PROMPT 009.1), loaded for every test file by "setupFilesAfterEnv".
 *
 * Any console.error or console.warn during a test fails that test, because these messages usually
 * mean real trouble: a state update outside act(), a failed prop type, a leaked promise. A test
 * that expects a message opts in explicitly:
 *
 *   allowConsole('warn', /bundled fonts failed to load/);
 *
 * Allowed messages are recorded (see consoleCalls) but not printed, and the allowance ends with
 * the test. A test may instead replace the method itself with jest.spyOn(console, 'warn'); that is
 * also an explicit opt-in, and the spy sees the calls instead of the guard.
 */

export type ConsoleLevel = 'error' | 'warn';

interface Allowance {
  readonly level: ConsoleLevel;
  readonly pattern: RegExp;
}

interface RecordedCall {
  readonly level: ConsoleLevel;
  readonly message: string;
}

const LEVELS: readonly ConsoleLevel[] = ['error', 'warn'];

let allowances: Allowance[] = [];
let calls: RecordedCall[] = [];

/** Lets the current test log messages at this level that match the pattern. */
export function allowConsole(level: ConsoleLevel, pattern: RegExp): void {
  allowances.push({ level, pattern });
}

/** The messages logged at this level during the current test (allowed or not). */
export function consoleCalls(level: ConsoleLevel): readonly string[] {
  return calls.filter((call) => call.level === level).map((call) => call.message);
}

function format(args: readonly unknown[]): string {
  return args
    .map((arg) => {
      if (typeof arg === 'string') return arg;
      if (arg instanceof Error) return `${arg.name}: ${arg.message}`;
      try {
        return JSON.stringify(arg);
      } catch {
        return String(arg);
      }
    })
    .join(' ');
}

function guard(level: ConsoleLevel) {
  // Rest arguments are unknown: console methods accept anything.
  return (...args: unknown[]): void => {
    calls.push({ level, message: format(args) });
  };
}

/** The current test's messages that no allowance covers, as "console.<level>: <message>". */
export function unexpectedConsoleCalls(): readonly string[] {
  return calls
    .filter(
      (call) => !allowances.some((a) => a.level === call.level && a.pattern.test(call.message)),
    )
    .map((call) => `console.${call.level}: ${call.message}`);
}

const originals = { error: console.error, warn: console.warn };

beforeEach(() => {
  allowances = [];
  calls = [];
  for (const level of LEVELS) console[level] = guard(level);
});

afterEach(() => {
  for (const level of LEVELS) console[level] = originals[level];
  const unexpected = unexpectedConsoleCalls();
  allowances = [];
  calls = [];
  if (unexpected.length === 0) return;
  const list = unexpected.join('\n\n');
  throw new Error(
    `Unexpected console output during this test (see test/setup/consoleGuard.ts):\n\n${list}`,
  );
});
