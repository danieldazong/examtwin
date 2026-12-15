import { Text as NativeText, type TextProps as NativeTextProps } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import type { ColorTokens, TextVariant } from '@/theme/tokens';

export interface TextProps extends NativeTextProps {
  /** A style from the type scale. Defaults to bodyMd. */
  readonly variant?: TextVariant;
  /** A colour token. Defaults to onSurface. */
  readonly color?: keyof ColorTokens;
  readonly align?: 'left' | 'center' | 'right';
}

/** Themed text. Scales with the system font size, capped by layout.maxFontSizeMultiplier. */
export function Text({
  variant = 'bodyMd',
  color = 'onSurface',
  align,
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
        style,
      ]}
    />
  );
}
