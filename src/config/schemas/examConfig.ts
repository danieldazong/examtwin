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

/** A knowledge area number of the exam body's content outline, for example "1.3". */
export const OUTLINE_AREA_PATTERN = /^[1-9][0-9]*\.[1-9][0-9]*$/;

const subtopicSchema = z.strictObject({
  id: slugSchema,
  /** The short name shown on every screen. */
  name: nonEmptyText(),
  /** What the subtopic covers, in full, for question writers and reviewers; not shown in the app (PROMPT 026.1). */
  description: nonEmptyText().optional(),
  /** The outline knowledge area this subtopic covers (PROMPT 026). Required once blueprintVerified. */
  outlineArea: z
    .string()
    .regex(OUTLINE_AREA_PATTERN, 'outlineArea must look like "1.3"')
    .optional(),
});

/**
 * A subtopic id this domain used before (PROMPT 026). Data saved earlier may still carry it: it is
 * read as one of `becameOneOf`, never shown as a topic of its own when that can be avoided.
 */
const formerSubtopicSchema = z.strictObject({
  id: slugSchema,
  /** Its old name, shown only where an old result cannot be split into today's topics. */
  name: nonEmptyText(),
  becameOneOf: z.array(slugSchema).min(1, 'a former subtopic must name what it became'),
});

const domainSchema = z.strictObject({
  id: slugSchema,
  name: nonEmptyText(),
  scored: positiveInt,
  subtopics: z.array(subtopicSchema).min(1, 'each domain needs at least one subtopic'),
  formerSubtopics: z.array(formerSubtopicSchema).optional(),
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

/**
 * Outline areas (PROMPT 026): unique across the exam, one leading number per domain, and present on
 * every subtopic once the blueprint is verified.
 */
function checkOutlineAreas(config: ExamConfigShape, ctx: z.RefinementCtx): void {
  const areas: string[] = [];
  config.domains.forEach((domain, d) => {
    const leading = new Set<string>();
    domain.subtopics.forEach((subtopic, s) => {
      if (subtopic.outlineArea === undefined) {
        if (config.blueprintVerified) {
          ctx.addIssue({
            code: 'custom',
            path: ['domains', d, 'subtopics', s, 'outlineArea'],
            message: `subtopic "${subtopic.id}" needs an outlineArea when blueprintVerified is true`,
          });
        }
        return;
      }
      areas.push(subtopic.outlineArea);
      leading.add(subtopic.outlineArea.split('.')[0]!);
    });
    if (leading.size > 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['domains', d, 'subtopics'],
        message: `domain "${domain.id}" mixes outline areas of more than one outline domain`,
      });
    }
  });
  for (const duplicate of findDuplicates(areas)) {
    ctx.addIssue({
      code: 'custom',
      path: ['domains'],
      message: `outline area "${duplicate}" is used by more than one subtopic`,
    });
  }
}

/** Former subtopic ids (PROMPT 026): never a current id, unique, and pointing at this domain's subtopics. */
function checkFormerSubtopics(config: ExamConfigShape, ctx: z.RefinementCtx): void {
  const current = new Set(config.domains.flatMap((d) => d.subtopics.map((s) => s.id)));
  const former: string[] = [];
  config.domains.forEach((domain, d) => {
    const own = new Set(domain.subtopics.map((s) => s.id));
    (domain.formerSubtopics ?? []).forEach((entry, f) => {
      former.push(entry.id);
      if (current.has(entry.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['domains', d, 'formerSubtopics', f, 'id'],
          message: `former subtopic "${entry.id}" is still a subtopic`,
        });
      }
      for (const target of entry.becameOneOf) {
        if (!own.has(target)) {
          ctx.addIssue({
            code: 'custom',
            path: ['domains', d, 'formerSubtopics', f, 'becameOneOf'],
            message: `former subtopic "${entry.id}" points to "${target}", which is not a subtopic of domain "${domain.id}"`,
          });
        }
      }
    });
  });
  for (const duplicate of findDuplicates(former)) {
    ctx.addIssue({
      code: 'custom',
      path: ['domains'],
      message: `former subtopic "${duplicate}" is listed more than once`,
    });
  }
}

/** Validates one exam config (D6). Cross-field rules run after every field is valid. */
export const examConfigSchema = examConfigObjectSchema.superRefine((config, ctx) => {
  checkScoredTotal(config, ctx);
  checkReadinessBands(config, ctx);
  checkFreeSimulations(config, ctx);
  checkUniqueIds(config, ctx);
  checkOutlineAreas(config, ctx);
  checkFormerSubtopics(config, ctx);
});

export type ExamConfig = z.infer<typeof examConfigSchema>;
export type ExamFormat = ExamConfig['format'];
export type ExamDomain = ExamConfig['domains'][number];
export type ExamSubtopic = ExamDomain['subtopics'][number];
