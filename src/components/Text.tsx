import { Text as NativeText, type TextProps as NativeTextProps } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import type { ColorTokens, TextVariant } from '@/theme/tokens';

export interface TextProps extends NativeTextProps {
  /** A style from the type scale. Defaults to bodyMd. */
  readonly variant?: TextVariant;
  /** A colour token. Defaults to onSurface. */
  readonly color?: keyof ColorTokens;
  readonly align?: 'left' | 'center' | 'right';
  /**
   * Tabular figures (every digit the same width), so numbers line up. Use it for text that mixes
   * words and numbers, in the body font; the monospace variants are for numbers alone (PROMPT 014).
   */
  readonly tabular?: boolean;
}

const TABULAR = { fontVariant: ['tabular-nums' as const] };

/** Themed text. Scales with the system font size, capped by layout.maxFontSizeMultiplier. */
export function Text({
  variant = 'bodyMd',
  color = 'onSurface',
  align,
  tabular = false,
  style,
  ...rest
}: TextProps) {
  const theme = useTheme();
  return (
    <NativeText
      maxFontSizeMultiplier={theme.layout.maxFontSizeMultiplier}
      {...rest}
      style={[
        theme.typography[variant],
        { color: theme.colors[color] },
        align === undefined ? null : { textAlign: align },
        tabular ? TABULAR : null,
        style,
      ]}
    />
  );
}
