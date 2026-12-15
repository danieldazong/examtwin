import { View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';

export type ProgressTone = 'primary' | 'accent' | 'success' | 'error';

export interface ProgressBarProps {
  /** Progress from 0 to 1; values outside are clamped. */
  readonly value: number;
  /** What the bar measures, for screen readers (for example "Question 34 of 90"). */
  readonly label: string;
  readonly tone?: ProgressTone;
  /** Bar height: sm 6, md 8, lg 10 (the heights used in the designs). */
  readonly size?: 'sm' | 'md' | 'lg';
  /** Square ends, as in the exam top bar. Defaults to rounded. */
  readonly square?: boolean;
  readonly testID?: string;
}

const HEIGHTS = { sm: 6, md: 8, lg: 10 } as const;

export function clampProgress(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** Horizontal progress bar on an outline-coloured track. */
export function ProgressBar({
  value,
  label,
  tone = 'primary',
  size = 'md',
  square = false,
  testID,
}: ProgressBarProps) {
  const theme = useTheme();
  const progress = clampProgress(value);
  const radius = square ? 0 : theme.radii.full;
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
      testID={testID}
      style={{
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
}
