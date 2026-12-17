import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';
import { StyleSheet, type ViewStyle } from 'react-native';

import {
  ExamFooter,
  footerMode,
  NAV_ICONS_MIN_WIDTH,
  TOOL_LABELS_MIN_WIDTH,
} from '@/screens/exam/ExamFooter';
import { appStrings } from '@/strings';

import { renderWithTheme } from '../components/renderWithTheme';
import { textWidth } from '../helpers/textWidth';

/*
 * The question screen footer must fit inside the screen from 320 pt up (PROMPT 012.2). Jest has no
 * layout engine, so this is a CALCULATION, not a measured layout: each control's narrowest width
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

describe('exam footer fit (PROMPT 012.2, a calculation)', () => {
  it.each([320, 375, 393])('fits at %i pt with equal left and right padding', async (width) => {
    await renderFooter(width);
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
    // The thresholds are needed, not arbitrary: just below each, the fuller footer is too wide.
    await renderFooter(TOOL_LABELS_MIN_WIDTH);
    const full = budget(TOOL_LABELS_MIN_WIDTH);
    expect(full.total).toBeLessThanOrEqual(TOOL_LABELS_MIN_WIDTH);
    expect(full.total).toBeGreaterThan(375);
  });

  it('shows the labels from 390 pt, icons only below, and hides the chevrons below 360 pt', async () => {
    expect(footerMode(393)).toEqual({ toolLabels: true, navIcons: true });
    expect(footerMode(TOOL_LABELS_MIN_WIDTH)).toEqual({ toolLabels: true, navIcons: true });
    expect(footerMode(389)).toEqual({ toolLabels: false, navIcons: true });
    expect(footerMode(375)).toEqual({ toolLabels: false, navIcons: true });
    expect(footerMode(NAV_ICONS_MIN_WIDTH)).toEqual({ toolLabels: false, navIcons: true });
    expect(footerMode(359)).toEqual({ toolLabels: false, navIcons: false });
    expect(footerMode(320)).toEqual({ toolLabels: false, navIcons: false });

    await renderFooter(375);
    expect(screen.queryByTestId('exam-calculator-label')).toBeNull();
    expect(screen.getByTestId('exam-previous-icon', HIDDEN)).toBeTruthy();
    // Icons only, but they still say what they do.
    expect(screen.getByTestId('exam-calculator').props.accessibilityLabel).toBe(e.calculatorLabel);
    expect(screen.getByTestId('exam-review').props.accessibilityLabel).toBe(e.reviewLabel);
  });

  it('keeps the words Previous and Next at 320 pt, and every control works', async () => {
    const handlers = await renderFooter(320);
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
