import { z } from 'zod';

import { contentIdSchema, positiveInt, slugSchema } from './common';

const examFormItemSchema = z.strictObject({
  position: positiveInt,
  questionId: contentIdSchema,
  isPretest: z.boolean(),
});

/**
 * One fixed simulation: an ordered list of question ids (PRD section 5, `exam_forms` and
 * `exam_form_items`). Rules that need the exam config are checked by the engine (validateExamForm).
 */
export const examFormSchema = z.strictObject({
  id: contentIdSchema,
  exam: slugSchema,
  number: positiveInt,
  isFree: z.boolean(),
  items: z.array(examFormItemSchema).min(1, 'a form needs at least one item'),
});

export type ExamForm = z.infer<typeof examFormSchema>;
export type ExamFormItem = ExamForm['items'][number];
