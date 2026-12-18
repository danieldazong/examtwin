import { View } from 'react-native';

import { Button, Card, Icon, Text } from '@/components';
import type { ActiveSimulation } from '@/data/services/practiceService';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

const p = appStrings.practice;

/**
 * PROMPT 016, step 1: shown when the only questions here are in the simulation in progress (D46).
 * The button opens that simulation, where the user can finish or end it.
 */
export function InSimulationCard({
  simulation,
  onOpen,
  testID,
}: {
  readonly simulation: ActiveSimulation;
  readonly onOpen: (attemptId: string) => void;
  readonly testID: string;
}) {
  const theme = useTheme();
  return (
    <Card testID={testID}>
      <View
        accessible
        style={{ flexDirection: 'row', gap: theme.spacing.sm, alignItems: 'flex-start' }}
      >
        <Icon name="timer" size={22} color="primary" />
        <Text
          variant="bodyMd"
          color="onSurface"
          style={{ flexShrink: 1 }}
          testID={`${testID}-message`}
        >
          {p.inSimulation(simulation.number)}
        </Text>
      </View>
      <Button
        label={p.openSimulation(simulation.number)}
        icon="play"
        variant="secondary"
        fullWidth
        onPress={() => onOpen(simulation.attemptId)}
        testID={`${testID}-open`}
      />
    </Card>
  );
}
