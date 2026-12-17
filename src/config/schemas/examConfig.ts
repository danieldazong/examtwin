import { z } from 'zod';

import { findDuplicates, nonEmptyText, nonNegativeInt, positiveInt, slugSchema } from './common';

/**
 * Exam formats the engine supports. "adaptive" (variable-length exams) is a planned extension
 * (PRD 7.1, Phase 7):
 * add it here, together with its engine handler, when it is built.
 */
export const EXAM_FORMATS = ['fixed'] as const;

const percentSchema = z
  .number()
  .int('must be a whole number')
  .min(0, 'must be between 0 and 100')
  .max(100, 'must be between 0 and 100');

const subtopicSchema = z.strictObject({
  id: slugSchema,
  name: nonEmptyText(),
});

const domainSchema = z.strictObject({
  id: slugSchema,
  name: nonEmptyText(),
  scored: positiveInt,
  subtopics: z.array(subtopicSchema).min(1, 'each domain needs at least one subtopic'),
});

const examConfigObjectSchema = z.strictObject({
  id: slugSchema,
  field: slugSchema,
  /** Short name, for example the exam's acronym (shown in the Home exam pill). */
  name: nonEmptyText(),
  /** The exam's full title, shown in the exam picker (S16). */
  fullName: nonEmptyText(),
  examBody: nonEmptyText(),
  /** The exam body's short name (for example its acronym), used in short notes. Defaults to examBody. */
  examBodyShort: nonEmptyText().optional(),
  format: z.enum(EXAM_FORMATS, `format must be one of: ${EXAM_FORMATS.join(', ')}`),
  totalQuestions: positiveInt,
  unscoredQuestions: nonNegativeInt,
  minutes: positiveInt,
  optionsPerQuestion: positiveInt,
  simulationsCount: positiveInt,
  freeSimulations: z.array(positiveInt),
  readinessBands: z.strictObject({ ready: percentSchema, close: percentSchema }),
  calculatorAllowed: z.boolean(),
  blueprintVerified: z.boolean(),
  disclaimer: nonEmptyText(),
  freeTier: z.strictObject({
    dailyPracticeQuestions: positiveInt,
    flashcardsPerDomain: positiveInt,
  }),
  domains: z.array(domainSchema).min(1, 'an exam needs at least one domain'),
});

type ExamConfigShape = z.infer<typeof examConfigObjectSchema>;

function checkScoredTotal(config: ExamConfigShape, ctx: z.RefinementCtx): void {
  const scoredSum = config.domains.reduce((sum, domain) => sum + domain.scored, 0);
  const expected = config.totalQuestions - config.unscoredQuestions;
  if (scoredSum !== expected) {
    ctx.addIssue({
      code: 'custom',
      path: ['domains'],
      message:
        `domain scored counts add up to ${scoredSum}, but totalQuestions (${config.totalQuestions}) ` +
        `minus unscoredQuestions (${config.unscoredQuestions}) is ${expected}`,
    });
  }
}

function checkReadinessBands(config: ExamConfigShape, ctx: z.RefinementCtx): void {
  const { ready, close } = config.readinessBands;
  if (ready <= close) {
    ctx.addIssue({
      code: 'custom',
      path: ['readinessBands', 'ready'],
      message: `readinessBands.ready (${ready}) must be greater than readinessBands.close (${close})`,
    });
  }
}

function checkFreeSimulations(config: ExamConfigShape, ctx: z.RefinementCtx): void {
  config.freeSimulations.forEach((simulation, index) => {
    if (simulation > config.simulationsCount) {
      ctx.addIssue({
        code: 'custom',
        path: ['freeSimulations', index],
        message: `free simulation ${simulation} is out of range: must be between 1 and simulationsCount (${config.simulationsCount})`,
      });
    }
  });
  for (const duplicate of findDuplicates(config.freeSimulations)) {
    ctx.addIssue({
      code: 'custom',
      path: ['freeSimulations'],
      message: `free simulation ${duplicate} is listed more than once`,
    });
  }
}

function checkUniqueIds(config: ExamConfigShape, ctx: z.RefinementCtx): void {
  for (const duplicate of findDuplicates(config.domains.map((domain) => domain.id))) {
    ctx.addIssue({
      code: 'custom',
      path: ['domains'],
      message: `domain id "${duplicate}" is used more than once`,
    });
  }
  const subtopicIds = config.domains.flatMap((domain) => domain.subtopics.map((s) => s.id));
  for (const duplicate of findDuplicates(subtopicIds)) {
    ctx.addIssue({
      code: 'custom',
      path: ['domains'],
      message: `subtopic id "${duplicate}" is used more than once (subtopic ids must be unique across the exam)`,
    });
  }
}

/** Validates one exam config (D6). Cross-field rules run after every field is valid. */
export const examConfigSchema = examConfigObjectSchema.superRefine((config, ctx) => {
  checkScoredTotal(config, ctx);
  checkReadinessBands(config, ctx);
  checkFreeSimulations(config, ctx);
  checkUniqueIds(config, ctx);
});

export type ExamConfig = z.infer<typeof examConfigSchema>;
export type ExamFormat = ExamConfig['format'];
export type ExamDomain = ExamConfig['domains'][number];
export type ExamSubtopic = ExamDomain['subtopics'][number];
