import { describe, expect, it } from '@jest/globals';

import {
  median,
  progressOf,
  seedLargeProgressData,
  setup,
  timeRuns,
} from '../test/data/progressSetup';

/*
 * `npm run bench` (PROMPT 018, step 1a): the precise timing of the measured paths, kept out of
 * `npm run check` and CI because tight timing assertions failed at random under load. It prints
 * the median and the full range of each path and asserts nothing about time. Data: as the PROMPT
 * 017 2g test (20 submitted simulations, 2,000 practice answers, 5,000 flashcard reviews).
 * Run it at each milestone check and record the numbers in docs/TESTING.md.
 */

const RUNS = 15;

function report(label: string, times: readonly number[]): void {
  const sorted = [...times].sort((a, b) => a - b);
  process.stdout.write(
    `${label}: median ${median(times).toFixed(1)} ms, range ${sorted[0]!.toFixed(1)} to ` +
      `${sorted[sorted.length - 1]!.toFixed(1)} ms over ${times.length} runs\n`,
  );
}

describe('bench', () => {
  it('times the Progress build and the Leitner deck reads', async () => {
    const t = await setup();
    seedLargeProgressData(t);
    progressOf(t); // warms the code paths, as the 2g test did

    const progress = timeRuns(RUNS, () => {
      expect(progressOf(t).questionsAnswered).toBe(20 * 90 + 2000);
    });
    report('Progress build (2g data)', progress);

    const decks = timeRuns(RUNS, () => {
      expect(t.app.flashcards.decks('ptce').ok).toBe(true);
    });
    report('Flashcard decks, Leitner over 5,000 reviews', decks);

    const session = timeRuns(RUNS, () => {
      const built = t.app.flashcards.buildSession('ptce', {
        kind: 'domain',
        domainId: 'medications',
      });
      expect(built.ok).toBe(true);
    });
    report('Flashcard session build, Leitner over 5,000 reviews', session);
  });
});
