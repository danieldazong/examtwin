import { describe, expect, it } from '@jest/globals';

import { lightColors, type ColorTokens } from '@/theme/tokens';

/*
 * WCAG 2.2 contrast checks for every intended foreground/background token pair (D28).
 * - text: normal text, needs 4.5:1 (1.4.3)
 * - large: large text (18.66 px bold or 24 px and up), needs 3:1
 * - icon: meaningful icons and other graphics, need 3:1 (1.4.11)
 * Pairs that fail in the approved design are listed in KNOWN_FAILURES and reported to the owner;
 * the design colours are not changed without approval.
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
  ['onSurfaceVariant', 'surfaceCard', 'icon', 'grey icons on cards'],
  ['accent', 'primary', 'icon', 'timer icon on the hero card'],
  ['streak', 'streakContainer', 'icon', 'fire icon in the streak badge'],
  ['primary', 'outline', 'icon', 'navy progress fill on its track'],
  ['success', 'outline', 'icon', 'green score ring on its track'],
  ['outlineStrong', 'surfaceCard', 'icon', 'unselected radio icon (paywall plans)'],
  ['accent', 'outline', 'icon', 'yellow progress fill on its track'],
  ['outline', 'surfaceCard', 'icon', 'hairline borders of cards and options'],
];

/**
 * Design pairs below the minimum, reported to the owner with a proposed adjustment (see the
 * PROMPT 009 report and docs/DEVELOPMENT_STATUS.md). Do not add to this list without approval.
 */
const KNOWN_FAILURES: readonly string[] = [
  'outlineStrong/surfaceCard',
  'accent/outline',
  'outline/surfaceCard',
];

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of an opaque #RRGGBB colour. */
function luminance(hex: string): number {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (match === null) throw new Error(`not an opaque #RRGGBB colour: ${hex}`);
  const [r, g, b] = [match[1]!, match[2]!, match[3]!].map((part) => channel(parseInt(part, 16)));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrastRatio(foreground: string, background: string): number {
  const a = luminance(foreground);
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const key = (fg: Token, bg: Token) => `${fg}/${bg}`;

describe('WCAG contrast of the light theme tokens (D28)', () => {
  it('computes known reference ratios', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 5);
    expect(contrastRatio('#777777', '#FFFFFF')).toBeCloseTo(4.48, 2);
  });

  it.each(PAIRS.filter(([fg, bg]) => !KNOWN_FAILURES.includes(key(fg, bg))))(
    '%s on %s (%s: %s) meets the minimum',
    (fg, bg, kind) => {
      expect(contrastRatio(lightColors[fg], lightColors[bg])).toBeGreaterThanOrEqual(MINIMUM[kind]);
    },
  );

  it('fails only on the known design pairs awaiting an owner decision', () => {
    const failing = PAIRS.filter(
      ([fg, bg, kind]) => contrastRatio(lightColors[fg], lightColors[bg]) < MINIMUM[kind],
    ).map(([fg, bg]) => key(fg, bg));
    expect(failing).toEqual([...KNOWN_FAILURES]);
  });

  it('lists no pair twice', () => {
    const keys = PAIRS.map(([fg, bg, kind]) => `${key(fg, bg)}:${kind}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
