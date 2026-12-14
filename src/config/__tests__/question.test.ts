import { describe, expect, it } from '@jest/globals';

import { fakeExamConfig } from '../../../test/fixtures/fakeExam.config';
import { formatZodIssues } from '../schemas/common';
import { questionSchema, validateQuestionForExam, type Question } from '../schemas/question';

/** A valid question for the fake exam. Neutral placeholder text, not real content. */
function validQuestion(): Question {
  return {
    id: 'FAKE-0001',
    exam: 'fake',
    domain: 'alpha',
    subtopic: 'alpha-one',
    question_type: 'single_choice',
    stem: 'Which option is correct?',
    options: ['Option A', 'Option B', 'Option C', 'Option D'],
    correct_index: 1,
    explanation:
      'Option B is correct because of the fixture rule. Option A is the tempting wrong one.',
    source_ref: 'Fixture source',
    flashcard: { front: 'Front', back: 'Back' },
    difficulty: 'easy',
    status: 'draft',
    reviewed_by: '',
    version: 1,
  };
}

function problemsOf(question: unknown): string[] {
  const result = questionSchema.safeParse(question);
  return result.success ? [] : formatZodIssues(result.error);
}

describe('questionSchema', () => {
  it('accepts a valid draft question', () => {
    expect(problemsOf(validQuestion())).toEqual([]);
  });

  it('accepts a live question that names its reviewer', () => {
    expect(
      problemsOf({ ...validQuestion(), status: 'live', reviewed_by: 'J. Smith, CPhT' }),
    ).toEqual([]);
  });

  it('rejects an empty stem', () => {
    expect(problemsOf({ ...validQuestion(), stem: '' })).toEqual(['stem: stem must not be empty']);
  });

  it('rejects an empty explanation', () => {
    expect(problemsOf({ ...validQuestion(), explanation: '  ' })).toEqual([
      'explanation: explanation must not be empty: every answer needs grounded feedback',
    ]);
  });

  it('rejects an empty source_ref', () => {
    expect(problemsOf({ ...validQuestion(), source_ref: '' })).toEqual([
      'source_ref: source_ref must not be empty: every fact needs a primary source',
    ]);
  });

  it('rejects correct_index past the last option', () => {
    expect(problemsOf({ ...validQuestion(), correct_index: 4 })).toEqual([
      'correct_index: correct_index 4 is out of range for 4 options',
    ]);
  });

  it('rejects a negative correct_index', () => {
    expect(problemsOf({ ...validQuestion(), correct_index: -1 })).toEqual([
      'correct_index: must be 0 or more',
    ]);
  });

  it('rejects duplicate options, ignoring case and outer spaces', () => {
    const options = ['Option A', 'option a ', 'Option C', 'Option D'];
    expect(problemsOf({ ...validQuestion(), options })).toEqual([
      'options: options must all be different (compared ignoring case and outer spaces)',
    ]);
  });

  it('rejects an empty option', () => {
    const options = ['Option A', '', 'Option C', 'Option D'];
    expect(problemsOf({ ...validQuestion(), options })).toEqual([
      'options.1: options must not be empty',
    ]);
  });

  it('rejects status "live" with an empty reviewed_by', () => {
    expect(problemsOf({ ...validQuestion(), status: 'live', reviewed_by: ' ' })).toEqual([
      'reviewed_by: reviewed_by must name the expert reviewer when status is "live"',
    ]);
  });

  it('rejects status "reviewed" with an empty reviewed_by', () => {
    expect(problemsOf({ ...validQuestion(), status: 'reviewed' })).toEqual([
      'reviewed_by: reviewed_by must name the expert reviewer when status is "reviewed"',
    ]);
  });

  it('rejects an unknown question_type', () => {
    expect(problemsOf({ ...validQuestion(), question_type: 'select_all' })).toEqual([
      'question_type: question_type must be one of: single_choice',
    ]);
  });

  it('rejects a version of 0', () => {
    expect(problemsOf({ ...validQuestion(), version: 0 })).toEqual([
      'version: must be greater than 0',
    ]);
  });
});

describe('validateQuestionForExam', () => {
  it('accepts a question that fits the exam', () => {
    expect(validateQuestionForExam(validQuestion(), fakeExamConfig)).toEqual({
      ok: true,
      errors: [],
    });
  });

  it('reports a wrong exam id', () => {
    const result = validateQuestionForExam({ ...validQuestion(), exam: 'other' }, fakeExamConfig);
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([
      {
        code: 'exam_mismatch',
        message: 'question "FAKE-0001" belongs to exam "other", not "fake"',
      },
    ]);
  });

  it('reports an unknown domain', () => {
    const result = validateQuestionForExam({ ...validQuestion(), domain: 'gamma' }, fakeExamConfig);
    expect(result.errors.map((e) => e.code)).toEqual(['unknown_domain']);
  });

  it('reports an unknown subtopic', () => {
    const result = validateQuestionForExam(
      { ...validQuestion(), subtopic: 'alpha-nine' },
      fakeExamConfig,
    );
    expect(result.errors).toEqual([
      {
        code: 'unknown_subtopic',
        message: 'question "FAKE-0001" uses subtopic "alpha-nine", which is not in domain "alpha"',
      },
    ]);
  });

  it('reports a subtopic that exists only under a different domain', () => {
    const result = validateQuestionForExam(
      { ...validQuestion(), subtopic: 'beta-one' },
      fakeExamConfig,
    );
    expect(result.errors.map((e) => e.code)).toEqual(['unknown_subtopic']);
  });

  it('reports the wrong number of options', () => {
    const result = validateQuestionForExam(
      { ...validQuestion(), options: ['Option A', 'Option B', 'Option C'] },
      fakeExamConfig,
    );
    expect(result.errors).toEqual([
      {
        code: 'option_count_mismatch',
        message: 'question "FAKE-0001" has 3 options; exam "fake" requires 4',
      },
    ]);
  });

  it('reports every problem together', () => {
    const question = {
      ...validQuestion(),
      exam: 'other',
      domain: 'gamma',
      subtopic: 'gamma-one',
      options: ['Option A', 'Option B'],
    };
    const result = validateQuestionForExam(question, fakeExamConfig);
    expect(result.ok).toBe(false);
    expect(result.errors.map((e) => e.code)).toEqual([
      'exam_mismatch',
      'unknown_domain',
      'unknown_subtopic',
      'option_count_mismatch',
    ]);
  });

  it('does not include question text in its messages', () => {
    const question = { ...validQuestion(), exam: 'other', domain: 'gamma' };
    const messages = validateQuestionForExam(question, fakeExamConfig).errors.map((e) => e.message);
    for (const message of messages) {
      expect(message).not.toContain(question.stem);
    }
  });
});
