import type { ReactNode } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';

export type CardVariant = 'elevated' | 'hero';

interface CardBaseProps {
  readonly children: ReactNode;
  /** elevated: white card with hairline border; hero: dark navy anchor card. */
  readonly variant?: CardVariant;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
}

/** A static card, or a pressable card, which must then have a label for screen readers. */
export type CardProps = CardBaseProps &
  (
    | { readonly onPress?: undefined; readonly accessibilityLabel?: undefined }
    | { readonly onPress: () => void; readonly accessibilityLabel: string }
  );

/** The design's card: white on the canvas (elevated) or solid navy (hero). */
export function Card({
  children,
  variant = 'elevated',
  onPress,
  accessibilityLabel,
  style,
  testID,
}: CardProps) {
  const theme = useTheme();
  const base: ViewStyle =
    variant === 'hero'
      ? { backgroundColor: theme.colors.primary, borderRadius: theme.radii.lg }
      : {
          backgroundColor: theme.colors.surfaceCard,
          borderColor: theme.colors.outline,
          borderWidth: 1,
          borderRadius: theme.radii.md,
        };
  const layout: ViewStyle = {
    padding: variant === 'hero' ? theme.spacing.xl : theme.spacing.lg,
    gap: theme.spacing.md,
  };
  const cardStyle = [base, theme.elevation.card, layout, style];

  if (onPress === undefined) {
    return (
      <View style={cardStyle} testID={testID}>
        {children}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [cardStyle, pressed ? { opacity: 0.95 } : null]}
      testID={testID}
    >
      {children}
    </Pressable>
  );
}
