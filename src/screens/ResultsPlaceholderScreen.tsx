import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { BackHandler, View } from 'react-native';

import { useServices } from '@/bootstrap/ServicesContext';
import { Button, Card, EmptyState, Icon, Screen, Text } from '@/components';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

const s = appStrings.results;

type ResultsState =
  { readonly kind: 'not_found' } | { readonly kind: 'ready'; readonly expired: boolean };

/**
 * The attempt's finished state. An attempt still in progress whose time is up is submitted here
 * (openSimulation), so a timed-out attempt whose submit failed earlier still ends up here.
 */
function readResults(services: ReturnType<typeof useServices>, raw: unknown): ResultsState {
  if (typeof raw !== 'string') return { kind: 'not_found' };
  try {
    const summary = services.attempts.getSummary(raw);
    if (!summary.ok || summary.attempt === null) return { kind: 'not_found' };
    let status = summary.attempt.status;
    if (status === 'in_progress') {
      const opened = services.sessions.openSimulation(raw);
      if (!opened.ok && opened.error.code === 'time_expired_submitted')
        status = 'expired_submitted';
    }
    if (status === 'submitted') return { kind: 'ready', expired: false };
    if (status === 'expired_submitted') return { kind: 'ready', expired: true };
    return { kind: 'not_found' };
  } catch {
    return { kind: 'not_found' };
  }
}

/** A placeholder for the results screen (PROMPT 012): the real results arrive in PROMPT 013. */
export function ResultsPlaceholderScreen({ rawAttemptId }: { readonly rawAttemptId: unknown }) {
  const router = useRouter();
  const services = useServices();
  const theme = useTheme();
  const [state] = useState(() => readResults(services, rawAttemptId));
  const backToExams = useCallback(() => router.dismissTo('/exams'), [router]);

  // Android back goes to Exams, never back into the finished exam.
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        backToExams();
        return true;
      });
      return () => subscription.remove();
    }, [backToExams]),
  );

  if (state.kind === 'not_found') {
    return (
      <Screen testID="results">
        <EmptyState
          title={s.notFoundTitle}
          message={s.notFoundMessage}
          icon="error"
          actionLabel={s.backToExams}
          onAction={backToExams}
          testID="results-not-found"
        />
      </Screen>
    );
  }
  return (
    <Screen scroll testID="results">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
        <Icon name={state.expired ? 'timer' : 'check'} size={28} color="primary" />
        <Text
          variant="headlineMd"
          color="primary"
          accessibilityRole="header"
          testID="results-title"
        >
          {state.expired ? s.expiredTitle : s.submittedTitle}
        </Text>
      </View>
      <Text variant="bodyMd" color="onSurface">
        {state.expired ? s.expiredMessage : s.submittedMessage}
      </Text>
      <Card>
        <Text variant="labelSm" color="onSurfaceVariant">
          {s.attempt}
        </Text>
        <Text variant="monoSm" color="onSurface" testID="results-attempt-id">
          {String(rawAttemptId)}
        </Text>
      </Card>
      <Text variant="bodyMd" color="onSurfaceVariant">
        {s.comingSoon}
      </Text>
      <Button
        label={s.backToExams}
        variant="secondary"
        fullWidth
        onPress={backToExams}
        testID="results-back-to-exams"
      />
    </Screen>
  );
}
