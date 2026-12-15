import { View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import type { ColorTokens } from '@/theme/tokens';

import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'error' | 'accent';

export interface BadgeProps {
  readonly label: string;
  readonly tone?: BadgeTone;
  /** Optional icon before the label (decorative: the label says the same). */
  readonly icon?: IconName;
  readonly testID?: string;
}

interface ToneColors {
  readonly background: keyof ColorTokens;
  readonly text: keyof ColorTokens;
  readonly icon: keyof ColorTokens;
}

/** Tones as the designs use them: warning is the streak badge. */
const TONES: Record<BadgeTone, ToneColors> = {
  neutral: { background: 'primaryContainer', text: 'onPrimaryContainer', icon: 'primary' },
  success: { background: 'successContainer', text: 'onSuccessContainer', icon: 'success' },
  warning: { background: 'streakContainer', text: 'streak', icon: 'streak' },
  error: { background: 'errorContainer', text: 'onErrorContainer', icon: 'error' },
  accent: { background: 'accentContainer', text: 'onAccentContainer', icon: 'onAccentContainer' },
};

/** A small pill with a status or count. Never relies on colour alone: it always has a label. */
export function Badge({ label, tone = 'neutral', icon, testID }: BadgeProps) {
  const theme = useTheme();
  const colors = TONES[tone];
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={label}
      testID={testID}
      style={{
        alignSelf: 'flex-start',
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.xs,
        paddingHorizontal: theme.spacing.sm,
        paddingVertical: theme.spacing.xs,
        borderRadius: theme.radii.full,
        backgroundColor: theme.colors[colors.background],
      }}
    >
      {icon === undefined ? null : <Icon name={icon} size={14} color={colors.icon} />}
      <Text variant="labelSm" color={colors.text}>
        {label}
      </Text>
    </View>
  );
}
