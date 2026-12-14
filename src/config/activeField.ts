import { examRegistry } from '@exams/index';
import { defaultFieldId, fieldRegistry } from '@fields/index';

import { formatZodIssues } from './schemas/common';
import { examConfigSchema, type ExamConfig } from './schemas/examConfig';
import { fieldConfigSchema, type FieldConfig } from './schemas/fieldConfig';

/** Raw (not yet validated) configs, keyed by id. Tests pass their own registries. */
export interface ConfigRegistries {
  readonly fields: Readonly<Record<string, unknown>>;
  readonly exams: Readonly<Record<string, unknown>>;
  readonly defaultFieldId: string;
}

/** The active field and every exam it lists, all validated. */
export interface LoadedFieldConfig {
  readonly field: FieldConfig;
  readonly exams: readonly ExamConfig[];
}

/** Thrown when the requested configuration is missing or invalid. Lists every problem found. */
export class ConfigValidationError extends Error {
  readonly problems: readonly string[];

  constructor(context: string, problems: readonly string[]) {
    super(`${context}:\n${problems.map((problem) => `- ${problem}`).join('\n')}`);
    this.name = 'ConfigValidationError';
    this.problems = problems;
  }
}

export const defaultRegistries: ConfigRegistries = {
  fields: fieldRegistry,
  exams: examRegistry,
  defaultFieldId,
};

const MAX_ID_LENGTH_IN_MESSAGES = 64;

/** Quotes an id for an error message, cut short so a long environment value is not echoed. */
function quoteId(id: string): string {
  return JSON.stringify(id.slice(0, MAX_ID_LENGTH_IN_MESSAGES));
}

/** Own-property lookup, so ids such as "constructor" or "__proto__" never match. */
function lookup(registry: Readonly<Record<string, unknown>>, id: string): unknown {
  return Object.prototype.hasOwnProperty.call(registry, id) ? registry[id] : undefined;
}

function prefixed(prefix: string, lines: readonly string[]): string[] {
  return lines.map((line) => `${prefix}: ${line}`);
}

function validateField(fieldId: string, registries: ConfigRegistries): FieldConfig {
  const context = `Invalid app configuration for field ${quoteId(fieldId)}`;
  const raw = lookup(registries.fields, fieldId);
  if (raw === undefined) {
    const known = Object.keys(registries.fields).map(quoteId).join(', ');
    throw new ConfigValidationError(context, [
      `EXPO_PUBLIC_FIELD_ID asks for field ${quoteId(fieldId)}, which is not in the field registry. Known fields: ${known}`,
    ]);
  }
  const parsed = fieldConfigSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ConfigValidationError(
      context,
      prefixed(`field ${quoteId(fieldId)}`, formatZodIssues(parsed.error)),
    );
  }
  if (parsed.data.id !== fieldId) {
    throw new ConfigValidationError(context, [
      `field registry key ${quoteId(fieldId)} does not match the config id ${quoteId(parsed.data.id)}`,
    ]);
  }
  return parsed.data;
}

function validateExam(
  examId: string,
  field: FieldConfig,
  registries: ConfigRegistries,
  problems: string[],
): ExamConfig | undefined {
  const raw = lookup(registries.exams, examId);
  if (raw === undefined) {
    problems.push(
      `field ${quoteId(field.id)} lists exam ${quoteId(examId)}, which is not in the exam registry`,
    );
    return undefined;
  }
  const parsed = examConfigSchema.safeParse(raw);
  if (!parsed.success) {
    problems.push(...prefixed(`exam ${quoteId(examId)}`, formatZodIssues(parsed.error)));
    return undefined;
  }
  const exam = parsed.data;
  if (exam.id !== examId) {
    problems.push(
      `exam registry key ${quoteId(examId)} does not match the config id ${quoteId(exam.id)}`,
    );
  }
  if (exam.field !== field.id) {
    problems.push(
      `exam ${quoteId(examId)} belongs to field ${quoteId(exam.field)}, not ${quoteId(field.id)}`,
    );
  }
  return exam;
}

/**
 * Validates a field and every exam it lists. An empty or missing fieldId means the default field.
 * Throws ConfigValidationError listing every problem; never returns unvalidated data.
 */
export function loadFieldConfig(
  fieldId: string | undefined,
  registries: ConfigRegistries = defaultRegistries,
): LoadedFieldConfig {
  const requested = fieldId?.trim();
  const resolvedId =
    requested === undefined || requested === '' ? registries.defaultFieldId : requested;
  const field = validateField(resolvedId, registries);

  const problems: string[] = [];
  const exams = field.examIds
    .map((examId) => validateExam(examId, field, registries, problems))
    .filter((exam): exam is ExamConfig => exam !== undefined);

  if (problems.length > 0) {
    throw new ConfigValidationError(
      `Invalid app configuration for field ${quoteId(field.id)}`,
      problems,
    );
  }
  return { field, exams };
}

/**
 * Loads the field this build is for. EXPO_PUBLIC_FIELD_ID is read with its full literal name so
 * Expo can inline it at build time; it is the only environment value this module reads.
 */
export function loadActiveField(
  registries: ConfigRegistries = defaultRegistries,
): LoadedFieldConfig {
  return loadFieldConfig(process.env.EXPO_PUBLIC_FIELD_ID, registries);
}
