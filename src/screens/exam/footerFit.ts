/*
 * Which parts of the exam footer fit (PROMPT 014, replacing PROMPT 012.2's fixed thresholds).
 * The footer measures its real row and the real width of its four words on the device (onLayout),
 * then shows the fullest version that fits:
 *   1. everything;
 *   2. Calculator and Review as icons only (their accessibility labels stay);
 *   3. also no chevrons on Previous and Next (the words always stay).
 * Pure: the screen passes the measured widths and the layout sizes it draws with.
 */

export interface FooterMode {
  readonly toolLabels: boolean;
  readonly navIcons: boolean;
}

/** The measured width of each word, in points, at the current text size. */
export interface FooterTextWidths {
  readonly previous: number;
  readonly next: number;
  readonly calculator: number;
  readonly review: number;
}

/** The fixed sizes the footer draws with (from the theme). */
export interface FooterSizes {
  /** Gap between Previous, the tools and Next, and between the two tools. */
  readonly gap: number;
  readonly navPaddingX: number;
  readonly navIconGap: number;
  readonly navIcon: number;
  readonly toolPaddingX: number;
  readonly toolIcon: number;
  readonly toolMinWidth: number;
  readonly border: number;
}

export const FOOTER_MODES: readonly FooterMode[] = [
  { toolLabels: true, navIcons: true },
  { toolLabels: false, navIcons: true },
  { toolLabels: false, navIcons: false },
];

/** The narrowest a Previous or Next button can be without cutting its content. */
function navWidth(text: number, icon: boolean, sizes: FooterSizes): number {
  return (
    2 * sizes.navPaddingX + 2 * sizes.border + (icon ? sizes.navIcon + sizes.navIconGap : 0) + text
  );
}

/** A Calculator or Review tab: icon over an optional label, never narrower than its minimum. */
function toolWidth(text: number, label: boolean, sizes: FooterSizes): number {
  const content = label ? Math.max(sizes.toolIcon, text) : sizes.toolIcon;
  return Math.max(sizes.toolMinWidth, 2 * sizes.toolPaddingX + 2 * sizes.border + content);
}

/** The width a footer mode needs inside the row's padding. */
export function footerWidthNeeded(
  mode: FooterMode,
  texts: FooterTextWidths,
  calculatorAllowed: boolean,
  sizes: FooterSizes,
): number {
  const tools =
    (calculatorAllowed ? toolWidth(texts.calculator, mode.toolLabels, sizes) + sizes.gap : 0) +
    toolWidth(texts.review, mode.toolLabels, sizes);
  // Previous and Next share the free width equally, so both get the wider one's width.
  const nav = Math.max(
    navWidth(texts.previous, mode.navIcons, sizes),
    navWidth(texts.next, mode.navIcons, sizes),
  );
  return tools + 2 * sizes.gap + 2 * nav;
}

/**
 * The fullest mode that fits the available width (the row minus its padding). When even the
 * narrowest does not fit (very large text), the narrowest is used and the words shrink to fit.
 */
export function fitFooterMode(
  available: number,
  texts: FooterTextWidths,
  calculatorAllowed: boolean,
  sizes: FooterSizes,
): FooterMode {
  const fitting = FOOTER_MODES.find(
    (mode) => footerWidthNeeded(mode, texts, calculatorAllowed, sizes) <= available,
  );
  return fitting ?? FOOTER_MODES[FOOTER_MODES.length - 1]!;
}

/*
 * The first render's guess, before anything is measured: the PROMPT 012.2 widths, calculated from
 * the bundled fonts at the default text size. It is right on every phone width at the default text
 * size, so the footer does not visibly change when the measurement arrives; the measurement
 * corrects it otherwise (a larger text size, a different font).
 */
export const ESTIMATE_TOOL_LABELS_MIN_WIDTH = 390;
export const ESTIMATE_NAV_ICONS_MIN_WIDTH = 360;

export function estimateFooterMode(windowWidth: number): FooterMode {
  return {
    toolLabels: windowWidth >= ESTIMATE_TOOL_LABELS_MIN_WIDTH,
    navIcons: windowWidth >= ESTIMATE_NAV_ICONS_MIN_WIDTH,
  };
}
