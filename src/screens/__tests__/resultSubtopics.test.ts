import { describe, expect, it } from '@jest/globals';

import type { ExamConfig } from '@/config/schemas/examConfig';
import type { AttemptResult } from '@/data/services/attemptResult';

import { fakeExamConfig } from '../../../test/fixtures/fakeExam.config';
import { resultSubtopics, type InstalledContent } from '../results/resultsData';

/* A result saved before "alpha-split" was split into alpha-one and alpha-two (PROMPT 026). */

const exam: ExamConfig = {
  ...fakeExamConfig,
  domains: fakeExamConfig.domains.map((d) =>
    d.id === 'alpha'
      ? {
          ...d,
          formerSubtopics: [
            { id: 'alpha-split', name: 'Alpha split', becameOneOf: ['alpha-one', 'alpha-two'] },
          ],
        }
      : d,
  ),
};

type Item = AttemptResult['items'][number];
const item = (position: number, isCorrect: boolean): Item => ({
  position,
  questionId: `FAKE-000${position}`,
  domainId: 'alpha',
  subtopicId: 'alpha-split',
  selectedIndex: isCorrect ? 1 : 0,
  correctIndex: 1,
  isCorrect,
  flagged: false,
});

/** Positions 1 to 3 were scored (2 right), position 4 was the pretest item. */
const stored: Pick<AttemptResult, 'subtopics' | 'items'> = {
  items: [item(1, true), item(2, false), item(3, true), item(4, false)],
  subtopics: [{ domainId: 'alpha', subtopicId: 'alpha-split', correct: 2, total: 3 }],
};

const NOW_IN: Record<string, string> = {
  'FAKE-0001': 'alpha-one',
  'FAKE-0002': 'alpha-two',
  'FAKE-0003': 'alpha-one',
  'FAKE-0004': 'alpha-two',
};

function installed(
  pretest: readonly number[] | null,
  topics: Record<string, string> = NOW_IN,
): InstalledContent {
  return {
    questionTopic: (id) =>
      topics[id] === undefined ? undefined : { domainId: 'alpha', subtopicId: topics[id]! },
    pretestPositions: () => (pretest === null ? null : new Set(pretest)),
  };
}

const kept = [{ domainId: 'alpha', subtopicId: 'alpha-split', correct: 2, total: 3 }];

describe('resultSubtopics (PROMPT 026)', () => {
  it('returns a result whose subtopics are all current exactly as stored (D42)', () => {
    const current = {
      items: [],
      subtopics: [{ domainId: 'alpha', subtopicId: 'alpha-one', correct: 1, total: 1 }],
    };
    expect(resultSubtopics(exam, current, installed([4]))).toBe(current.subtopics);
  });

  it('splits a former topic question by question when the installed form matches it exactly', () => {
    expect(resultSubtopics(exam, stored, installed([4]))).toEqual([
      { domainId: 'alpha', subtopicId: 'alpha-one', correct: 2, total: 2 },
      { domainId: 'alpha', subtopicId: 'alpha-two', correct: 0, total: 1 },
    ]);
  });

  it('keeps it whole when the form now scores a different number of its items', () => {
    expect(resultSubtopics(exam, stored, installed([]))).toEqual(kept);
  });

  it('keeps it whole when the right answers among the scored items do not match', () => {
    expect(resultSubtopics(exam, stored, installed([3]))).toEqual(kept);
  });

  it('keeps it whole without the form, or when a question is not installed', () => {
    expect(resultSubtopics(exam, stored, installed(null))).toEqual(kept);
    const missing = { ...NOW_IN };
    delete missing['FAKE-0002'];
    expect(resultSubtopics(exam, stored, installed([4], missing))).toEqual(kept);
  });

  it('moves it whole when every one of its questions is now in one subtopic', () => {
    const one = Object.fromEntries(Object.keys(NOW_IN).map((id) => [id, 'alpha-two']));
    expect(resultSubtopics(exam, stored, installed(null, one))).toEqual([
      { domainId: 'alpha', subtopicId: 'alpha-two', correct: 2, total: 3 },
    ]);
  });
});
