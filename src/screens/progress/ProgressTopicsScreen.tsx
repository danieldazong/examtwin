import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useServices } from '@/bootstrap/ServicesContext';
import {
  Card,
  EmptyState,
  ErrorState,
  IconButton,
  LoadingState,
  ProgressBar,
  Text,
} from '@/components';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import { domainName } from '../results/resultsData';
import { useCurrentExam } from '../useCurrentExam';
import { useFocusReload } from '../useFocusReload';
import { loadProgress, subtopicRows, type ProgressState } from './progressData';

const p = appStrings.progress;

/**
 * One domain's provisional topics with their mastery (PROMPT 017, 2c): the same rule as the
 * domains (D56), "Not enough data" below 5 answers. Opened by tapping a domain on Progress.
 */
export function ProgressTopicsScreen({ rawDomainId }: { readonly rawDomainId?: string }) {
  const theme = useTheme();
  const router = useRouter();
  const services = useServices();
  const { current } = useCurrentExam();
  const exam = current?.config ?? null;
  const [state, setState] = useState<ProgressState>({ kind: 'loading' });
  const reload = useCallback(() => setState(loadProgress(services, exam)), [services, exam]);
  useFocusReload(reload);
  const domain = exam?.domains.find((d) => d.id === rawDomainId) ?? null;
  const back = () => (router.canGoBack() ? router.back() : router.replace('/progress'));

  let body: React.ReactNode;
  if (domain === null || exam === null) {
    body = (
      <EmptyState
        title={p.domainNotFoundTitle}
        message={p.domainNotFoundMessage}
        icon="progress"
        testID="progress-topics-not-found"
      />
    );
  } else if (state.kind === 'loading') {
    body = <LoadingState label={p.loading} testID="progress-topics-loading" />;
  } else if (state.kind !== 'ready') {
    body = (
      <ErrorState
        title={p.errorTitle}
        message={p.errorMessage}
        onRetry={reload}
        testID="progress-topics-error"
      />
    );
  } else {
    const rows = subtopicRows(exam, state.data.subtopics, domain.id);
    body = (
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: theme.spacing.pageMargin,
          paddingVertical: theme.spacing.lg,
          gap: theme.spacing.lg,
        }}
        testID="progress-topics"
      >
        <Card>
          <View style={{ gap: theme.spacing.xs }}>
            <Text variant="titleLg" color="primary" accessibilityRole="header">
              {p.topicsTitle}
            </Text>
            <Text variant="bodySm" color="onSurfaceVariant">
              {p.masteryNote}
            </Text>
          </View>
          <View style={{ gap: theme.spacing.md }}>
            {rows.map((row) => {
              const testID = `progress-topic-${row.mastery.subtopicId}`;
              return (
                <View
                  key={row.mastery.subtopicId}
                  accessible
                  accessibilityLabel={p.masteryLabel(
                    row.name,
                    row.value,
                    row.mastery.correct,
                    row.mastery.answered,
                  )}
                  style={{ gap: theme.spacing.xs }}
                  testID={testID}
                >
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: theme.spacing.sm,
                    }}
                  >
                    <Text variant="labelMd" color="onSurface" style={{ flexShrink: 1 }}>
                      {row.name}
                    </Text>
                    <Text
                      variant={row.mastery.percent === null ? 'labelSm' : 'monoMd'}
                      color={row.mastery.percent === null ? 'onSurfaceVariant' : 'primary'}
                      testID={`${testID}-value`}
                    >
                      {row.value}
                    </Text>
                  </View>
                  <ProgressBar
                    value={(row.mastery.percent ?? 0) / 100}
                    label={row.name}
                    size="lg"
                  />
                </View>
              );
            })}
          </View>
          <Text variant="bodySm" color="onSurfaceVariant" testID="progress-topics-note">
            {p.topicsNote}
          </Text>
        </Card>
      </ScrollView>
    );
  }

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: theme.colors.surface }}
      testID="progress-domain"
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.spacing.sm,
          paddingHorizontal: theme.spacing.pageMargin,
          paddingVertical: theme.spacing.md,
          backgroundColor: theme.colors.surfaceCard,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: theme.colors.outline,
        }}
      >
        <IconButton icon="back" label={p.back} onPress={back} testID="progress-topics-back" />
        <Text
          variant="titleLg"
          color="primary"
          accessibilityRole="header"
          style={{ flexShrink: 1 }}
          testID="progress-topics-title"
        >
          {exam === null || domain === null ? p.title : domainName(exam, domain.id)}
        </Text>
      </View>
      {body}
    </SafeAreaView>
  );
}
