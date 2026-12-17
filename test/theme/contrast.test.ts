import { describe, expect, it } from '@jest/globals';

import { lightColors, type ColorTokens } from '@/theme/tokens';

import { contrastRatio } from '../helpers/contrast';

/*
 * WCAG 2.2 contrast checks for every intended foreground/background token pair (D28).
 * - text: normal text, needs 4.5:1 (1.4.3)
 * - large: large text (18.66 px bold or 24 px and up), needs 3:1
 * - icon: meaningful icons and other graphics, need 3:1 (1.4.11)
 * Design pairs below the minimum may only be listed in ACCEPTED_EXCEPTIONS, with the owner's
 * approval and a reason (D28). Any other failing pair fails this test.
 */

type Token = keyof ColorTokens;
type Kind = 'text' | 'large' | 'icon';

const MINIMUM: Record<Kind, number> = { text: 4.5, large: 3, icon: 3 };

/** [foreground, background, kind, where the designs use it] */
const PAIRS: readonly (readonly [Token, Token, Kind, string])[] = [
  // Body text on the canvas and on cards
  ['onSurface', 'surface', 'text', 'body text on the canvas'],
  ['onSurface', 'surfaceCard', 'text', 'body text and questions on cards'],
  ['onSurfaceVariant', 'surface', 'text', 'secondary text on the canvas'],
  ['onSurfaceVariant', 'surfaceCard', 'text', 'secondary text on cards'],
  ['primary', 'surface', 'text', 'navy headings and labels on the canvas'],
  ['primary', 'surfaceCard', 'text', 'navy headings, links and outline buttons on cards'],
  // Filled roles
  ['onPrimary', 'primary', 'text', 'secondary button, selected option, hero card'],
  ['accent', 'primary', 'text', '"In progress" label on the hero card'],
  ['onAccent', 'accent', 'text', 'primary yellow button, selected option letter'],
  ['onPrimaryContainer', 'primaryContainer', 'text', 'timer chip, neutral badge, soft button'],
  ['primary', 'primaryContainer', 'text', 'timer digits in the timer chip'],
  ['onSurfaceVariant', 'primaryContainer', 'text', 'secondary text on soft surfaces'],
  ['onAccentContainer', 'accentContainer', 'text', 'flagged toggle, accent badge'],
  ['onSuccess', 'success', 'text', 'correct option letter'],
  ['onSuccessContainer', 'successContainer', 'text', 'correct option text and success badge'],
  ['onError', 'error', 'text', 'wrong option letter'],
  ['onErrorContainer', 'errorContainer', 'text', 'wrong option text and error badge'],
  ['streak', 'streakContainer', 'text', 'streak badge'],
  ['success', 'surfaceCard', 'text', 'success text on cards (readiness, domain scores)'],
  ['error', 'surfaceCard', 'text', 'error text on cards'],
  ['streak', 'surfaceCard', 'text', 'streak text on cards'],
  // Icons and graphics
  ['success', 'successContainer', 'icon', 'check icon on a correct option'],
  ['error', 'errorContainer', 'icon', 'cross icon on a wrong option'],
  ['primary', 'surfaceCard', 'icon', 'navy icons on cards'],
  [
    'onSurfaceVariant',
    'surfaceCard',
    'icon',
    'grey icons on cards, and the unselected radio icon on paywall plan cards (D28)',
  ],
  ['accent', 'primary', 'icon', 'timer icon on the hero card'],
  ['streak', 'streakContainer', 'icon', 'fire icon in the streak badge'],
  ['primary', 'outline', 'icon', 'navy progress fill on its track'],
  ['success', 'outline', 'icon', 'green score ring on its track'],
  ['error', 'outline', 'icon', 'red progress fill on its track'],
  ['accent', 'outline', 'icon', 'yellow progress fill on its track (needs a visible value label)'],
  ['outline', 'surfaceCard', 'icon', 'hairline borders of cards and options'],
  // Exam screen and review grid (PROMPT 012)
  [
    'onAccentContainer',
    'accentContainer',
    'icon',
    'warning icon and flag icon on yellow (timer, flag)',
  ],
  ['onErrorContainer', 'errorContainer', 'icon', 'warning icon in the last 5 minutes'],
  ['onAccent', 'accent', 'icon', 'flag badge on a review grid cell and in its legend'],
  ['onPrimary', 'primary', 'icon', 'check in the Answered legend; minutes-left pill border'],
  ['error', 'surfaceCard', 'icon', 'border of the destructive button (Leave anyway, D39)'],
  // Results, Exams and Home cards (PROMPT 013)
  ['primaryContainer', 'primary', 'text', 'answered count on the in-progress hero card'],
  ['primary', 'primaryContainer', 'icon', 'clock and info icons in soft pills and notes'],
  ['primary', 'accentContainer', 'icon', 'chevron on the weakest domain row'],
];

/**
 * Pairs below the minimum that the owner accepted on 2026-12-15 (D28), each with its reason.
 * Do not add to this list without the owner's approval and a new D28 entry.
 */
const ACCEPTED_EXCEPTIONS: Readonly<Record<string, string>> = {
  'accent/outline':
    'The yellow fill is only allowed when the bar or ring also shows its value as visible text, so ' +
    'the graphic is not the only way to read it. Enforced by the ProgressBar and ProgressRing types.',
  'outline/surfaceCard':
    'Hairline borders of cards and options are decorative: the content and shadow identify them. A ' +
    'border that carries meaning must reach 3:1 or have a second cue such as an icon or text.',
};

const key = (fg: Token, bg: Token) => `${fg}/${bg}`;

/** The pairs below their minimum, as "fg/bg", in list order. */
function failingPairs(pairs: readonly (readonly [Token, Token, Kind, string])[]): string[] {
  return pairs
    .filter(([fg, bg, kind]) => contrastRatio(lightColors[fg], lightColors[bg]) < MINIMUM[kind])
    .map(([fg, bg]) => key(fg, bg));
}

describe('WCAG contrast of the light theme tokens (D28)', () => {
  it('computes known reference ratios', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 5);
    expect(contrastRatio('#777777', '#FFFFFF')).toBeCloseTo(4.48, 2);
  });

  it.each(PAIRS.filter(([fg, bg]) => !(key(fg, bg) in ACCEPTED_EXCEPTIONS)))(
    '%s on %s (%s: %s) meets the minimum',
    (fg, bg, kind) => {
      expect(contrastRatio(lightColors[fg], lightColors[bg])).toBeGreaterThanOrEqual(MINIMUM[kind]);
    },
  );

  it('fails only on the accepted exceptions, each still listed and still failing', () => {
    expect(failingPairs(PAIRS)).toEqual(Object.keys(ACCEPTED_EXCEPTIONS));
  });

  it('gives every accepted exception a reason', () => {
    for (const reason of Object.values(ACCEPTED_EXCEPTIONS))
      expect(reason.length).toBeGreaterThan(40);
  });

  it('would catch a new failing pair that is not an accepted exception', () => {
    const withNewFailure = [...PAIRS, ['outlineStrong', 'surfaceCard', 'icon', 'example'] as const];
    expect(failingPairs(withNewFailure)).not.toEqual(Object.keys(ACCEPTED_EXCEPTIONS));
    expect(failingPairs(withNewFailure)).toContain('outlineStrong/surfaceCard');
  });

  it('lists no pair twice', () => {
    const keys = PAIRS.map(([fg, bg, kind]) => `${key(fg, bg)}:${kind}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
