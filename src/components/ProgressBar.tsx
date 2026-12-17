import { View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import type { ColorTokens } from '@/theme/tokens';

import { Text } from './Text';

export type ProgressTone = 'primary' | 'accent' | 'success' | 'error';

interface ProgressBarBaseProps {
  /** Progress from 0 to 1; values outside are clamped. */
  readonly value: number;
  /** What the bar measures, for screen readers (for example "Question 34 of 90"). */
  readonly label: string;
  /** Bar height: sm 6, md 8, lg 10 (the heights used in the designs). */
  readonly size?: 'sm' | 'md' | 'lg';
  /** Square ends, as in the exam top bar. Defaults to rounded. */
  readonly square?: boolean;
  /**
   * Colour of the visible value. Defaults to onSurfaceVariant (on light surfaces); the navy hero
   * card uses accent, as design/exams does (PROMPT 013).
   */
  readonly valueColor?: keyof ColorTokens;
  readonly testID?: string;
}

/**
 * The yellow (accent) fill on the grey track is below 3:1, so it is only allowed when the bar
 * also shows its value as visible text (owner decision 2026-12-15, D28). An accent bar without a
 * valueLabel is a type error. Bars without a visible value use the default navy (primary) fill.
 */
export type ProgressBarProps = ProgressBarBaseProps &
  (
    | {
        readonly tone: 'accent';
        /** The value as visible text beside the bar (for example "38%"). Required for accent. */
        readonly valueLabel: string;
      }
    | {
        readonly tone?: Exclude<ProgressTone, 'accent'>;
        readonly valueLabel?: string;
      }
  );

const HEIGHTS = { sm: 6, md: 8, lg: 10 } as const;

export function clampProgress(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** Horizontal progress bar on an outline-coloured track, with an optional visible value. */
export function ProgressBar({
  value,
  label,
  tone = 'primary',
  valueLabel,
  size = 'md',
  square = false,
  valueColor = 'onSurfaceVariant',
  testID,
}: ProgressBarProps) {
  const theme = useTheme();
  const progress = clampProgress(value);
  const radius = square ? 0 : theme.radii.full;
  const now = Math.round(progress * 100);
  const a11y = {
    accessible: true,
    accessibilityRole: 'progressbar',
    accessibilityLabel: label,
    accessibilityValue:
      valueLabel === undefined
        ? { min: 0, max: 100, now }
        : { min: 0, max: 100, now, text: valueLabel },
    testID,
  } as const;
  const track = (
    <View
      {...(valueLabel === undefined ? a11y : {})}
      style={{
        flex: valueLabel === undefined ? undefined : 1,
        height: HEIGHTS[size],
        borderRadius: radius,
        backgroundColor: theme.colors.outline,
        overflow: 'hidden',
      }}
    >
      <View
        testID={testID === undefined ? undefined : `${testID}-fill`}
        style={{
          width: `${progress * 100}%`,
          height: '100%',
          borderRadius: radius,
          backgroundColor: theme.colors[tone],
        }}
      />
    </View>
  );
  if (valueLabel === undefined) return track;
  return (
    <View {...a11y} style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
      {track}
      <Text
        variant="labelMd"
        color={valueColor}
        tabular
        testID={testID === undefined ? undefined : `${testID}-value`}
      >
        {valueLabel}
      </Text>
    </View>
  );
}
