import { ActivityIndicator, Pressable, View, type ViewStyle } from 'react-native';

import type { Theme } from '@/theme/theme';
import { useTheme } from '@/theme/ThemeProvider';
import type { ColorTokens } from '@/theme/tokens';

import { Icon, type IconName } from './Icon';
import { Text } from './Text';

/**
 * primary: yellow; secondary: navy; outline: white with border; text: no background;
 * destructive: white with a red border and red label, for an action that loses data (D39).
 */
export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'text' | 'destructive';
export type ButtonSize = 'md' | 'sm';

export interface ButtonProps {
  readonly label: string;
  readonly onPress: () => void;
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  /** Icon before the label. */
  readonly icon?: IconName;
  /** Icon after the label (for example a chevron on "Next"). */
  readonly trailingIcon?: IconName;
  readonly disabled?: boolean;
  /** Shows a spinner; the button cannot be pressed while loading. */
  readonly loading?: boolean;
  /** Stretches to the width of its container. */
  readonly fullWidth?: boolean;
  /** Extra context for screen readers, if the label alone is not enough. */
  readonly accessibilityHint?: string;
  readonly testID?: string;
}

interface VariantColors {
  readonly background: keyof ColorTokens | null;
  readonly foreground: keyof ColorTokens;
  readonly border: keyof ColorTokens | null;
}

const VARIANTS: Record<ButtonVariant, VariantColors> = {
  primary: { background: 'accent', foreground: 'onAccent', border: null },
  secondary: { background: 'primary', foreground: 'onPrimary', border: null },
  outline: { background: 'surfaceCard', foreground: 'primary', border: 'outline' },
  text: { background: null, foreground: 'primary', border: null },
  destructive: { background: 'surfaceCard', foreground: 'error', border: 'error' },
};

function containerStyle(theme: Theme, variant: ButtonVariant, size: ButtonSize): ViewStyle {
  const colors = VARIANTS[variant];
  return {
    minHeight: theme.layout.minTouchTarget,
    minWidth: theme.layout.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
    paddingHorizontal: size === 'sm' ? theme.spacing.md : theme.spacing.xl,
    paddingVertical: size === 'sm' ? theme.spacing.xs : theme.spacing.md,
    borderRadius: size === 'sm' ? theme.radii.sm : theme.radii.default,
    backgroundColor: colors.background === null ? 'transparent' : theme.colors[colors.background],
    borderWidth: colors.border === null ? 0 : 1,
    borderColor: colors.border === null ? undefined : theme.colors[colors.border],
  };
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  icon,
  trailingIcon,
  disabled = false,
  loading = false,
  fullWidth = false,
  accessibilityHint,
  testID,
}: ButtonProps) {
  const theme = useTheme();
  const inactive = disabled || loading;
  const foreground = VARIANTS[variant].foreground;
  const iconSize = size === 'sm' ? 18 : 22;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        containerStyle(theme, variant, size),
        fullWidth ? { alignSelf: 'stretch' } : { alignSelf: 'flex-start' },
        disabled ? { opacity: theme.layout.disabledOpacity } : null,
        pressed ? { opacity: 0.95, transform: [{ scale: 0.97 }] } : null,
      ]}
    >
      {loading ? (
        <ActivityIndicator
          color={theme.colors[foreground]}
          testID={`${testID ?? 'button'}-spinner`}
        />
      ) : icon === undefined ? null : (
        <Icon name={icon} size={iconSize} color={foreground} />
      )}
      <View>
        <Text variant={size === 'sm' ? 'labelSm' : 'labelLg'} color={foreground}>
          {label}
        </Text>
      </View>
      {trailingIcon === undefined || loading ? null : (
        <Icon name={trailingIcon} size={iconSize} color={foreground} />
      )}
    </Pressable>
  );
}
