import { describe, expect, it } from '@jest/globals';

import { formatZodIssues } from '../schemas/common';
import { examFormSchema, type ExamForm } from '../schemas/examForm';

const ID_MESSAGE =
  'must be 1 to 64 characters: uppercase letters, digits, "-" or "_", starting with a letter or digit';

function validForm(): ExamForm {
  return {
    id: 'FAKE-FORM-1',
    exam: 'fake',
    number: 1,
    isFree: true,
    items: [
      { position: 1, questionId: 'FAKE-0001', isPretest: false },
      { position: 2, questionId: 'FAKE-0002', isPretest: true },
    ],
  };
}

function problemsOf(form: unknown): string[] {
  const result = examFormSchema.safeParse(form);
  return result.success ? [] : formatZodIssues(result.error);
}

describe('examFormSchema id rule', () => {
  it('accepts a valid form', () => {
    expect(problemsOf(validForm())).toEqual([]);
  });

  it.each([
    ['lowercase', 'fake-form-1'],
    ['a space', 'FAKE FORM'],
    ['a leading dash', '-FAKE'],
    ['65 characters', 'F'.repeat(65)],
  ])('rejects a form id with %s', (_label, id) => {
    expect(problemsOf({ ...validForm(), id })).toEqual([`id: ${ID_MESSAGE}`]);
  });

  it('accepts a form id of exactly 64 characters', () => {
    expect(problemsOf({ ...validForm(), id: 'F'.repeat(64) })).toEqual([]);
  });

  it.each([
    ['lowercase', 'fake-0002'],
    ['a space', 'FAKE 0002'],
    ['a leading dash', '-FAKE-0002'],
    ['65 characters', 'Q'.repeat(65)],
  ])('rejects an item questionId with %s', (_label, questionId) => {
    const form = validForm();
    const items = [form.items[0], { ...form.items[1], questionId }];
    expect(problemsOf({ ...form, items })).toEqual([`items.1.questionId: ${ID_MESSAGE}`]);
  });
});
