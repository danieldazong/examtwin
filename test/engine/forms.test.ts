import { describe, expect, it } from '@jest/globals';

import type { ExamConfig } from '@/config/schemas/examConfig';
import type { Question } from '@/config/schemas/question';
import { validateExamForm, type ExamFormError, type ExamFormValidation } from '@/engine';

import { buildValidForm, ENGINE_EXAMS, STEM_MARKER } from '../helpers/examBuilders';

function errorsOf(result: ExamFormValidation): readonly ExamFormError[] {
  return result.ok ? [] : result.errors;
}

function codesOf(result: ExamFormValidation): string[] {
  return errorsOf(result).map((error) => error.code);
}

function messagesOf(result: ExamFormValidation): string[] {
  return errorsOf(result).map((error) => error.message);
}

/** First scored question of a domain other than the given one. */
function questionOutside(
  exam: ExamConfig,
  domainId: string,
): { domainId: string; subtopicId: string } {
  const domain = exam.domains.find((d) => d.id !== domainId)!;
  return { domainId: domain.id, subtopicId: domain.subtopics[0]!.id };
}

describe.each(ENGINE_EXAMS)('validateExamForm (%s)', (_name, exam) => {
  it('accepts a valid form and returns its validated questions', () => {
    const { form, questionsById } = buildValidForm(exam);
    const result = validateExamForm(form, exam, questionsById);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.questions.size).toBe(exam.totalQuestions);
  });

  it('rejects a form for another exam', () => {
    const { form, questionsById } = buildValidForm(exam);
    const result = validateExamForm({ ...form, exam: 'other' }, exam, questionsById);
    expect(messagesOf(result)).toContain(`form "${form.id}" is for exam "other", not "${exam.id}"`);
  });

  it.each([
    ['an unprefixed form id', 'DEV-1'],
    ['a wrongly prefixed form id', 'OTHER-DEV-1'],
  ])('rejects %s', (_label, id) => {
    const { form, questionsById } = buildValidForm(exam);
    const result = validateExamForm({ ...form, id }, exam, questionsById);
    expect(errorsOf(result)).toEqual([
      {
        code: 'form_id_prefix',
        message: `form "${id}" must start with "${exam.id.toUpperCase()}-"`,
      },
    ]);
  });

  it('accepts a correctly prefixed form id', () => {
    const { form, questionsById } = buildValidForm(exam);
    const id = `${exam.id.toUpperCase()}-DEV-1`;
    expect(validateExamForm({ ...form, id }, exam, questionsById).ok).toBe(true);
  });

  it('rejects a form whose question ids lack the exam prefix', () => {
    const { form, questionsById } = buildValidForm(exam);
    const first = form.items[0]!;
    const original = questionsById.get(first.questionId) as Question;
    const id = 'NOPREFIX-0001';
    const items = form.items.map((item, i) => (i === 0 ? { ...item, questionId: id } : item));
    const lookup = new Map(questionsById);
    lookup.set(id, { ...original, id });
    const result = validateExamForm({ ...form, items }, exam, lookup);
    expect(codesOf(result)).toEqual(['question_not_for_exam']);
    expect(messagesOf(result)[0]).toContain(`must start with "${exam.id.toUpperCase()}-"`);
  });

  it('rejects a form number above simulationsCount', () => {
    const { form, questionsById } = buildValidForm(exam);
    const number = exam.simulationsCount + 1;
    const result = validateExamForm({ ...form, number, isFree: false }, exam, questionsById);
    expect(messagesOf(result)).toEqual([
      `form number ${number} is out of range: must be between 1 and ${exam.simulationsCount}`,
    ]);
  });

  it('rejects a form number of 0 as an invalid form', () => {
    const { form, questionsById } = buildValidForm(exam);
    const result = validateExamForm({ ...form, number: 0 }, exam, questionsById);
    expect(messagesOf(result)).toEqual(['form: number: must be greater than 0']);
  });

  it('rejects a missing item', () => {
    const { form, questionsById } = buildValidForm(exam);
    const result = validateExamForm(
      { ...form, items: form.items.slice(0, -1) },
      exam,
      questionsById,
    );
    expect(messagesOf(result)).toContain(
      `form has ${exam.totalQuestions - 1} items; the exam requires ${exam.totalQuestions}`,
    );
    expect(messagesOf(result)).toContain(
      `positions must be exactly 1 to ${exam.totalQuestions}: missing ${exam.totalQuestions}`,
    );
  });

  it('rejects a gap in positions', () => {
    const { form, questionsById } = buildValidForm(exam);
    const total = exam.totalQuestions;
    const items = form.items.map((item) =>
      item.position === 2 ? { ...item, position: total + 1 } : item,
    );
    const result = validateExamForm({ ...form, items }, exam, questionsById);
    expect(messagesOf(result)).toEqual([
      `positions must be exactly 1 to ${total}: missing 2; out of range ${total + 1}`,
    ]);
  });

  it('rejects a duplicated position', () => {
    const { form, questionsById } = buildValidForm(exam);
    const items = form.items.map((item) => (item.position === 3 ? { ...item, position: 1 } : item));
    const result = validateExamForm({ ...form, items }, exam, questionsById);
    expect(messagesOf(result)).toEqual([
      `positions must be exactly 1 to ${exam.totalQuestions}: missing 3; duplicated 1`,
    ]);
  });

  it('rejects the wrong number of pretest items', () => {
    const { form, questionsById } = buildValidForm(exam);
    const target = form.items.find((item) => !item.isPretest)!;
    const items = form.items.map((item) => (item === target ? { ...item, isPretest: true } : item));
    const result = validateExamForm({ ...form, items }, exam, questionsById);
    expect(messagesOf(result)).toContain(
      `form has ${exam.unscoredQuestions + 1} pretest items; the exam requires ${exam.unscoredQuestions}`,
    );
  });

  it('rejects a question used twice', () => {
    const { form, questionsById } = buildValidForm(exam);
    const first = form.items[0]!;
    const items = form.items.map((item) =>
      item.position === 2 ? { ...item, questionId: first.questionId } : item,
    );
    const result = validateExamForm({ ...form, items }, exam, questionsById);
    expect(messagesOf(result)).toContain(
      `question "${first.questionId}" appears more than once (positions 1, 2)`,
    );
  });

  it('rejects a question id that is not in the bank', () => {
    const { form, questionsById } = buildValidForm(exam);
    const items = form.items.map((item) =>
      item.position === 4 ? { ...item, questionId: 'NOPE-1' } : item,
    );
    const result = validateExamForm({ ...form, items }, exam, questionsById);
    expect(messagesOf(result)).toContain('position 4 (question "NOPE-1"): question not found');
  });

  it('rejects a stored question that fails the question schema, without echoing its text', () => {
    const { form, questionsById } = buildValidForm(exam);
    const target = form.items[4]!;
    const broken = { ...questionsById.get(target.questionId)!, explanation: '' };
    const lookup = new Map<string, unknown>(questionsById).set(target.questionId, broken);
    const result = validateExamForm(form, exam, lookup);
    expect(codesOf(result)).toEqual(['invalid_question']);
    expect(messagesOf(result)[0]).toContain(
      `position ${target.position} (question "${target.questionId}")`,
    );
    expect(messagesOf(result).join(' ')).not.toContain(STEM_MARKER);
  });

  it('rejects a question that belongs to another exam', () => {
    const { form, questionsById } = buildValidForm(exam);
    const target = form.items[0]!;
    const lookup = new Map<string, unknown>(questionsById).set(target.questionId, {
      ...questionsById.get(target.questionId)!,
      exam: 'other',
    });
    const result = validateExamForm(form, exam, lookup);
    expect(messagesOf(result)).toContain(
      `position 1 (question "${target.questionId}"): question "${target.questionId}" belongs to exam "other", not "${exam.id}"`,
    );
  });

  it('rejects a question with the wrong number of options', () => {
    const { form, questionsById } = buildValidForm(exam);
    const target = form.items[0]!;
    const original = questionsById.get(target.questionId)!;
    const fewer: Question = {
      ...original,
      options: original.options.slice(0, -1),
      correct_index: 0,
    };
    const lookup = new Map<string, unknown>(questionsById).set(target.questionId, fewer);
    const result = validateExamForm(form, exam, lookup);
    expect(codesOf(result)).toEqual(['question_not_for_exam']);
  });

  it('rejects scored domain counts that differ from the config', () => {
    const { form, questionsById } = buildValidForm(exam);
    const target = form.items.find((item) => !item.isPretest)!;
    const original = questionsById.get(target.questionId)!;
    const moved = questionOutside(exam, original.domain);
    const lookup = new Map<string, unknown>(questionsById).set(target.questionId, {
      ...original,
      domain: moved.domainId,
      subtopic: moved.subtopicId,
    });
    const result = validateExamForm(form, exam, lookup);
    // Errors come in config order: one domain lost an item, the other gained one.
    const expected = exam.domains
      .filter((d) => d.id === original.domain || d.id === moved.domainId)
      .map((d) => {
        const actual = d.id === original.domain ? d.scored - 1 : d.scored + 1;
        return `domain "${d.id}" has ${actual} scored items; the exam requires ${d.scored}`;
      });
    expect(messagesOf(result)).toEqual(expected);
  });

  it('rejects isFree that does not match freeSimulations', () => {
    const { form, questionsById } = buildValidForm(exam, 1);
    const result = validateExamForm({ ...form, isFree: !form.isFree }, exam, questionsById);
    expect(codesOf(result)).toEqual(['free_flag']);
  });

  it('rejects an invalid exam config', () => {
    const { form, questionsById } = buildValidForm(exam);
    const result = validateExamForm(form, { ...exam, minutes: 0 }, questionsById);
    expect(messagesOf(result)).toEqual(['exam config: minutes: must be greater than 0']);
  });

  it('rejects an unknown key in a form item', () => {
    const { form, questionsById } = buildValidForm(exam);
    const items = [{ ...form.items[0]!, extra: true }, ...form.items.slice(1)];
    const result = validateExamForm({ ...form, items }, exam, questionsById);
    expect(codesOf(result)).toEqual(['invalid_form']);
  });

  it('reports several problems together and never includes question text', () => {
    const { form, questionsById } = buildValidForm(exam);
    const items = form.items.map((item) =>
      item.position === 4
        ? { ...item, questionId: 'NOPE-1' }
        : item.position === 5
          ? { ...item, position: 4 }
          : item,
    );
    const result = validateExamForm(
      { ...form, exam: 'other', isFree: !form.isFree, items },
      exam,
      questionsById,
    );
    expect(codesOf(result)).toEqual(
      expect.arrayContaining(['exam_mismatch', 'free_flag', 'unknown_question', 'positions']),
    );
    expect(messagesOf(result).join(' ')).not.toContain(STEM_MARKER);
  });
});
