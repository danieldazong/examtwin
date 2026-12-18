import { describe, expect, it } from '@jest/globals';

import { fakeExamConfig } from '../../../test/fixtures/fakeExam.config';
import { formatZodIssues } from '../schemas/common';
import {
  FLASHCARD_TEXT_LIMITS,
  flashcardSchema,
  validateFlashcardsForExam,
  type Flashcard,
} from '../schemas/flashcard';

/** Marker placed in text to prove messages never echo card text. */
const MARKER = 'SECRET-CARD-MARKER';

/** A valid card for the fake exam. Neutral placeholder text, not real content. */
function validCard(overrides: Partial<Flashcard> = {}): Flashcard {
  return {
    id: 'FAKE-FC-0001',
    exam: 'fake',
    domain: 'alpha',
    front: 'Front text',
    back: 'Back text',
    status: 'draft',
    ...overrides,
  };
}

function problemsOf(card: unknown): string[] {
  const result = flashcardSchema.safeParse(card);
  return result.success ? [] : formatZodIssues(result.error);
}

describe('flashcardSchema (D51)', () => {
  it('accepts a valid draft card without subtopic or hint', () => {
    expect(problemsOf(validCard())).toEqual([]);
  });

  it('accepts an approved card with a subtopic and a hint', () => {
    expect(
      problemsOf(validCard({ status: 'approved', subtopic: 'alpha-one', hint: 'A hint' })),
    ).toEqual([]);
  });

  it('rejects an unknown status, an unknown field and a missing back', () => {
    expect(problemsOf({ ...validCard(), status: 'live' })).toEqual([
      'status: status must be one of: draft, approved',
    ]);
    expect(problemsOf({ ...validCard(), extra: 1 })).toHaveLength(1);
    const { back: _back, ...noBack } = validCard();
    expect(problemsOf(noBack)).toHaveLength(1);
  });

  it('rejects empty or whitespace-only front, back and hint', () => {
    expect(problemsOf(validCard({ front: '  ' }))).toEqual(['front: front must not be empty']);
    expect(problemsOf(validCard({ back: '' }))).toEqual(['back: back must not be empty']);
    expect(problemsOf(validCard({ hint: ' ' }))).toEqual(['hint: hint must not be empty']);
  });

  it('uses the question flashcard limits: front 200, back 500, hint 200', () => {
    expect(FLASHCARD_TEXT_LIMITS).toEqual({ front: 200, back: 500, hint: 200 });
    expect(problemsOf(validCard({ front: 'x'.repeat(200) }))).toEqual([]);
    expect(problemsOf(validCard({ back: 'x'.repeat(500) }))).toEqual([]);
    expect(problemsOf(validCard({ hint: 'x'.repeat(200) }))).toEqual([]);
    expect(problemsOf(validCard({ front: MARKER + 'x'.repeat(200) }))).toEqual([
      'front: front must be at most 200 characters',
    ]);
    expect(problemsOf(validCard({ back: MARKER + 'x'.repeat(500) }))).toEqual([
      'back: back must be at most 500 characters',
    ]);
    expect(problemsOf(validCard({ hint: MARKER + 'x'.repeat(200) }))).toEqual([
      'hint: hint must be at most 200 characters',
    ]);
  });

  it('rejects ids that are not content ids and exams that are not slugs', () => {
    expect(problemsOf(validCard({ id: 'fake-fc-1' }))).toHaveLength(1);
    expect(problemsOf(validCard({ exam: 'Fake' }))).toHaveLength(1);
  });
});

describe('validateFlashcardsForExam', () => {
  const codes = (cards: Flashcard[]) => {
    const result = validateFlashcardsForExam(cards, fakeExamConfig);
    return result.errors.map((e) => e.code);
  };

  it('accepts valid cards', () => {
    expect(validateFlashcardsForExam([validCard()], fakeExamConfig)).toEqual({
      ok: true,
      errors: [],
    });
  });

  it('requires the exam id prefix (D22)', () => {
    expect(codes([validCard({ id: 'OTHER-FC-1' })])).toEqual(['id_prefix']);
    expect(codes([validCard({ id: 'FAKE-' })])).toEqual(['id_prefix']);
  });

  it('rejects another exam, an unknown domain and a subtopic of another domain', () => {
    expect(codes([validCard({ exam: 'other' })])).toEqual(['exam_mismatch']);
    expect(codes([validCard({ domain: 'gamma' })])).toEqual(['unknown_domain']);
    expect(codes([validCard({ subtopic: 'beta-one' })])).toEqual(['unknown_subtopic']);
  });

  it('rejects duplicate ids, naming the id once and never the card text', () => {
    const result = validateFlashcardsForExam(
      [validCard({ front: MARKER }), validCard({ back: MARKER }), validCard()],
      fakeExamConfig,
    );
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([
      { code: 'duplicate_id', message: 'flashcard id "FAKE-FC-0001" is used more than once' },
    ]);
    expect(JSON.stringify(result)).not.toContain(MARKER);
  });
});
