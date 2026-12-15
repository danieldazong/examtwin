import type { ReactNode } from 'react';
import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { useTheme } from '@/theme/ThemeProvider';

import { clampProgress, type ProgressTone } from './ProgressBar';

interface ProgressRingBaseProps {
  /** Progress from 0 to 1; values outside are clamped. */
  readonly value: number;
  /** What the ring shows, for screen readers (for example "Score 78 percent"). */
  readonly label: string;
  /** Diameter in points. Defaults to 160 (results); the home readiness ring is 64. */
  readonly size?: number;
  /** Stroke width in points. Defaults to size / 12. */
  readonly strokeWidth?: number;
  readonly testID?: string;
}

/**
 * As for ProgressBar (D28, owner decision 2026-12-15): the yellow (accent) ring on the grey track
 * is below 3:1, so an accent ring must show its value as visible text in the middle. An accent
 * ring without children is a type error.
 */
export type ProgressRingProps = ProgressRingBaseProps &
  (
    | {
        readonly tone: 'accent';
        /** The value as visible text in the middle (for example "48%"). Required for accent. */
        readonly children: ReactNode;
      }
    | {
        readonly tone?: Exclude<ProgressTone, 'accent'>;
        /** Content in the middle (for example the percentage). */
        readonly children?: ReactNode;
      }
  );

/** The circular score and readiness ring of the designs, drawn with react-native-svg. */
export function ProgressRing({
  value,
  label,
  tone = 'success',
  size = 160,
  strokeWidth,
  children,
  testID,
}: ProgressRingProps) {
  const theme = useTheme();
  const progress = clampProgress(value);
  const stroke = strokeWidth ?? size / 12;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const centre = size / 2;
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
      testID={testID}
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
    >
      <Svg
        width={size}
        height={size}
        style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}
      >
        <Circle
          cx={centre}
          cy={centre}
          r={radius}
          stroke={theme.colors.outline}
          strokeWidth={stroke}
          fill="none"
        />
        <Circle
          testID={testID === undefined ? undefined : `${testID}-arc`}
          cx={centre}
          cy={centre}
          r={radius}
          stroke={theme.colors[tone]}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={circumference * (1 - progress)}
          fill="none"
        />
      </Svg>
      {children}
    </View>
  );
}
