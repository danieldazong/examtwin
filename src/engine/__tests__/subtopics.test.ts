import { describe, expect, it } from '@jest/globals';

import type { ExamConfig } from '@/config/schemas/examConfig';

import { fakeExamConfig } from '../../../test/fixtures/fakeExam.config';
import {
  currentSubtopicOf,
  isCurrentSubtopic,
  resolveSubtopic,
  subtopicNameOf,
} from '../subtopics';

/** The fake exam after a change: "alpha-old" was renamed, "alpha-split" was split in two. */
const exam: ExamConfig = {
  ...fakeExamConfig,
  domains: fakeExamConfig.domains.map((d) =>
    d.id === 'alpha'
      ? {
          ...d,
          formerSubtopics: [
            { id: 'alpha-old', name: 'Alpha old', becameOneOf: ['alpha-one'] },
            { id: 'alpha-split', name: 'Alpha split', becameOneOf: ['alpha-one', 'alpha-two'] },
          ],
        }
      : d,
  ),
};

describe('saved subtopic ids (PROMPT 026)', () => {
  it("knows today's subtopics, per domain", () => {
    expect(isCurrentSubtopic(exam, 'alpha', 'alpha-one')).toBe(true);
    expect(isCurrentSubtopic(exam, 'beta', 'alpha-one')).toBe(false);
    expect(isCurrentSubtopic(exam, 'alpha', 'alpha-old')).toBe(false);
    expect(isCurrentSubtopic(exam, 'gamma', 'alpha-one')).toBe(false);
  });

  it('maps a renamed id to its one subtopic, and a split or unknown one to nothing', () => {
    expect(currentSubtopicOf(exam, 'alpha', 'alpha-one')).toBe('alpha-one');
    expect(currentSubtopicOf(exam, 'alpha', 'alpha-old')).toBe('alpha-one');
    expect(currentSubtopicOf(exam, 'alpha', 'alpha-split')).toBeNull();
    expect(currentSubtopicOf(exam, 'alpha', 'nowhere')).toBeNull();
    // A former id of another domain is never borrowed.
    expect(currentSubtopicOf(exam, 'beta', 'alpha-old')).toBeNull();
    expect(currentSubtopicOf(exam, 'gamma', 'alpha-one')).toBeNull();
  });

  it("prefers the installed question's subtopic, which knows how a split was divided", () => {
    expect(resolveSubtopic(exam, 'alpha', 'alpha-split', 'alpha-two')).toBe('alpha-two');
    expect(resolveSubtopic(exam, 'alpha', 'alpha-split')).toBeNull();
    expect(resolveSubtopic(exam, 'alpha', 'alpha-old', 'alpha-split')).toBe('alpha-one');
    // An installed subtopic of another domain is not used: the saved id decides.
    expect(resolveSubtopic(exam, 'alpha', 'alpha-old', 'beta-one')).toBe('alpha-one');
  });

  it("names today's and former subtopics, and falls back to the id", () => {
    expect(subtopicNameOf(exam, 'alpha-two')).toBe('Alpha two');
    expect(subtopicNameOf(exam, 'alpha-split')).toBe('Alpha split');
    expect(subtopicNameOf(exam, 'nowhere')).toBe('nowhere');
  });
});
