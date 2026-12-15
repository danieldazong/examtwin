import { Platform, type TextStyle, type ViewStyle } from 'react-native';

import { fontFaces } from './fonts';
import {
  layout,
  lightColors,
  motion,
  radii,
  spacing,
  typeScale,
  type ColorTokens,
  type TextVariant,
  type TypeStyle,
} from './tokens';

export type ThemeMode = 'light';

export interface Theme {
  readonly mode: ThemeMode;
  readonly colors: ColorTokens;
  /** Ready-to-use text styles, one per variant of the type scale. */
  readonly typography: Readonly<Record<TextVariant, TextStyle>>;
  readonly spacing: typeof spacing;
  readonly radii: typeof radii;
  readonly elevation: {
    readonly none: ViewStyle;
    readonly card: ViewStyle;
    readonly raised: ViewStyle;
  };
  readonly motion: typeof motion;
  readonly layout: typeof layout;
  /** False when the bundled fonts could not load and system fonts are used instead. */
  readonly customFonts: boolean;
}

const SYSTEM_MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });

/**
 * One text style. With the bundled fonts, the weight is in the font file itself (Android does not
 * pick weights of a custom family). Without them, the system font is used with the same weight.
 */
function textStyle(style: TypeStyle, customFonts: boolean): TextStyle {
  const metrics: TextStyle = {
    fontSize: style.fontSize,
    lineHeight: style.lineHeight,
    letterSpacing: style.letterSpacing,
    ...(style.role === 'mono' ? { fontVariant: ['tabular-nums'] } : {}),
  };
  const face = fontFaces[style.role][style.weight];
  if (customFonts && face !== undefined) return { ...metrics, fontFamily: face };
  return {
    ...metrics,
    fontWeight: style.weight,
    ...(style.role === 'mono' ? { fontFamily: SYSTEM_MONO } : {}),
  };
}

function typography(customFonts: boolean): Theme['typography'] {
  const entries = (Object.keys(typeScale) as TextVariant[]).map(
    (variant) => [variant, textStyle(typeScale[variant], customFonts)] as const,
  );
  return Object.fromEntries(entries) as Record<TextVariant, TextStyle>;
}

function elevation(colors: ColorTokens): Theme['elevation'] {
  return {
    none: {},
    // 0 2px 8px rgba(navy, 0.05): the design's ultra-soft ambient card shadow.
    card: {
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.05,
      shadowRadius: 8,
      elevation: 1,
    },
    // Menus and sheets (shadow-lg in the designs).
    raised: {
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.1,
      shadowRadius: 16,
      elevation: 6,
    },
  };
}

/** Builds a theme from a colour set. A dark theme later only adds another colour set (D26). */
export function createTheme(
  colors: ColorTokens,
  options: { readonly mode: ThemeMode; readonly customFonts: boolean },
): Theme {
  return {
    mode: options.mode,
    colors,
    typography: typography(options.customFonts),
    spacing,
    radii,
    elevation: elevation(colors),
    motion,
    layout,
    customFonts: options.customFonts,
  };
}

/** The only theme until a dark design exists (D26). */
export function lightTheme(customFonts = true): Theme {
  return createTheme(lightColors, { mode: 'light', customFonts });
}
