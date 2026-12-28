import { describe, expect, it } from '@jest/globals';

import { fakeExamConfig } from '../../../test/fixtures/fakeExam.config';
import { formatZodIssues } from '../schemas/common';
import { examConfigSchema, type ExamConfig } from '../schemas/examConfig';

/** A fresh, valid exam config that each test can change. */
function validExam(): ExamConfig {
  return structuredClone(fakeExamConfig);
}

/** Validation messages for a config, or [] if it is valid. */
function problemsOf(config: unknown): string[] {
  const result = examConfigSchema.safeParse(config);
  return result.success ? [] : formatZodIssues(result.error);
}

describe('examConfigSchema', () => {
  it('accepts the fake exam fixture', () => {
    expect(problemsOf(fakeExamConfig)).toEqual([]);
  });

  it('requires a non-empty full name for the exam picker', () => {
    const { fullName: _omitted, ...withoutFullName } = validExam();
    expect(problemsOf(withoutFullName)).toEqual([expect.stringMatching(/^fullName: /)]);
    expect(problemsOf({ ...validExam(), fullName: '  ' })).toEqual([
      expect.stringMatching(/^fullName: /),
    ]);
  });

  it('rejects domain scored counts that do not add up to total minus unscored', () => {
    const exam = validExam();
    exam.domains[0]!.scored = 11;
    expect(problemsOf(exam)).toEqual([
      'domains: domain scored counts add up to 19, but totalQuestions (20) minus unscoredQuestions (0) is 20',
    ]);
  });

  it('rejects readinessBands.ready equal to close', () => {
    const exam = validExam();
    exam.readinessBands = { ready: 70, close: 70 };
    expect(problemsOf(exam)).toEqual([
      'readinessBands.ready: readinessBands.ready (70) must be greater than readinessBands.close (70)',
    ]);
  });

  it('rejects readinessBands.ready below close', () => {
    const exam = validExam();
    exam.readinessBands = { ready: 50, close: 60 };
    expect(problemsOf(exam)).toHaveLength(1);
  });

  it('rejects readiness bands outside 0-100', () => {
    const exam = validExam();
    exam.readinessBands = { ready: 101, close: 60 };
    expect(problemsOf(exam)).toEqual(['readinessBands.ready: must be between 0 and 100']);
  });

  it('rejects a free simulation above simulationsCount', () => {
    const exam = validExam();
    exam.freeSimulations = [1, 4];
    expect(problemsOf(exam)).toEqual([
      'freeSimulations.1: free simulation 4 is out of range: must be between 1 and simulationsCount (3)',
    ]);
  });

  it('rejects a free simulation of 0', () => {
    const exam = validExam();
    exam.freeSimulations = [0];
    expect(problemsOf(exam)).toEqual(['freeSimulations.0: must be greater than 0']);
  });

  it('rejects a duplicate free simulation', () => {
    const exam = validExam();
    exam.freeSimulations = [1, 1];
    expect(problemsOf(exam)).toEqual([
      'freeSimulations: free simulation 1 is listed more than once',
    ]);
  });

  it('rejects duplicate domain ids', () => {
    const exam = validExam();
    exam.domains[1]!.id = exam.domains[0]!.id;
    expect(problemsOf(exam)).toEqual(['domains: domain id "alpha" is used more than once']);
  });

  it('rejects a subtopic id used twice in the same exam, even across domains', () => {
    const exam = validExam();
    exam.domains[1]!.subtopics[0]!.id = 'alpha-one';
    expect(problemsOf(exam)).toEqual([
      'domains: subtopic id "alpha-one" is used more than once (subtopic ids must be unique across the exam)',
    ]);
  });

  it('rejects a domain with no subtopics', () => {
    const exam = validExam();
    exam.domains[0]!.subtopics = [];
    expect(problemsOf(exam)).toEqual([
      'domains.0.subtopics: each domain needs at least one subtopic',
    ]);
  });

  it('rejects a non-integer count', () => {
    const exam = validExam();
    exam.minutes = 30.5;
    expect(problemsOf(exam)).toEqual(['minutes: must be a whole number']);
  });

  // A bad count can also break the scored-total rule; both problems are reported.
  it('rejects a zero count', () => {
    const exam = validExam();
    exam.totalQuestions = 0;
    expect(problemsOf(exam)).toContain('totalQuestions: must be greater than 0');
  });

  it('rejects a zero scored count on a domain', () => {
    const exam = validExam();
    exam.domains[0]!.scored = 0;
    expect(problemsOf(exam)).toContain('domains.0.scored: must be greater than 0');
  });

  it('rejects a negative unscored count', () => {
    const exam = validExam();
    exam.unscoredQuestions = -1;
    expect(problemsOf(exam)).toContain('unscoredQuestions: must be 0 or more');
  });

  it('rejects an unknown format', () => {
    expect(problemsOf({ ...validExam(), format: 'adaptive' })).toEqual([
      'format: format must be one of: fixed',
    ]);
  });

  it('rejects ids that are not lowercase slugs', () => {
    expect(problemsOf({ ...validExam(), id: 'Fake Exam' })).toEqual([
      'id: must be a lowercase slug (letters a-z, digits, "-" or "_")',
    ]);
  });

  it('rejects unknown keys, so typos and stray values fail loudly', () => {
    const problems = problemsOf({ ...validExam(), totalQuestion: 20 });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('totalQuestion');
  });

  it('rejects an empty disclaimer', () => {
    expect(problemsOf({ ...validExam(), disclaimer: '   ' })).toEqual([
      'disclaimer: must not be empty',
    ]);
  });

  it('reports several cross-field problems together', () => {
    const exam = validExam();
    exam.readinessBands = { ready: 10, close: 20 };
    exam.freeSimulations = [2, 2];
    expect(problemsOf(exam)).toHaveLength(2);
  });
});

describe('outline areas (PROMPT 026)', () => {
  it('needs an outline area on every subtopic when the blueprint is verified', () => {
    const exam = validExam();
    delete (exam.domains[0]!.subtopics[1] as { outlineArea?: string }).outlineArea;
    expect(problemsOf(exam)).toEqual([
      'domains.0.subtopics.1.outlineArea: subtopic "alpha-two" needs an outlineArea when blueprintVerified is true',
    ]);
  });

  it('does not need one while the blueprint is not verified', () => {
    const exam = validExam();
    exam.blueprintVerified = false;
    for (const domain of exam.domains)
      for (const subtopic of domain.subtopics)
        delete (subtopic as { outlineArea?: string }).outlineArea;
    expect(problemsOf(exam)).toEqual([]);
  });

  it('rejects an area used twice', () => {
    const exam = validExam();
    exam.domains[0]!.subtopics[1]!.outlineArea = '1.1';
    expect(problemsOf(exam)).toEqual([
      'domains: outline area "1.1" is used by more than one subtopic',
    ]);
  });

  it('rejects a domain mixing areas of two outline domains', () => {
    const exam = validExam();
    exam.domains[0]!.subtopics[1]!.outlineArea = '3.1';
    expect(problemsOf(exam)).toEqual([
      'domains.0.subtopics: domain "alpha" mixes outline areas of more than one outline domain',
    ]);
  });

  it.each(['1', '1.0', '0.1', 'a.b', '1.2.3', ' 1.1'])('rejects the area "%s"', (area) => {
    const exam = validExam();
    exam.domains[0]!.subtopics[0]!.outlineArea = area;
    // A malformed area may also read as another outline domain: the format message must be there.
    expect(problemsOf(exam)).toContain(
      'domains.0.subtopics.0.outlineArea: outlineArea must look like "1.3"',
    );
  });
});

describe('former subtopics (PROMPT 026)', () => {
  const former = (id: string, becameOneOf: string[]) => ({ id, name: 'Old topic', becameOneOf });

  it('accepts a former id that became subtopics of its own domain', () => {
    const exam = validExam();
    exam.domains[0]!.formerSubtopics = [former('alpha-old', ['alpha-one', 'alpha-two'])];
    expect(problemsOf(exam)).toEqual([]);
  });

  it('rejects a former id that is still a subtopic', () => {
    const exam = validExam();
    exam.domains[0]!.formerSubtopics = [former('beta-one', ['alpha-one'])];
    expect(problemsOf(exam)).toEqual([
      'domains.0.formerSubtopics.0.id: former subtopic "beta-one" is still a subtopic',
    ]);
  });

  it('rejects a former id pointing to another domain', () => {
    const exam = validExam();
    exam.domains[0]!.formerSubtopics = [former('alpha-old', ['beta-one'])];
    expect(problemsOf(exam)).toEqual([
      'domains.0.formerSubtopics.0.becameOneOf: former subtopic "alpha-old" points to "beta-one", which is not a subtopic of domain "alpha"',
    ]);
  });

  it('rejects a former id listed twice, and one that became nothing', () => {
    const exam = validExam();
    exam.domains[0]!.formerSubtopics = [former('old', ['alpha-one'])];
    exam.domains[1]!.formerSubtopics = [former('old', ['beta-one'])];
    expect(problemsOf(exam)).toEqual(['domains: former subtopic "old" is listed more than once']);
    exam.domains[1]!.formerSubtopics = [former('old-two', [])];
    expect(problemsOf(exam)).toEqual([
      expect.stringMatching(/^domains\.1\.formerSubtopics\.0\.becameOneOf: /),
    ]);
  });
});
