import { describe, expect, it } from '@jest/globals';

import { fakeExamConfig } from '../../../test/fixtures/fakeExam.config';
import { formatZodIssues } from '../schemas/common';
import {
  QUESTION_TEXT_LIMITS,
  questionSchema,
  validateQuestionForExam,
  type Question,
} from '../schemas/question';

/** Marker placed in over-long text to prove messages never echo question text. */
const STEM_MARKER = 'SECRET-TEXT-MARKER';

function setField(field: 'stem' | 'explanation' | 'source_ref') {
  return (question: Question, text: string): Question => ({ ...question, [field]: text });
}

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

  const DUPLICATE_MESSAGE =
    'options: options must all be different (compared after trimming and collapsing spaces; letter case counts)';

  it('rejects exact duplicate options after trimming outer spaces', () => {
    const options = ['Option A', ' Option A ', 'Option C', 'Option D'];
    expect(problemsOf({ ...validQuestion(), options })).toEqual([DUPLICATE_MESSAGE]);
  });

  it('rejects duplicate options that differ only in inner runs of spaces or tabs', () => {
    const options = ['Option  A', 'Option\tA', 'Option C', 'Option D'];
    expect(problemsOf({ ...validQuestion(), options })).toEqual([DUPLICATE_MESSAGE]);
  });

  it('accepts options that differ only in letter case (Tall Man lettering)', () => {
    const options = [
      'hydrOXYzine and hydrALAZINE',
      'HYDROXYZINE and HYDRALAZINE',
      'Hydroxyzine and Hydralazine',
      'hydroxyZINE and hydralaZINE',
    ];
    expect(problemsOf({ ...validQuestion(), options })).toEqual([]);
  });

  it('accepts "Option A" and "option a" as different options', () => {
    const options = ['Option A', 'option a', 'Option C', 'Option D'];
    expect(problemsOf({ ...validQuestion(), options })).toEqual([]);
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

const ID_MESSAGE =
  'must be 1 to 64 characters: uppercase letters, digits, "-" or "_", starting with a letter or digit';

describe('questionSchema id rule', () => {
  it.each(['MED-0142', 'A', 'SAF_D001', '9-LIVES', 'X'.repeat(64)])('accepts id %s', (id) => {
    expect(problemsOf({ ...validQuestion(), id })).toEqual([]);
  });

  it.each([
    ['lowercase', 'med-0142'],
    ['mixed case', 'Med-0142'],
    ['a space', 'MED 0142'],
    ['a leading dash', '-MED-0142'],
    ['a leading underscore', '_MED'],
    ['65 characters', 'X'.repeat(65)],
    ['an empty string', ''],
    ['a dot', 'MED.0142'],
    ['a trailing newline', 'MED-0142\n'],
  ])('rejects an id with %s', (_label, id) => {
    expect(problemsOf({ ...validQuestion(), id })).toEqual([`id: ${ID_MESSAGE}`]);
  });
});

describe('questionSchema length limits', () => {
  const limits = [
    { label: 'stem', max: QUESTION_TEXT_LIMITS.stem, path: 'stem', set: setField('stem') },
    {
      label: 'option',
      max: QUESTION_TEXT_LIMITS.option,
      path: 'options.2',
      set: (q: Question, text: string) => ({
        ...q,
        options: q.options.map((o, i) => (i === 2 ? text : o)),
      }),
    },
    {
      label: 'explanation',
      max: QUESTION_TEXT_LIMITS.explanation,
      path: 'explanation',
      set: setField('explanation'),
    },
    {
      label: 'source_ref',
      max: QUESTION_TEXT_LIMITS.sourceRef,
      path: 'source_ref',
      set: setField('source_ref'),
    },
    {
      label: 'flashcard.front',
      max: QUESTION_TEXT_LIMITS.flashcardFront,
      path: 'flashcard.front',
      set: (q: Question, text: string) => ({ ...q, flashcard: { ...q.flashcard, front: text } }),
    },
    {
      label: 'flashcard.back',
      max: QUESTION_TEXT_LIMITS.flashcardBack,
      path: 'flashcard.back',
      set: (q: Question, text: string) => ({ ...q, flashcard: { ...q.flashcard, back: text } }),
    },
  ];

  it('has the limits from the PROMPT 006 spec', () => {
    expect(QUESTION_TEXT_LIMITS).toEqual({
      stem: 1000,
      option: 300,
      explanation: 3000,
      sourceRef: 300,
      flashcardFront: 200,
      flashcardBack: 500,
      reviewedBy: 100,
    });
  });

  describe.each(limits)('$label (max $max)', ({ label, max, path, set }) => {
    it('accepts exactly the limit', () => {
      expect(problemsOf(set(validQuestion(), 'Q'.repeat(max)))).toEqual([]);
    });

    it('accepts 1 character', () => {
      expect(problemsOf(set(validQuestion(), 'Q'))).toEqual([]);
    });

    it('rejects the limit + 1, without echoing the text', () => {
      const text = `${STEM_MARKER}${'Q'.repeat(max + 1 - STEM_MARKER.length)}`;
      const problems = problemsOf(set(validQuestion(), text));
      expect(problems).toEqual([`${path}: ${label} must be at most ${max} characters`]);
      expect(problems.join('\n')).not.toContain(STEM_MARKER);
    });
  });

  it('accepts reviewed_by at exactly 100 characters', () => {
    const reviewed_by = 'R'.repeat(100);
    expect(problemsOf({ ...validQuestion(), status: 'live', reviewed_by })).toEqual([]);
  });

  it('rejects reviewed_by at 101 characters', () => {
    expect(problemsOf({ ...validQuestion(), reviewed_by: 'R'.repeat(101) })).toEqual([
      'reviewed_by: reviewed_by must be at most 100 characters',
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

  describe('a former subtopic (PROMPT 026)', () => {
    const withFormer = {
      ...fakeExamConfig,
      domains: fakeExamConfig.domains.map((d) =>
        d.id === 'alpha'
          ? {
              ...d,
              formerSubtopics: [{ id: 'alpha-old', name: 'Old', becameOneOf: ['alpha-one'] }],
            }
          : d,
      ),
    };

    it('reads a question saved under a former subtopic of its own domain, whatever its status', () => {
      for (const status of ['draft', 'reviewed', 'live', 'retired'] as const) {
        const q = { ...validQuestion(), subtopic: 'alpha-old', status };
        expect(validateQuestionForExam(q, withFormer).ok).toBe(true);
      }
    });

    it('still reports a former subtopic of another domain', () => {
      const q = { ...validQuestion(), domain: 'beta', subtopic: 'alpha-old' };
      expect(validateQuestionForExam(q, withFormer).errors.map((e) => e.code)).toEqual([
        'unknown_subtopic',
      ]);
    });

    it('reports it when the config has no former subtopics', () => {
      const q = { ...validQuestion(), subtopic: 'alpha-old' };
      expect(validateQuestionForExam(q, fakeExamConfig).errors.map((e) => e.code)).toEqual([
        'unknown_subtopic',
      ]);
    });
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

  it.each([
    ['an unprefixed id', 'SYN-0001'],
    ["another exam's prefix", 'PTCE-SYN-0001'],
    ['an exam id without the dash after it', 'FAKEX-SYN-0001'],
    ['the prefix alone', 'FAKE-'],
  ])('rejects %s', (_label, id) => {
    const result = validateQuestionForExam({ ...validQuestion(), id }, fakeExamConfig);
    expect(result.errors).toEqual([
      { code: 'id_prefix', message: `question "${id}" must start with "FAKE-"` },
    ]);
  });

  it.each(['FAKE-0001', 'FAKE-MED-0142', 'FAKE-TWO-SYN-0001'])(
    'accepts the prefixed id %s',
    (id) => {
      expect(validateQuestionForExam({ ...validQuestion(), id }, fakeExamConfig).ok).toBe(true);
    },
  );

  it('reports every problem together', () => {
    const question = {
      ...validQuestion(),
      id: 'OTHER-0001',
      exam: 'other',
      domain: 'gamma',
      subtopic: 'gamma-one',
      options: ['Option A', 'Option B'],
    };
    const result = validateQuestionForExam(question, fakeExamConfig);
    expect(result.ok).toBe(false);
    expect(result.errors.map((e) => e.code)).toEqual([
      'exam_mismatch',
      'id_prefix',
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
