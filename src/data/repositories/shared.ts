import { z } from 'zod';

/** Returns the current time in epoch milliseconds. Injected, so repositories never read the clock. */
export type Clock = () => number;

export interface RepositoryError<TCode extends string> {
  readonly code: TCode;
  readonly message: string;
  /** Every problem found, as "where: what" lines. Never contains question text. */
  readonly problems?: readonly string[];
}

export type Failure<TCode extends string> = {
  readonly ok: false;
  readonly error: RepositoryError<TCode>;
};

export function failure<TCode extends string>(
  code: TCode,
  message: string,
  problems?: readonly string[],
): Failure<TCode> {
  return {
    ok: false,
    error: problems === undefined ? { code, message } : { code, message, problems },
  };
}

/** Epoch milliseconds: a whole, non-negative, safe integer. */
export function isEpochMs(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/**
 * The fixed message used when the database rejects a write. Driver messages are never passed on,
 * because Drizzle includes the query parameters (which can contain question text) in them.
 */
export const DATABASE_ERROR_MESSAGE = 'the database rejected the change; nothing was written';

/** Splits a list so `IN (...)` queries stay well under SQLite's bound-parameter limit. */
export function chunk<T>(values: readonly T[], size = 500): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < values.length; i += size) chunks.push(values.slice(i, i + size));
  return chunks;
}

/** Parses JSON text without throwing. */
export function parseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return leap ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** True for a real calendar date written as YYYY-MM-DD, from 1970-01-01 to 9999-12-31. */
export function isIsoCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match === null) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return year >= 1970 && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

export const isoDateSchema = z
  .string()
  .refine(isIsoCalendarDate, 'must be a real calendar date written as YYYY-MM-DD');
