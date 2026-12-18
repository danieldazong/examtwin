/*
 * Flashcard scheduling (PROMPT 016, D52, provisional): a Leitner scheme with five boxes.
 *
 * - Box intervals are 0, 1, 3, 7 and 14 days (box 1 to box 5).
 * - "Again" puts a card in box 1, "Good" moves it up one box and "Easy" up two, at most box 5.
 *   A card never reviewed counts as box 1 before its first rating, so "Good" on a new card gives
 *   box 2 and "Easy" box 3.
 * - A card is due when its box's interval has passed since its last review, counted in local
 *   calendar days: due on (local date of the last review + interval). Box 1 is due the same day.
 * - Each card's box and due date are derived from the review log; nothing else is stored.
 *
 * Pure: the caller passes `localDate`, which turns an instant into the user's local date
 * (YYYY-MM-DD), and today's local date. No clock is read here.
 */

export const FLASHCARD_RATINGS = ['again', 'good', 'easy'] as const;
export type FlashcardRating = (typeof FLASHCARD_RATINGS)[number];

/** Interval in days of each box, box 1 first. */
export const LEITNER_INTERVAL_DAYS: readonly number[] = [0, 1, 3, 7, 14];
export const LEITNER_MAX_BOX = LEITNER_INTERVAL_DAYS.length;
/** Boxes from this one up count as mastered (3c: boxes 4 and 5). */
export const MASTERED_FROM_BOX = 4;
/** The most cards one study session offers (4b). */
export const STUDY_SESSION_SIZE = 20;

export type CardState = 'new' | 'learning' | 'mastered';

export interface CardReview {
  readonly cardId: string;
  readonly rating: FlashcardRating;
  /** UTC epoch milliseconds. */
  readonly reviewedAt: number;
}

export interface CardProgress {
  /** 1 to LEITNER_MAX_BOX. */
  readonly box: number;
  readonly reviewCount: number;
  readonly lastReviewedAt: number;
  /** The local date (YYYY-MM-DD) from which the card is due. */
  readonly dueDate: string;
}

/** Turns an instant into the user's local calendar date, YYYY-MM-DD. */
export type LocalDateOf = (epochMs: number) => string;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

/** The box after a rating. `box` is null for a card never reviewed (it starts in box 1). */
export function nextBox(box: number | null, rating: FlashcardRating): number {
  const from = box ?? 1;
  switch (rating) {
    case 'again':
      return 1;
    case 'good':
      return Math.min(from + 1, LEITNER_MAX_BOX);
    case 'easy':
      return Math.min(from + 2, LEITNER_MAX_BOX);
  }
}

/** The interval in days of a box (1-based). */
export function intervalDays(box: number): number {
  const index = Math.min(Math.max(Math.trunc(box), 1), LEITNER_MAX_BOX) - 1;
  return LEITNER_INTERVAL_DAYS[index] ?? 0;
}

/** A local calendar date plus whole days, as YYYY-MM-DD (calendar arithmetic, DST-free). */
export function addDays(isoDate: string, days: number): string {
  const match = ISO_DATE.exec(isoDate);
  if (match === null) return isoDate;
  const utc =
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) + days * MS_PER_DAY;
  return new Date(utc).toISOString().slice(0, 10);
}

/**
 * Every reviewed card's box, review count, last review and due date, folded from the log in time
 * order (reviews with the same time keep their log order).
 */
export function deriveProgress(
  reviews: readonly CardReview[],
  localDate: LocalDateOf,
): Map<string, CardProgress> {
  const ordered = reviews
    .map((review, index) => ({ review, index }))
    .sort((a, b) => a.review.reviewedAt - b.review.reviewedAt || a.index - b.index);
  const boxes = new Map<string, { box: number; count: number; last: number }>();
  for (const { review } of ordered) {
    const was = boxes.get(review.cardId);
    boxes.set(review.cardId, {
      box: nextBox(was?.box ?? null, review.rating),
      count: (was?.count ?? 0) + 1,
      last: review.reviewedAt,
    });
  }
  const result = new Map<string, CardProgress>();
  for (const [cardId, { box, count, last }] of boxes) {
    result.set(cardId, {
      box,
      reviewCount: count,
      lastReviewedAt: last,
      dueDate: addDays(localDate(last), intervalDays(box)),
    });
  }
  return result;
}

/** New (never reviewed), learning (boxes 1 to 3) or mastered (boxes 4 and 5). */
export function cardState(progress: CardProgress | undefined): CardState {
  if (progress === undefined) return 'new';
  return progress.box >= MASTERED_FROM_BOX ? 'mastered' : 'learning';
}

/** True when a reviewed card is due on `today` (YYYY-MM-DD). New cards are not "due". */
export function isDue(progress: CardProgress | undefined, today: string): boolean {
  return progress !== undefined && progress.dueDate <= today;
}

export interface DeckCounts {
  readonly newCount: number;
  readonly learning: number;
  readonly mastered: number;
  readonly due: number;
}

/** New, learning, mastered and due-today counts of a deck's cards. */
export function deckCounts(
  cardIds: readonly string[],
  progress: ReadonlyMap<string, CardProgress>,
  today: string,
): DeckCounts {
  let newCount = 0;
  let learning = 0;
  let mastered = 0;
  let due = 0;
  for (const id of cardIds) {
    const card = progress.get(id);
    const state = cardState(card);
    if (state === 'new') newCount += 1;
    else if (state === 'learning') learning += 1;
    else mastered += 1;
    if (isDue(card, today)) due += 1;
  }
  return { newCount, learning, mastered, due };
}

/**
 * The cards of one study session (4b): due cards first, oldest due date first (then the longest
 * since last review, then deck order), then new cards in deck order; at most `size`.
 */
export function pickStudyCards(
  cardIds: readonly string[],
  progress: ReadonlyMap<string, CardProgress>,
  today: string,
  size: number = STUDY_SESSION_SIZE,
): string[] {
  const due: { id: string; card: CardProgress; order: number }[] = [];
  const fresh: string[] = [];
  cardIds.forEach((id, order) => {
    const card = progress.get(id);
    if (card === undefined) fresh.push(id);
    else if (card.dueDate <= today) due.push({ id, card, order });
  });
  due.sort(
    (a, b) =>
      (a.card.dueDate < b.card.dueDate ? -1 : a.card.dueDate > b.card.dueDate ? 1 : 0) ||
      a.card.lastReviewedAt - b.card.lastReviewedAt ||
      a.order - b.order,
  );
  return [...due.map((d) => d.id), ...fresh].slice(0, Math.max(0, Math.trunc(size)));
}
