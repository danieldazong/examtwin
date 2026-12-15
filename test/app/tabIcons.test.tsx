import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { describe, expect, it } from '@jest/globals';
import { screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { ICONS, type IconName } from '@/components';
import { lightColors, spacing } from '@/theme/tokens';

import { renderApp } from './renderApp';

/**
 * PROMPT 010.1: on a phone the tab icons drew as slivers ("1", "ı", "⁞") because the pill around
 * each icon was wider than the box React Navigation draws tab icons in. These tests use the real
 * tab layout and the real MaterialIcons glyph map (nothing about icons is mocked).
 */

type AnyStyle = Parameters<typeof StyleSheet.flatten>[0];
const flat = (style: unknown) => StyleSheet.flatten(style as AnyStyle) ?? {};

const TAB_ICONS: Record<'home' | 'exams' | 'practice' | 'flashcards' | 'progress', IconName> = {
  home: 'home',
  exams: 'exams',
  practice: 'practice',
  flashcards: 'flashcards',
  progress: 'progress',
};
const TABS = Object.keys(TAB_ICONS) as (keyof typeof TAB_ICONS)[];
const STATES = ['focused', 'unfocused'] as const;

function glyphFor(name: IconName): string {
  const code = MaterialIcons.getRawGlyphMap()[ICONS[name]];
  if (typeof code !== 'number') throw new Error(`no numeric glyph for ${name}`);
  return String.fromCodePoint(code);
}

/** The rendered text of an icon: the glyph character drawn in the icon font. */
const glyphText = (icon: { props: { children?: unknown } }) =>
  ([] as unknown[]).concat(icon.props.children)[0];

interface HostNode {
  readonly props: { readonly style?: unknown };
  readonly parent: HostNode | null;
}

/** The nearest ancestor that sets a numeric width: the box React Navigation draws the icon in. */
function iconBox(node: HostNode) {
  for (let current = node.parent; current !== null; current = current.parent) {
    const style = flat(current.props.style);
    if (typeof style.width === 'number' && typeof style.height === 'number') return style;
  }
  throw new Error('no sized ancestor found');
}

describe('tab bar icons', () => {
  it('render our Icon with the semantic name of each tab, in the bundled icon font', async () => {
    await renderApp({ seed: { examId: 'fake' } });
    expect(await screen.findByTestId('tab-home')).toBeTruthy();
    for (const tab of TABS) {
      for (const state of STATES) {
        const icon = screen.getByTestId(`tab-icon-${tab}-${state}`, {
          includeHiddenElements: true,
        });
        expect(glyphText(icon)).toBe(glyphFor(TAB_ICONS[tab]));
        expect(flat(icon.props.style).fontFamily).toBe(MaterialIcons.getFontFamily());
        expect(flat(icon.props.style).fontSize).toBe(22);
      }
    }
  });

  it('use the primary colour in a yellow pill when focused, and onSurfaceVariant otherwise', async () => {
    await renderApp({ seed: { examId: 'fake' } });
    expect(await screen.findByTestId('tab-home')).toBeTruthy();
    const opts = { includeHiddenElements: true };
    for (const tab of TABS) {
      const focused = screen.getByTestId(`tab-icon-${tab}-focused`, opts);
      const unfocused = screen.getByTestId(`tab-icon-${tab}-unfocused`, opts);
      expect(flat(focused.props.style).color).toBe(lightColors.primary);
      expect(flat(unfocused.props.style).color).toBe(lightColors.onSurfaceVariant);
      expect(
        flat(screen.getByTestId(`tab-icon-pill-${tab}-focused`, opts).props.style).backgroundColor,
      ).toBe(lightColors.accentContainer);
      expect(
        flat(screen.getByTestId(`tab-icon-pill-${tab}-unfocused`, opts).props.style)
          .backgroundColor,
      ).toBe('transparent');
    }
  });

  it('fit inside the box the tab bar draws them in, so the glyph is never squeezed', async () => {
    await renderApp({ seed: { examId: 'fake' } });
    expect(await screen.findByTestId('tab-home')).toBeTruthy();
    const opts = { includeHiddenElements: true };
    for (const tab of TABS) {
      for (const state of STATES) {
        const pill = screen.getByTestId(`tab-icon-pill-${tab}-${state}`, opts);
        const pillStyle = flat(pill.props.style);
        // The pill holds the 22pt glyph plus the design's horizontal padding (px-gutter-md).
        expect(pillStyle.width).toBe(22 + spacing.md * 2);
        const box = iconBox(pill as unknown as HostNode);
        expect(box.width).toBeGreaterThanOrEqual(pillStyle.width as number);
        expect(box.height).toBeGreaterThanOrEqual(pillStyle.height as number);
      }
    }
  });
});
