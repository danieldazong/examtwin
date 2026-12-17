import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';
import { StyleSheet, type ViewStyle } from 'react-native';

import { ExamFooter } from '@/screens/exam/ExamFooter';
import {
  ESTIMATE_NAV_ICONS_MIN_WIDTH,
  ESTIMATE_TOOL_LABELS_MIN_WIDTH,
  estimateFooterMode,
  fitFooterMode,
  type FooterSizes,
} from '@/screens/exam/footerFit';
import { appStrings } from '@/strings';
import { layout, spacing } from '@/theme/tokens';

import { renderWithTheme } from '../components/renderWithTheme';
import { textWidth } from '../helpers/textWidth';

/*
 * The question screen footer must fit inside the screen from 320 pt up (PROMPT 012.2). Since
 * PROMPT 014 the footer measures its row and its words on the device (onLayout); Jest has no layout
 * engine, so the tests send those measurements as layout events, with each word's width taken from
 * the bundled font files. The fit itself is still checked as a CALCULATION: each control's narrowest width
 * comes from its rendered styles plus its text measured from the bundled font files (kerning
 * ignored, so text is counted 3% wider), and the row must fit the width with equal padding.
 */

const e = appStrings.exam;
const HIDDEN = { includeHiddenElements: true } as const;
const TEXT_MARGIN = 1.03;
const NAV_ICON = 22;
const TOOL_ICON = 20;

type Flat = ViewStyle & { gap?: number; minWidth?: number; minHeight?: number };
const flat = (id: string): Flat =>
  (StyleSheet.flatten(screen.getByTestId(id).props.style as ViewStyle) ?? {}) as Flat;
const num = (value: unknown) => (typeof value === 'number' ? value : 0);
const has = (id: string) => screen.queryByTestId(id, HIDDEN) !== null;

async function renderFooter(width: number, calculatorAllowed = true) {
  const handlers = {
    onPrevious: jest.fn(),
    onCalculator: jest.fn(),
    onReview: jest.fn(),
    onNext: jest.fn(),
  };
  await renderWithTheme(
    <ExamFooter
      width={width}
      calculatorAllowed={calculatorAllowed}
      previousDisabled={false}
      {...handlers}
    />,
  );
  return handlers;
}

/** The narrowest a Previous or Next button can be without cutting its content. */
function navMin(id: string, label: string): number {
  const style = flat(id);
  const icon = has(`${id}-icon`) ? NAV_ICON + num(style.gap) : 0;
  return (
    2 * num(style.paddingHorizontal) +
    2 * num(style.borderWidth) +
    icon +
    textWidth(label, 'labelMd') * TEXT_MARGIN
  );
}

/** The width of a Calculator or Review tab. */
function toolWidth(id: string, label: string): number {
  const style = flat(id);
  const content = has(`${id}-label`)
    ? Math.max(TOOL_ICON, textWidth(label, 'labelSm') * TEXT_MARGIN)
    : TOOL_ICON;
  return Math.max(
    num(style.minWidth),
    2 * num(style.paddingHorizontal) + 2 * num(style.borderWidth) + content,
  );
}

function budget(width: number) {
  const row = flat('exam-footer');
  const left = num(row.paddingLeft ?? row.paddingHorizontal);
  const right = num(row.paddingRight ?? row.paddingHorizontal);
  const tools =
    toolWidth('exam-calculator', e.calculator) +
    num(flat('exam-tools').gap) +
    toolWidth('exam-review', e.review);
  const nav = Math.max(navMin('exam-previous', e.previous), navMin('exam-next', e.next));
  const share = (width - left - right - 2 * num(row.gap) - tools) / 2;
  return {
    left,
    right,
    tools,
    nav,
    share,
    total: left + right + 2 * num(row.gap) + tools + 2 * nav,
  };
}

/**
 * Sends the layout events a phone would: the row's width, and each hidden word's width measured
 * from the bundled fonts (3% wider for kerning), times a text scale for large accessibility text.
 */
async function measure(width: number, textScale = 1) {
  const words = [
    ['previous', e.previous, 'labelMd'],
    ['next', e.next, 'labelMd'],
    ['calculator', e.calculator, 'labelSm'],
    ['review', e.review, 'labelSm'],
  ] as const;
  for (const [key, text, variant] of words) {
    await fireEvent(screen.getByTestId(`exam-footer-probe-${key}`, HIDDEN), 'layout', {
      nativeEvent: {
        layout: {
          x: 0,
          y: 0,
          height: 18,
          width: textWidth(text, variant) * TEXT_MARGIN * textScale,
        },
      },
    });
  }
  await fireEvent(screen.getByTestId('exam-footer'), 'layout', {
    nativeEvent: { layout: { x: 0, y: 0, height: 76, width } },
  });
}

const shown = () => ({
  toolLabels: has('exam-calculator-label'),
  navIcons: has('exam-previous-icon'),
});

const SIZES: FooterSizes = {
  gap: spacing.sm,
  navPaddingX: spacing.sm,
  navIconGap: spacing.xs,
  navIcon: NAV_ICON,
  toolPaddingX: spacing.sm,
  toolIcon: TOOL_ICON,
  toolMinWidth: layout.minTouchTarget,
  border: 1,
};

describe('exam footer fit (PROMPT 012.2, a calculation; measured since PROMPT 014)', () => {
  it.each([320, 375, 393])('fits at %i pt with equal left and right padding', async (width) => {
    await renderFooter(width);
    await measure(width);
    const b = budget(width);
    expect(b.left).toBe(b.right);
    expect(b.left).toBeGreaterThan(0);
    expect(b.total).toBeLessThanOrEqual(width);
    expect(b.share).toBeGreaterThanOrEqual(b.nav);
    // Every control keeps a 44 pt target.
    expect(b.share).toBeGreaterThanOrEqual(44);
    for (const id of ['exam-previous', 'exam-calculator', 'exam-review', 'exam-next']) {
      expect(flat(id).minHeight).toBeGreaterThanOrEqual(44);
    }
    for (const id of ['exam-calculator', 'exam-review']) {
      expect(flat(id).minWidth).toBeGreaterThanOrEqual(44);
    }
    // Previous and Next share the free width equally.
    expect(flat('exam-previous').flex).toBe(1);
    expect(flat('exam-next').flex).toBe(1);
  });

  it('would not fit with every label at the widths where it drops text', async () => {
    // The first-render estimate is needed, not arbitrary: just below it, the fuller footer is
    // too wide.
    await renderFooter(ESTIMATE_TOOL_LABELS_MIN_WIDTH);
    const full = budget(ESTIMATE_TOOL_LABELS_MIN_WIDTH);
    expect(full.total).toBeLessThanOrEqual(ESTIMATE_TOOL_LABELS_MIN_WIDTH);
    expect(full.total).toBeGreaterThan(375);
  });

  it('first render (before measuring): labels from 390 pt, icons only below, no chevrons below 360 pt', async () => {
    expect(estimateFooterMode(393)).toEqual({ toolLabels: true, navIcons: true });
    expect(estimateFooterMode(ESTIMATE_TOOL_LABELS_MIN_WIDTH)).toEqual({
      toolLabels: true,
      navIcons: true,
    });
    expect(estimateFooterMode(389)).toEqual({ toolLabels: false, navIcons: true });
    expect(estimateFooterMode(375)).toEqual({ toolLabels: false, navIcons: true });
    expect(estimateFooterMode(ESTIMATE_NAV_ICONS_MIN_WIDTH)).toEqual({
      toolLabels: false,
      navIcons: true,
    });
    expect(estimateFooterMode(359)).toEqual({ toolLabels: false, navIcons: false });
    expect(estimateFooterMode(320)).toEqual({ toolLabels: false, navIcons: false });

    await renderFooter(375);
    expect(screen.queryByTestId('exam-calculator-label')).toBeNull();
    expect(screen.getByTestId('exam-previous-icon', HIDDEN)).toBeTruthy();
    // Icons only, but they still say what they do.
    expect(screen.getByTestId('exam-calculator').props.accessibilityLabel).toBe(e.calculatorLabel);
    expect(screen.getByTestId('exam-review').props.accessibilityLabel).toBe(e.reviewLabel);
  });

  it('keeps the words Previous and Next at 320 pt, and every control works', async () => {
    const handlers = await renderFooter(320);
    await measure(320);
    expect(screen.queryByTestId('exam-previous-icon', HIDDEN)).toBeNull();
    expect(screen.getByText(e.previous)).toBeTruthy();
    expect(screen.getByText(e.next)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('exam-previous'));
    await fireEvent.press(screen.getByTestId('exam-calculator'));
    await fireEvent.press(screen.getByTestId('exam-review'));
    await fireEvent.press(screen.getByTestId('exam-next'));
    expect(Object.values(handlers).map((h) => h.mock.calls.length)).toEqual([1, 1, 1, 1]);
  });

  it('fits without the calculator too (exams that do not allow one)', async () => {
    await renderFooter(320, false);
    expect(screen.queryByTestId('exam-calculator')).toBeNull();
    const row = flat('exam-footer');
    const used =
      2 * num(row.paddingHorizontal) +
      2 * num(row.gap) +
      toolWidth('exam-review', e.review) +
      2 * navMin('exam-previous', e.previous);
    expect(used).toBeLessThanOrEqual(320);
  });
});

describe('measured on the device (PROMPT 014)', () => {
  it.each([
    [393, { toolLabels: true, navIcons: true }],
    [375, { toolLabels: false, navIcons: true }],
    [320, { toolLabels: false, navIcons: false }],
  ])(
    'at %i pt the measurement agrees with the first render, so nothing flickers',
    async (width, mode) => {
      await renderFooter(width);
      const before = shown();
      expect(before).toEqual(mode);
      await measure(width);
      expect(shown()).toEqual(before);
    },
  );

  it('shows everything when the measured row fits it, even on a phone the estimate doubted', async () => {
    // A tablet-like 600 pt row and a 389 pt row whose words measure narrower than estimated.
    await renderFooter(600);
    await measure(600);
    expect(shown()).toEqual({ toolLabels: true, navIcons: true });
    await renderFooter(389);
    expect(shown()).toEqual({ toolLabels: false, navIcons: true });
    await measure(389, 0.9);
    expect(shown()).toEqual({ toolLabels: true, navIcons: true });
  });

  it('with large text drops the tool labels first, then the chevrons, at any width', async () => {
    await renderFooter(430);
    await measure(430);
    expect(shown()).toEqual({ toolLabels: true, navIcons: true });
    await measure(430, 1.6);
    expect(shown()).toEqual({ toolLabels: false, navIcons: true });
    await measure(430, 2.6);
    expect(shown()).toEqual({ toolLabels: false, navIcons: false });
    // The words always stay.
    expect(screen.getByText(e.previous)).toBeTruthy();
    expect(screen.getByText(e.next)).toBeTruthy();
  });

  it('keeps the estimate until every word and the row are measured', async () => {
    await renderFooter(320);
    await fireEvent(screen.getByTestId('exam-footer'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, height: 76, width: 600 } },
    });
    // Row measured, words not yet: still the 320 pt estimate.
    expect(shown()).toEqual({ toolLabels: false, navIcons: false });
  });

  it('fitFooterMode picks the fullest mode that fits and agrees with the rendered budget', async () => {
    const words = {
      previous: textWidth(e.previous, 'labelMd') * TEXT_MARGIN,
      next: textWidth(e.next, 'labelMd') * TEXT_MARGIN,
      calculator: textWidth(e.calculator, 'labelSm') * TEXT_MARGIN,
      review: textWidth(e.review, 'labelSm') * TEXT_MARGIN,
    };
    for (const width of [320, 375, 393]) {
      await renderFooter(width);
      await measure(width);
      const b = budget(width);
      const available = width - b.left - b.right;
      expect(fitFooterMode(available, words, true, SIZES)).toEqual(shown());
      expect(b.total - b.left - b.right).toBeLessThanOrEqual(available);
    }
    // Nothing fits at all: the narrowest mode, never a crash.
    expect(fitFooterMode(100, words, true, SIZES)).toEqual({ toolLabels: false, navIcons: false });
    // Without the calculator there is more room.
    expect(fitFooterMode(375 - 32, words, false, SIZES).toolLabels).toBe(true);
  });
});
