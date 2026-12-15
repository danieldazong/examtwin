import { Pressable, View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';

import { Icon, type IconName } from './Icon';

export interface IconButtonProps {
  readonly icon: IconName;
  /** Required: an icon-only button has no visible text, so screen readers need this label. */
  readonly label: string;
  readonly onPress: () => void;
  /** card: white circle (on the canvas); surface: grey circle (on white cards). */
  readonly variant?: 'card' | 'surface';
  readonly disabled?: boolean;
  readonly testID?: string;
}

/** Round icon-only button. Draws a 36 pt circle inside a 44 pt touch target. */
export function IconButton({
  icon,
  label,
  onPress,
  variant = 'card',
  disabled = false,
  testID,
}: IconButtonProps) {
  const theme = useTheme();
  const target = theme.layout.minTouchTarget;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        { width: target, height: target, alignItems: 'center', justifyContent: 'center' },
        disabled ? { opacity: theme.layout.disabledOpacity } : null,
        pressed ? { opacity: 0.8 } : null,
      ]}
    >
      <View
        style={{
          width: 36,
          height: 36,
          borderRadius: theme.radii.full,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: 1,
          borderColor: theme.colors.outline,
          backgroundColor: variant === 'card' ? theme.colors.surfaceCard : theme.colors.surface,
        }}
      >
        <Icon name={icon} size={22} color="primary" />
      </View>
    </Pressable>
  );
}
