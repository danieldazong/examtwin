import { describe, expect, it } from '@jest/globals';

import { offsetCalendar } from '../../../test/helpers/calendar';
import {
  addDays,
  cardState,
  deckCounts,
  deriveProgress,
  intervalDays,
  isDue,
  LEITNER_INTERVAL_DAYS,
  LEITNER_MAX_BOX,
  nextBox,
  pickStudyCards,
  STUDY_SESSION_SIZE,
  type CardReview,
  type FlashcardRating,
} from '../leitner';

const HOUR = 3_600_000;
/** 2026-12-15 12:00 UTC. */
const NOON_UTC = Date.UTC(2026, 11, 15, 12);
const utc = offsetCalendar({ minutes: 0 });

const review = (cardId: string, rating: FlashcardRating, reviewedAt: number): CardReview => ({
  cardId,
  rating,
  reviewedAt,
});

/** The box a card ends in after a run of ratings (one second apart). */
function boxAfter(...ratings: FlashcardRating[]): number {
  const progress = deriveProgress(
    ratings.map((r, i) => review('C', r, NOON_UTC + i * 1000)),
    utc.isoDate,
  );
  return progress.get('C')!.box;
}

describe('Leitner boxes (D52)', () => {
  it('has five boxes with intervals 0, 1, 3, 7 and 14 days', () => {
    expect(LEITNER_MAX_BOX).toBe(5);
    expect(LEITNER_INTERVAL_DAYS).toEqual([0, 1, 3, 7, 14]);
    expect([1, 2, 3, 4, 5].map(intervalDays)).toEqual([0, 1, 3, 7, 14]);
  });

  it('a new card starts in box 1: Again gives 1, Good 2, Easy 3', () => {
    expect(nextBox(null, 'again')).toBe(1);
    expect(nextBox(null, 'good')).toBe(2);
    expect(nextBox(null, 'easy')).toBe(3);
  });

  it('Again moves any box to box 1', () => {
    for (const box of [1, 2, 3, 4, 5]) expect(nextBox(box, 'again')).toBe(1);
  });

  it('Good moves up one box and Easy up two, never past box 5', () => {
    expect([1, 2, 3, 4, 5].map((b) => nextBox(b, 'good'))).toEqual([2, 3, 4, 5, 5]);
    expect([1, 2, 3, 4, 5].map((b) => nextBox(b, 'easy'))).toEqual([3, 4, 5, 5, 5]);
  });

  it('folds a run of ratings from the log', () => {
    expect(boxAfter('good')).toBe(2);
    expect(boxAfter('good', 'good', 'good')).toBe(4);
    expect(boxAfter('easy', 'easy', 'easy')).toBe(5);
    expect(boxAfter('easy', 'easy', 'again')).toBe(1);
    expect(boxAfter('again', 'good')).toBe(2);
  });

  it('applies reviews in time order whatever the log order', () => {
    const progress = deriveProgress(
      [review('C', 'again', NOON_UTC + 2000), review('C', 'easy', NOON_UTC)],
      utc.isoDate,
    );
    expect(progress.get('C')).toMatchObject({
      box: 1,
      reviewCount: 2,
      lastReviewedAt: NOON_UTC + 2000,
    });
  });
});

describe('due dates in local days', () => {
  it('each box is due its interval in days after the local date of the last review', () => {
    const cases: [FlashcardRating[], string][] = [
      [['again'], '2026-12-15'],
      [['good'], '2026-12-16'],
      [['easy'], '2026-12-18'],
      [['easy', 'good'], '2026-12-22'],
      [['easy', 'easy'], '2026-12-29'],
    ];
    for (const [ratings, due] of cases) {
      const progress = deriveProgress(
        ratings.map((r, i) => review('C', r, NOON_UTC + i)),
        utc.isoDate,
      );
      expect(progress.get('C')!.dueDate).toBe(due);
    }
  });

  it('counts local days: a review just before local midnight is due one minute later for box 2', () => {
    const late = Date.UTC(2026, 11, 15, 23, 59);
    const card = deriveProgress([review('C', 'good', late)], utc.isoDate).get('C');
    expect(card!.dueDate).toBe('2026-12-16');
    expect(isDue(card, utc.isoDate(late))).toBe(false);
    expect(isDue(card, utc.isoDate(late + 60_000))).toBe(true);
  });

  it('uses the injected calendar, so the same instant can fall on different local dates', () => {
    // 2026-12-15 23:30 UTC is already 2026-12-16 in Tokyo (UTC+9).
    const instant = Date.UTC(2026, 11, 15, 23, 30);
    const tokyo = offsetCalendar({ minutes: 9 * 60 });
    expect(deriveProgress([review('C', 'good', instant)], utc.isoDate).get('C')!.dueDate).toBe(
      '2026-12-16',
    );
    expect(deriveProgress([review('C', 'good', instant)], tokyo.isoDate).get('C')!.dueDate).toBe(
      '2026-12-17',
    );
  });

  it('after a time-zone change, due days follow the zone in use when the log is read', () => {
    // Reviewed Good at 20:00 in New York (UTC-5) on 2026-12-15, then the user flies to London.
    const newYork = offsetCalendar({ minutes: -5 * 60 });
    const london = offsetCalendar({ minutes: 0 });
    const reviewedAt = Date.UTC(2026, 11, 16, 1); // 20:00 New York, 01:00 London next day
    const log = [review('C', 'good', reviewedAt)];
    expect(deriveProgress(log, newYork.isoDate).get('C')!.dueDate).toBe('2026-12-16');
    const inLondon = deriveProgress(log, london.isoDate).get('C');
    expect(inLondon!.dueDate).toBe('2026-12-17');
    // Ten hours later in London it is 2026-12-16: not due yet there.
    expect(isDue(inLondon, london.isoDate(reviewedAt + 10 * HOUR))).toBe(false);
  });

  it('addDays crosses month and year ends', () => {
    expect(addDays('2026-12-25', 14)).toBe('2027-01-08');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-03-08', 0)).toBe('2026-03-08');
  });
});

describe('card states and deck counts', () => {
  it('new, learning (boxes 1 to 3) and mastered (boxes 4 and 5)', () => {
    expect(cardState(undefined)).toBe('new');
    for (const [ratings, state] of [
      [['again'], 'learning'],
      [['good'], 'learning'],
      [['easy'], 'learning'],
      [['easy', 'good'], 'mastered'],
      [['easy', 'easy'], 'mastered'],
    ] as [FlashcardRating[], string][]) {
      const p = deriveProgress(
        ratings.map((r, i) => review('C', r, NOON_UTC + i)),
        utc.isoDate,
      );
      expect(cardState(p.get('C'))).toBe(state);
    }
  });

  it('counts new, learning, mastered and due today', () => {
    const progress = deriveProgress(
      [
        review('A', 'again', NOON_UTC), // box 1, due today
        review('B', 'good', NOON_UTC), // box 2, due tomorrow
        review('C', 'easy', NOON_UTC - 10 * 24 * HOUR),
        review('C', 'easy', NOON_UTC - 9 * 24 * HOUR), // box 5, due in 5 days
      ],
      utc.isoDate,
    );
    expect(deckCounts(['A', 'B', 'C', 'D', 'E'], progress, '2026-12-15')).toEqual({
      newCount: 2,
      learning: 2,
      mastered: 1,
      due: 1,
    });
  });
});

describe('study session selection (4b)', () => {
  it('puts due cards first, oldest due first, then new cards in deck order', () => {
    const day = 24 * HOUR;
    const progress = deriveProgress(
      [
        review('late', 'good', NOON_UTC - 1 * day), // due 2026-12-15
        review('old', 'easy', NOON_UTC - 5 * day), // due 2026-12-13
        review('mid', 'good', NOON_UTC - 3 * day), // due 2026-12-13, reviewed later than "old"
        review('later', 'easy', NOON_UTC), // due 2026-12-18: not due
      ],
      utc.isoDate,
    );
    expect(progress.get('old')!.dueDate).toBe('2026-12-13');
    expect(progress.get('mid')!.dueDate).toBe('2026-12-13');
    const picked = pickStudyCards(
      ['new1', 'late', 'later', 'mid', 'new2', 'old'],
      progress,
      '2026-12-15',
    );
    expect(picked).toEqual(['old', 'mid', 'late', 'new1', 'new2']);
  });

  it('offers at most 20 cards', () => {
    expect(STUDY_SESSION_SIZE).toBe(20);
    const ids = Array.from({ length: 30 }, (_, i) => `N${i}`);
    expect(pickStudyCards(ids, new Map(), '2026-12-15')).toEqual(ids.slice(0, 20));
  });

  it('offers nothing when no card is due or new', () => {
    const progress = deriveProgress([review('A', 'easy', NOON_UTC)], utc.isoDate);
    expect(pickStudyCards(['A'], progress, '2026-12-15')).toEqual([]);
  });
});
