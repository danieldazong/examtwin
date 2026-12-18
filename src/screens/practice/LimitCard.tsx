import { View } from 'react-native';

import { Button, Card, Icon, Text } from '@/components';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import { untilReset } from './practiceData';

const p = appStrings.practice;

/**
 * The free daily limit card (PROMPT 015, 3b): shown on the Practice tab and in a set in progress
 * once today's free questions are used. "See plans" opens the paywall.
 */
export function LimitCard({
  limit,
  resetsAt,
  now,
  onSeePlans,
  testID,
}: {
  readonly limit: number;
  readonly resetsAt: number;
  readonly now: number;
  readonly onSeePlans: () => void;
  readonly testID: string;
}) {
  const theme = useTheme();
  const { hours, minutes } = untilReset(resetsAt, now);
  return (
    <Card testID={testID}>
      <View
        accessible
        accessibilityRole="alert"
        style={{ flexDirection: 'row', gap: theme.spacing.sm, alignItems: 'flex-start' }}
      >
        <Icon name="lock" size={22} color="primary" />
        <View style={{ flexShrink: 1, gap: theme.spacing.xs }}>
          <Text variant="titleMd" color="primary" testID={`${testID}-title`}>
            {p.limitTitle(limit)}
          </Text>
          <Text variant="bodySm" color="onSurfaceVariant" testID={`${testID}-resets`}>
            {p.limitResets(hours, minutes)}
          </Text>
        </View>
      </View>
      <Button
        label={p.seePlans}
        variant="secondary"
        fullWidth
        onPress={onSeePlans}
        testID={`${testID}-see-plans`}
      />
    </Card>
  );
}
