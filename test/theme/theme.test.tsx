import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, render, renderHook, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import '../helpers/preloadReactNative';
import { allowConsole, consoleCalls } from '../setup/consoleGuard';

import { fontAssets, fontFaces } from '@/theme/fonts';
import { lightTheme } from '@/theme/theme';
import { ThemeProvider, useTheme } from '@/theme/ThemeProvider';
import { lightColors, typeScale, type TextVariant } from '@/theme/tokens';

const mockUseFonts = jest.fn<() => [boolean, Error | null]>();

jest.mock('expo-font', () => ({ useFonts: () => mockUseFonts() }));

// Imported after the mock above is registered (jest.mock is hoisted).
/* eslint-disable import/first */
import { useAppFonts } from '@/theme/useAppFonts';
/* eslint-enable import/first */

const VARIANTS = Object.keys(typeScale) as TextVariant[];

describe('light theme', () => {
  it('uses the bundled face for every text variant when fonts loaded', () => {
    const theme = lightTheme(true);
    for (const variant of VARIANTS) {
      const style = typeScale[variant];
      expect(theme.typography[variant]).toMatchObject({
        fontFamily: fontFaces[style.role][style.weight],
        fontSize: style.fontSize,
        lineHeight: style.lineHeight,
      });
      expect(theme.typography[variant].fontWeight).toBeUndefined();
    }
  });

  it('bundles exactly the faces the type scale uses', () => {
    const used = new Set(VARIANTS.map((v) => fontFaces[typeScale[v].role][typeScale[v].weight]));
    expect([...used].sort()).toEqual(Object.keys(fontAssets).sort());
  });

  it('falls back to system fonts with the same weights', () => {
    const theme = lightTheme(false);
    expect(theme.customFonts).toBe(false);
    expect(theme.typography.titleLg).toMatchObject({ fontWeight: '700', fontSize: 17 });
    expect(theme.typography.titleLg.fontFamily).toBeUndefined();
    expect(theme.typography.monoMd.fontFamily).toBeDefined();
  });

  it('uses tabular figures for the mono variants', () => {
    expect(lightTheme().typography.monoSm.fontVariant).toEqual(['tabular-nums']);
    expect(lightTheme().typography.bodyMd.fontVariant).toBeUndefined();
  });

  it('exposes the design colours by meaning', () => {
    expect(lightTheme().colors).toBe(lightColors);
    expect(lightColors.primary).toBe('#0B1F4D');
    expect(lightColors.accent).toBe('#FFC627');
  });
});

describe('ThemeProvider and useTheme', () => {
  function Probe() {
    const theme = useTheme();
    return <Text>{`${theme.mode}:${String(theme.customFonts)}`}</Text>;
  }

  it('provides the light theme', async () => {
    await render(
      <ThemeProvider customFonts={false}>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByText('light:false')).toBeTruthy();
  });

  it('throws a clear error outside a provider', async () => {
    // React reports the render error on console.error; it is expected here.
    allowConsole('error', /useTheme must be used inside a ThemeProvider/);
    await expect(render(<Probe />)).rejects.toThrow('useTheme must be used inside a ThemeProvider');
  });
});

describe('useAppFonts', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockUseFonts.mockReset();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('reports loaded', async () => {
    mockUseFonts.mockReturnValue([true, null]);
    const { result } = await renderHook(() => useAppFonts());
    expect(result.current).toBe('loaded');
  });

  it('falls back on an error and logs a safe message', async () => {
    allowConsole('warn', /bundled fonts failed to load/);
    mockUseFonts.mockReturnValue([false, new Error('C:\\secret\\path font.ttf')]);
    const { result } = await renderHook(() => useAppFonts());
    expect(result.current).toBe('fallback');
    expect(consoleCalls('warn')).toEqual([
      '[fonts] bundled fonts failed to load; using system fonts',
    ]);
    expect(consoleCalls('error')).toEqual([]);
  });

  it('never blocks: falls back when loading takes too long', async () => {
    mockUseFonts.mockReturnValue([false, null]);
    const { result } = await renderHook(() => useAppFonts(1000));
    expect(result.current).toBe('loading');
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(result.current).toBe('fallback');
  });
});
