/**
 * Practice question order and the Question of the Day pick (PROMPT 015). Pure and deterministic:
 * the same inputs and seed always give the same order, so tests can fix it. No clock and no
 * random source of its own: "now" and the seed are passed in.
 */

export const MS_PER_DAY = 86_400_000;

/** Questions not seen for this many days come first in a practice set (PROMPT 015, 2b). */
export const NOT_SEEN_WINDOW_DAYS = 7;

/** What practice needs to know about one question's history (from the practice log and simulations). */
export interface QuestionHistory {
  /** When the question was last answered, epoch ms. */
  readonly lastSeenAt: number;
  /** Whether that last answer was correct. */
  readonly lastCorrect: boolean;
}

/** FNV-1a, 32-bit: a stable string hash (the same on every device and every run). */
export function hashString(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** mulberry32: a small seeded random number generator returning numbers in [0, 1). */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** A shuffled copy (Fisher-Yates) in the order the seed gives. The input is not changed. */
export function seededShuffle<T>(values: readonly T[], seed: number): T[] {
  const copy = [...values];
  const random = seededRandom(seed);
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}

export type PracticeTier = 'not_recent' | 'last_wrong' | 'rest';

/**
 * Which group a question falls in: not seen in the last 7 days (or never), else last answered
 * wrong, else the rest.
 */
export function practiceTier(history: QuestionHistory | undefined, now: number): PracticeTier {
  if (history === undefined) return 'not_recent';
  if (history.lastSeenAt <= now - NOT_SEEN_WINDOW_DAYS * MS_PER_DAY) return 'not_recent';
  return history.lastCorrect ? 'rest' : 'last_wrong';
}

/**
 * The practice order of the candidate ids (duplicates removed): not seen in 7 days first, then
 * last answered wrong, then the rest, each group in the seed's random order. At most `size` ids.
 */
export function orderPracticeQuestions(
  candidateIds: readonly string[],
  history: ReadonlyMap<string, QuestionHistory>,
  now: number,
  seed: number,
  size: number,
): string[] {
  const unique = [...new Set(candidateIds)].sort();
  const groups: Record<PracticeTier, string[]> = { not_recent: [], last_wrong: [], rest: [] };
  for (const id of unique) groups[practiceTier(history.get(id), now)].push(id);
  const ordered = [
    ...seededShuffle(groups.not_recent, seed),
    ...seededShuffle(groups.last_wrong, (seed ^ 0x9e3779b9) >>> 0),
    ...seededShuffle(groups.rest, (seed ^ 0x85ebca6b) >>> 0),
  ];
  return ordered.slice(0, Math.max(0, Math.floor(size)));
}

/**
 * The Question of the Day: one id from the pool, picked by a stable hash of the exam id and the
 * local date, so it is the same all day on every device with the same content. Null if the pool
 * is empty.
 */
export function pickQuestionOfTheDay(
  poolIds: readonly string[],
  examId: string,
  isoDate: string,
): string | null {
  const pool = [...new Set(poolIds)].sort();
  if (pool.length === 0) return null;
  return pool[hashString(`${examId}:${isoDate}`) % pool.length]!;
}
