import { redact } from '@/lib/log';

/** Longest error text shown in Diagnostics or written to the development log. */
export const MAX_ERROR_TEXT = 200;

/** Drizzle's own errors: their text can hold the whole query and its values. */
const DRIZZLE_TEXT = /^Failed (?:query|to run the query)/;

/** Read by shape, not with instanceof: a native module's error need not be this engine's Error. */
function asErrorLike(value: unknown): { message?: unknown; cause?: unknown } | null {
  return typeof value === 'object' && value !== null ? value : null;
}

/**
 * What the database itself said, for developers: the innermost cause, with anything that looks like
 * a secret or an address hidden, and cut short. Drizzle's outer message is never used.
 */
export function databaseErrorText(error: unknown): string {
  let inner = asErrorLike(error);
  // The limit only guards against an error that is its own cause.
  for (let i = 0; i < 10 && inner?.cause != null; i += 1) inner = asErrorLike(inner.cause);
  const message = typeof inner?.message === 'string' ? inner.message : '';
  if (message === '' || DRIZZLE_TEXT.test(message)) return 'no message from the database';
  return redact(message).replace(/\s+/g, ' ').trim().slice(0, MAX_ERROR_TEXT);
}
