import { Pressable, View, type ViewStyle } from 'react-native';

import { componentStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';
import type { ColorTokens } from '@/theme/tokens';

import { Icon } from './Icon';
import { Text } from './Text';

/**
 * default and selected: during the exam. correct and incorrect: on review, where the answer is
 * locked. Correct and incorrect always show an icon as well as a colour (never colour alone).
 */
export type OptionState = 'default' | 'selected' | 'correct' | 'incorrect';

export interface OptionButtonProps {
  /** The option letter shown in the badge, e.g. "A". */
  readonly letter: string;
  /** The option text. */
  readonly text: string;
  readonly state?: OptionState;
  /** A small caption above the text on review, e.g. "Your answer" or "Correct answer". */
  readonly caption?: string;
  /** Spoken name of the result icon. Defaults to "Correct" / "Incorrect". */
  readonly resultLabel?: string;
  readonly onPress?: () => void;
  readonly disabled?: boolean;
  readonly testID?: string;
}

interface StateColors {
  readonly background: keyof ColorTokens;
  readonly border: keyof ColorTokens;
  readonly borderWidth: number;
  readonly badge: keyof ColorTokens;
  readonly badgeText: keyof ColorTokens;
  readonly badgeBorder: keyof ColorTokens | null;
  readonly text: keyof ColorTokens;
}

const STATES: Record<OptionState, StateColors> = {
  default: {
    background: 'surfaceCard',
    border: 'outline',
    borderWidth: 1,
    badge: 'surface',
    badgeText: 'primary',
    badgeBorder: 'outline',
    text: 'onSurface',
  },
  selected: {
    background: 'primary',
    border: 'primary',
    borderWidth: 2,
    badge: 'accent',
    badgeText: 'onAccent',
    badgeBorder: null,
    text: 'onPrimary',
  },
  correct: {
    background: 'successContainer',
    border: 'success',
    borderWidth: 2,
    badge: 'success',
    badgeText: 'onSuccess',
    badgeBorder: null,
    text: 'onSuccessContainer',
  },
  incorrect: {
    background: 'errorContainer',
    border: 'error',
    borderWidth: 2,
    badge: 'error',
    badgeText: 'onError',
    badgeBorder: null,
    text: 'onErrorContainer',
  },
};

/** One answer option (A, B, C, D) of a question. */
export function OptionButton({
  letter,
  text,
  state = 'default',
  caption,
  resultLabel,
  onPress,
  disabled = false,
  testID,
}: OptionButtonProps) {
  const theme = useTheme();
  const colors = STATES[state];
  const isResult = state === 'correct' || state === 'incorrect';
  const result =
    state === 'correct'
      ? (resultLabel ?? componentStrings.correct)
      : state === 'incorrect'
        ? (resultLabel ?? componentStrings.incorrect)
        : null;
  const inactive = disabled || isResult || onPress === undefined;
  const container: ViewStyle = {
    minHeight: theme.layout.minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    padding: theme.spacing.lg,
    borderRadius: theme.radii.md,
    borderWidth: colors.borderWidth,
    borderColor: theme.colors[colors.border],
    backgroundColor: theme.colors[colors.background],
  };
  const spoken = [`${letter}.`, caption, text, result].filter((p) => p !== undefined && p !== null);
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={spoken.join(' ')}
      accessibilityState={{ checked: state === 'selected', disabled: inactive }}
      disabled={inactive}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        container,
        theme.elevation.card,
        disabled ? { opacity: theme.layout.disabledOpacity } : null,
        pressed ? { opacity: 0.9 } : null,
      ]}
    >
      <View
        style={{
          width: 36,
          height: 36,
          borderRadius: theme.radii.sm,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: theme.colors[colors.badge],
          borderWidth: colors.badgeBorder === null ? 0 : 1,
          borderColor: colors.badgeBorder === null ? undefined : theme.colors[colors.badgeBorder],
        }}
      >
        <Text variant="labelLg" color={colors.badgeText}>
          {letter}
        </Text>
      </View>
      <View style={{ flex: 1, gap: theme.spacing.xs }}>
        {caption === undefined ? null : (
          <Text variant="labelSm" color={colors.text}>
            {caption}
          </Text>
        )}
        <Text variant="bodyLg" color={colors.text}>
          {text}
        </Text>
      </View>
      {state === 'correct' ? (
        <Icon name="check" size={26} color="success" testID={testID && `${testID}-correct-icon`} />
      ) : null}
      {state === 'incorrect' ? (
        <Icon name="cross" size={26} color="error" testID={testID && `${testID}-incorrect-icon`} />
      ) : null}
    </Pressable>
  );
}
