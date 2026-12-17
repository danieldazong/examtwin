import { View } from 'react-native';

import { Card, Icon, ProgressBar, Text } from '@/components';
import { pctTenths } from '@/engine';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import { minutesOf } from './results/resultsData';
import { minutesLeft, type SimulationRow } from './simulationRows';

/*
 * Shared by the Exams list (S3) and Home (PROMPT 013): row labels and the in-progress hero card.
 */

const s = appStrings.exams;

/** A stored score (tenths of a percent) as text: "74%" or "74.5%". */
export function formatScore(scorePctTenths: number): string {
  const value = scorePctTenths / 10;
  return s.score(Number.isInteger(value) ? value : Number(value.toFixed(1)));
}

/** The screen-reader label of a row, which always says the state in words (not colour alone). */
export function rowLabel(row: SimulationRow, now: number): string {
  switch (row.kind) {
    case 'in_progress':
      return s.rowLabel.inProgressDetails(
        row.number,
        minutesLeft(row.endsAt, now),
        row.answered,
        row.total,
      );
    case 'completed':
      return s.rowLabel.completedDetails(
        row.number,
        formatScore(row.scorePct),
        s.readiness[row.readiness],
        minutesOf(row.timeUsedMs),
        minutesOf(row.timeLimitMs),
        row.attempts,
      );
    case 'available':
      return s.rowLabel.available(row.number);
    case 'not_installed':
      return s.rowLabel.not_installed(row.number);
    case 'locked':
      return s.rowLabel.locked(row.number);
  }
}

/** The in-progress hero card of design/exams (and Home's Continue card, PROMPT 013). */
export function InProgressCard({
  row,
  now,
  onPress,
  heading,
  testID,
}: {
  readonly row: SimulationRow & { readonly kind: 'in_progress' };
  readonly now: number;
  readonly onPress: () => void;
  /** The small label at the top. Defaults to "In progress". */
  readonly heading?: string;
  readonly testID?: string;
}) {
  const theme = useTheme();
  const id = testID ?? `exams-row-${row.number}`;
  const percent = row.total === 0 ? 0 : Math.floor((pctTenths(row.answered, row.total) + 5) / 10);
  return (
    <Card variant="hero" onPress={onPress} accessibilityLabel={rowLabel(row, now)} testID={id}>
      <View style={[rowLine, { gap: theme.spacing.sm }]}>
        <Text variant="labelMd" color="accent">
          {heading ?? s.inProgress}
        </Text>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: theme.spacing.xs,
            paddingHorizontal: theme.spacing.sm,
            paddingVertical: theme.spacing.xs,
            borderRadius: theme.radii.full,
            borderWidth: 1,
            borderColor: theme.colors.onPrimary,
          }}
        >
          <Icon name="timer" size={16} color="accent" />
          <Text variant="labelMd" color="onPrimary" tabular testID={`${id}-minutes-left`}>
            {s.minutesLeft(minutesLeft(row.endsAt, now))}
          </Text>
        </View>
      </View>
      <Text variant="headlineMd" color="onPrimary">
        {s.simulation(row.number)}
      </Text>
      <Text variant="bodyMd" color="primaryContainer" testID={`${id}-answered`}>
        {s.answeredOf(row.answered, row.total)}
      </Text>
      <ProgressBar
        value={row.total === 0 ? 0 : row.answered / row.total}
        label={s.progressLabel(row.number, row.answered, row.total)}
        tone="accent"
        valueLabel={`${percent}%`}
        valueColor="accent"
        testID={`${id}-progress`}
      />
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: theme.spacing.sm,
          minHeight: theme.layout.minTouchTarget,
          borderRadius: theme.radii.default,
          backgroundColor: theme.colors.accent,
        }}
      >
        <Icon name="play" size={22} color="onAccent" />
        <Text variant="labelLg" color="onAccent">
          {s.continue(row.number)}
        </Text>
      </View>
    </Card>
  );
}

const rowLine = {
  flexDirection: 'row',
  alignItems: 'center',
  justifyContent: 'space-between',
} as const;
