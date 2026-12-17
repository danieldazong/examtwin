import type { AttemptResultItem } from '@/data/services/attemptResult';
import { appStrings } from '@/strings';

/*
 * The answer review's statuses and filters (PROMPT 013, step 3). Pure. Statuses come from the
 * stored result, so they match the score even if the content changed later. Unscored questions
 * are reviewed like any other: nothing here can tell them apart.
 */

export type ReviewStatus = 'correct' | 'incorrect' | 'unanswered';
export type ReviewFilter = 'all' | 'incorrect' | 'unanswered' | 'flagged';
export const REVIEW_FILTERS: readonly ReviewFilter[] = [
  'all',
  'incorrect',
  'unanswered',
  'flagged',
];

export function reviewStatus(item: AttemptResultItem): ReviewStatus {
  if (item.selectedIndex === null) return 'unanswered';
  return item.isCorrect ? 'correct' : 'incorrect';
}

export function matchesFilter(item: AttemptResultItem, filter: ReviewFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'incorrect':
      return reviewStatus(item) === 'incorrect';
    case 'unanswered':
      return reviewStatus(item) === 'unanswered';
    case 'flagged':
      return item.flagged;
  }
}

/** The items a filter shows, in exam order. */
export function filterItems(
  items: readonly AttemptResultItem[],
  filter: ReviewFilter,
): readonly AttemptResultItem[] {
  return items.filter((item) => matchesFilter(item, filter));
}

/** "Question 12, incorrect, flagged": the status in words, never colour alone. */
export function itemLabel(item: AttemptResultItem): string {
  const s = appStrings.review;
  return s.itemLabel(item.position, s.status[reviewStatus(item)], item.flagged);
}

/** The first line of a stem for the list, cut at a word near `max` characters. */
export function stemStart(stem: string, max = 90): string {
  const flat = stem.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
