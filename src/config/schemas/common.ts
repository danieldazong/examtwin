import { z } from 'zod';

/** Lowercase id such as "my-exam", "exam_two" or "topic-1". */
export const SLUG_PATTERN = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/;

export const slugSchema = z
  .string()
  .regex(SLUG_PATTERN, 'must be a lowercase slug (letters a-z, digits, "-" or "_")');

/** A string that is not empty or only whitespace. The value is not changed. */
export function nonEmptyText(message = 'must not be empty') {
  return z.string().refine((value) => value.trim().length > 0, message);
}

/**
 * Content id for questions and exam forms, such as "MED-0142": uppercase letters, digits, "-" and
 * "_", starting with a letter or digit, at most 64 characters.
 */
export const CONTENT_ID_PATTERN = /^[A-Z0-9][A-Z0-9_-]{0,63}$/;

export const contentIdSchema = z
  .string()
  .regex(
    CONTENT_ID_PATTERN,
    'must be 1 to 64 characters: uppercase letters, digits, "-" or "_", starting with a letter or digit',
  );

/**
 * Text that is not empty or only whitespace and at most `max` characters. The value is not
 * changed. `field` names the value in messages, for example "stem".
 */
export function boundedText(
  field: string,
  max: number,
  emptyMessage = `${field} must not be empty`,
) {
  return nonEmptyText(emptyMessage).refine(
    (value) => value.length <= max,
    `${field} must be at most ${max} characters`,
  );
}

/** Whole number greater than zero. */
export const positiveInt = z
  .number()
  .int('must be a whole number')
  .positive('must be greater than 0');

/** Whole number of zero or more. */
export const nonNegativeInt = z.number().int('must be a whole number').min(0, 'must be 0 or more');

/** Returns the values that appear more than once, each listed once, in first-seen order. */
export function findDuplicates<T>(values: readonly T[]): T[] {
  const seen = new Set<T>();
  const duplicates = new Set<T>();
  for (const value of values) {
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  return [...duplicates];
}

/** Turns zod issues into readable lines such as "domains.0.scored: must be greater than 0". */
export function formatZodIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.map(String).join('.');
    return `${path === '' ? '(root)' : path}: ${issue.message}`;
  });
}
