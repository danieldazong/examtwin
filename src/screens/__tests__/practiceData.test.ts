import { describe, expect, it } from '@jest/globals';

import type { AttemptResult } from '@/data/services/attemptResult';

import {
  parseSessionRequest,
  sessionHref,
  tallyOf,
  untilReset,
  weakestRowId,
} from '../practice/practiceData';
import { weakestDomainId, weakestSubtopicId } from '../results/resultsData';

describe('practice session route (PROMPT 015)', () => {
  it('round-trips every kind of set through the route', () => {
    const requests = [
      { scope: { kind: 'mixed' }, size: 5, source: 'practice' },
      { scope: { kind: 'domain', domainId: 'patient_safety' }, size: 10, source: 'domain' },
      { scope: { kind: 'subtopic', subtopicId: 'a-b' }, size: 20, source: 'practice' },
      {
        scope: { kind: 'retake', attemptId: '00000000-0000-4000-8000-000000000001' },
        size: 10,
        source: 'retake',
      },
    ] as const;
    for (const request of requests) {
      const href = sessionHref(request);
      const params = Object.fromEntries(new URLSearchParams(href.split('?')[1]));
      expect(parseSessionRequest(params)).toEqual(request);
    }
  });

  it('refuses unknown kinds, sizes and sources, and a missing id', () => {
    expect(parseSessionRequest({ kind: 'all' })).toBeNull();
    expect(parseSessionRequest({ kind: 'mixed', size: '7' })).toBeNull();
    expect(parseSessionRequest({ kind: 'mixed', size: '1000' })).toBeNull();
    expect(parseSessionRequest({ kind: 'mixed', source: 'qotd' })).toBeNull();
    expect(parseSessionRequest({ kind: 'domain' })).toBeNull();
    expect(parseSessionRequest({ kind: 'retake', id: '' })).toBeNull();
    // Defaults: size 10, source practice; the retake source is always "retake".
    expect(parseSessionRequest({ kind: 'mixed' })).toEqual({
      scope: { kind: 'mixed' },
      size: 10,
      source: 'practice',
    });
    expect(parseSessionRequest({ kind: 'retake', id: 'x', source: 'practice' })?.source).toBe(
      'retake',
    );
  });
});

describe('practice tallies and the Focus domain', () => {
  const stats = new Map([
    ['a', { seen: 2, correct: 1, lastSeenAt: 1, lastCorrect: true }],
    ['b', { seen: 3, correct: 3, lastSeenAt: 1, lastCorrect: true }],
  ]);

  it('adds up answers; no answers means no accuracy', () => {
    expect(tallyOf(['a', 'b', 'c'], stats)).toEqual({ seen: 5, correct: 4, accuracyTenths: 800 });
    expect(tallyOf(['c'], stats)).toEqual({ seen: 0, correct: 0, accuracyTenths: null });
  });

  it('marks the one lowest accuracy, never a tie, never with fewer than two answered', () => {
    const row = (id: string, correct: number, seen: number) => ({
      id,
      correct,
      seen,
      accuracyTenths: null,
    });
    expect(weakestRowId([row('x', 1, 2), row('y', 3, 4), row('z', 0, 0)])).toBe('x');
    expect(weakestRowId([row('x', 1, 2), row('y', 2, 4)])).toBeNull();
    expect(weakestRowId([row('x', 1, 2), row('z', 0, 0)])).toBeNull();
  });
});

describe('untilReset', () => {
  it('rounds minutes up and never shows zero', () => {
    expect(untilReset(3_600_000 * 5 + 30_000, 0)).toEqual({ hours: 5, minutes: 1 });
    expect(untilReset(60_000 * 59, 0)).toEqual({ hours: 0, minutes: 59 });
    expect(untilReset(1, 0)).toEqual({ hours: 0, minutes: 1 });
    expect(untilReset(0, 10)).toEqual({ hours: 0, minutes: 1 });
  });
});

describe('weakestSubtopicId (PROMPT 015, 5b)', () => {
  const result = (subtopics: [string, number, number][]) =>
    ({
      domains: [],
      subtopics: subtopics.map(([subtopicId, correct, total]) => ({
        subtopicId,
        domainId: 'd',
        correct,
        total,
      })),
    }) as unknown as AttemptResult;

  it('is the one lowest scored subtopic, or null on a tie or with fewer than two', () => {
    expect(
      weakestSubtopicId(
        result([
          ['a', 1, 4],
          ['b', 3, 4],
          ['c', 2, 2],
        ]),
      ),
    ).toBe('a');
    expect(
      weakestSubtopicId(
        result([
          ['a', 1, 4],
          ['b', 2, 8],
        ]),
      ),
    ).toBeNull();
    expect(
      weakestSubtopicId(
        result([
          ['a', 1, 4],
          ['b', 0, 0],
        ]),
      ),
    ).toBeNull();
  });

  it('leaves the domain rule as it was', () => {
    const r = {
      domains: [
        { domainId: 'x', correct: 1, total: 4 },
        { domainId: 'y', correct: 2, total: 4 },
      ],
      subtopics: [],
    } as unknown as AttemptResult;
    expect(weakestDomainId(r)).toBe('x');
  });
});
