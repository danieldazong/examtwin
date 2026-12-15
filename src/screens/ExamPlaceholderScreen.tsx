import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';

import { useServices } from '@/bootstrap/ServicesContext';
import { Button, Card, EmptyState, Screen, Text } from '@/components';
import type { AttemptSummary } from '@/data/repositories/attemptRepository';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

const s = appStrings.examPlaceholder;

type PlaceholderState =
  | { readonly kind: 'not_found' }
  | { readonly kind: 'ready'; readonly attempt: AttemptSummary; readonly questions: number };

/**
 * Reads the attempt through the repository, which validates the id (a UUID) and the stored data.
 * Anything it refuses, or an attempt that does not exist, is "not found".
 */
function readAttempt(services: ReturnType<typeof useServices>, raw: unknown): PlaceholderState {
  if (typeof raw !== 'string') return { kind: 'not_found' };
  try {
    const summary = services.attempts.getSummary(raw);
    if (!summary.ok || summary.attempt === null) return { kind: 'not_found' };
    const read = services.attempts.getAttempt(raw, {
      examConfig: services.getExamConfig(summary.attempt.examId),
      now: services.clock(),
    });
    if (!read.ok) return { kind: 'not_found' };
    return { kind: 'ready', attempt: read.attempt, questions: read.session.items.length };
  } catch {
    return { kind: 'not_found' };
  }
}

function Line({ label, value, testID }: { label: string; value: string; testID: string }) {
  const theme = useTheme();
  return (
    <View style={{ gap: theme.spacing.xs }}>
      <Text variant="labelSm" color="onSurfaceVariant">
        {label}
      </Text>
      <Text variant="monoSm" color="onSurface" testID={testID}>
        {value}
      </Text>
    </View>
  );
}

/** A placeholder for the exam screen (PROMPT 011): the question screen arrives in PROMPT 012. */
export function ExamPlaceholderScreen({ rawAttemptId }: { readonly rawAttemptId: unknown }) {
  const router = useRouter();
  const services = useServices();
  const read = useCallback(() => readAttempt(services, rawAttemptId), [services, rawAttemptId]);
  const [state, setState] = useState<PlaceholderState>(read);
  useFocusEffect(useCallback(() => setState(read()), [read]));
  const backToExams = () => router.dismissTo('/exams');

  if (state.kind === 'not_found') {
    return (
      <Screen testID="exam-placeholder">
        <EmptyState
          title={s.notFoundTitle}
          message={s.notFoundMessage}
          icon="error"
          actionLabel={s.backToExams}
          onAction={backToExams}
          testID="exam-not-found"
        />
      </Screen>
    );
  }
  const { attempt, questions } = state;
  return (
    <Screen scroll testID="exam-placeholder">
      <Text variant="headlineMd" color="primary" accessibilityRole="header">
        {s.title}
      </Text>
      <Card>
        <Line label={s.attempt} value={attempt.id} testID="exam-attempt-id" />
        <Line label={s.status} value={s.statuses[attempt.status]} testID="exam-status" />
        <Line label={s.questions} value={String(questions)} testID="exam-questions" />
      </Card>
      <Text variant="bodyMd" color="onSurfaceVariant">
        {s.comingSoon}
      </Text>
      <Button
        label={s.backToExams}
        variant="secondary"
        fullWidth
        onPress={backToExams}
        testID="exam-back-to-exams"
      />
    </Screen>
  );
}
