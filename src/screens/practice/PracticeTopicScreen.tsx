import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useServices } from '@/bootstrap/ServicesContext';
import { Button, EmptyState, ErrorState, Icon, IconButton, LoadingState, Text } from '@/components';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import { useCurrentExam } from '../useCurrentExam';
import { useNow } from '../useNow';
import { InSimulationCard } from './InSimulationCard';
import { LimitCard } from './LimitCard';
import { accuracyText, PracticeHeader } from './PracticeScreen';
import {
  blockingSimulation,
  DEFAULT_SET_SIZE,
  loadPracticeHome,
  PRACTICE_SET_SIZES,
  sessionHref,
  subtopicRows,
  type PracticeHomeState,
  type PracticeSetSize,
} from './practiceData';

const p = appStrings.practice;

function parseSize(raw: unknown): PracticeSetSize {
  const value = Number(Array.isArray(raw) ? raw[0] : raw);
  return PRACTICE_SET_SIZES.find((size) => size === value) ?? DEFAULT_SET_SIZE;
}

/**
 * One domain from the Practice tab (PROMPT 015, 2a): practise the whole domain or one subtopic.
 * Subtopics are labelled "Provisional topics" while the exam's blueprint is not verified.
 */
export function PracticeTopicScreen({
  rawDomainId,
  rawSize,
}: {
  readonly rawDomainId: unknown;
  readonly rawSize: unknown;
}) {
  const theme = useTheme();
  const router = useRouter();
  const services = useServices();
  const { current } = useCurrentExam();
  const now = useNow(services.clock);
  const exam = current?.config ?? null;
  const size = parseSize(rawSize);
  const domainId = typeof rawDomainId === 'string' ? rawDomainId : '';
  const [state, setState] = useState<PracticeHomeState>({ kind: 'loading' });
  const reload = useCallback(() => setState(loadPracticeHome(services, exam)), [services, exam]);
  useFocusEffect(reload);
  const back = useCallback(
    () => (router.canGoBack() ? router.back() : router.replace('/practice')),
    [router],
  );
  const domain = exam?.domains.find((d) => d.id === domainId) ?? null;

  let body: React.ReactNode;
  if (state.kind === 'loading') {
    body = <LoadingState label={p.loading} testID="practice-topic-loading" />;
  } else if (state.kind === 'error') {
    body = (
      <ErrorState
        title={p.errorTitle}
        message={p.errorMessage}
        onRetry={reload}
        testID="practice-topic-error"
      />
    );
  } else if (state.kind === 'no_exam' || domain === null) {
    body = (
      <EmptyState
        title={p.emptyTitle}
        message={p.emptyMessage}
        icon="practice"
        testID="practice-topic-missing"
      />
    );
  } else {
    const rows = subtopicRows(state.exam, domain.id, state.questions, state.stats, state.excluded);
    const blocking = blockingSimulation(
      state.activeSimulation,
      rows.reduce((sum, row) => sum + row.questionCount, 0),
      rows.reduce((sum, row) => sum + row.openCount, 0),
    );
    const { usage } = state;
    const atLimit = usage.limit !== null && usage.remaining === 0;
    const start = (scope: 'domain' | 'subtopic', id: string) =>
      router.push(
        sessionHref({
          scope:
            scope === 'domain'
              ? { kind: 'domain', domainId: id }
              : { kind: 'subtopic', subtopicId: id },
          size,
          source: 'practice',
        }),
      );
    body = (
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: theme.spacing.pageMargin,
          paddingVertical: theme.spacing.lg,
          gap: theme.spacing.lg,
        }}
        testID="practice-topic-content"
      >
        {blocking !== null ? (
          <InSimulationCard
            simulation={blocking}
            onOpen={(attemptId) => router.push(`/exam/${attemptId}`)}
            testID="practice-topic-in-simulation"
          />
        ) : atLimit && usage.limit !== null ? (
          <LimitCard
            limit={usage.limit}
            resetsAt={usage.resetsAt}
            now={now}
            onSeePlans={() => router.push('/paywall')}
            testID="practice-topic-limit"
          />
        ) : (
          <Button
            label={p.practiseAll}
            icon="play"
            fullWidth
            disabled={rows.every((row) => row.openCount === 0)}
            onPress={() => start('domain', domain.id)}
            testID="practice-topic-all"
          />
        )}
        <View style={{ gap: theme.spacing.sm }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: theme.spacing.sm,
            }}
          >
            <Text variant="titleMd" color="primary" accessibilityRole="header">
              {p.subtopicsTitle}
            </Text>
            {state.exam.blueprintVerified ? null : (
              <View
                accessible
                accessibilityLabel={`${p.provisional}. ${p.provisionalNote}`}
                testID="practice-topic-provisional"
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: theme.spacing.xs,
                  paddingHorizontal: theme.spacing.sm,
                  paddingVertical: theme.spacing.xs,
                  borderRadius: theme.radii.full,
                  backgroundColor: theme.colors.primaryContainer,
                }}
              >
                <Icon name="info" size={14} color="primary" />
                <Text variant="labelSm" color="onPrimaryContainer">
                  {p.provisional}
                </Text>
              </View>
            )}
          </View>
          {rows.map((row) => {
            const empty = row.questionCount === 0;
            const line = empty ? p.subtopicEmpty : p.subtopicLine(row.questionCount);
            const accuracy = accuracyText(row.accuracyTenths);
            const disabled = atLimit || row.openCount === 0;
            return (
              <Pressable
                key={row.id}
                accessibilityRole="button"
                accessibilityLabel={
                  empty ? p.subtopicEmptyLabel(row.name) : p.subtopicLabel(row.name, line, accuracy)
                }
                accessibilityState={{ disabled }}
                disabled={disabled}
                onPress={() => start('subtopic', row.id)}
                testID={`practice-topic-subtopic-${row.id}`}
                style={({ pressed }) => [
                  {
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: theme.spacing.md,
                    padding: theme.spacing.lg,
                    borderRadius: theme.radii.md,
                    borderWidth: 1,
                    borderColor: pressed ? theme.colors.primary : theme.colors.outline,
                    backgroundColor: theme.colors.surfaceCard,
                    opacity: disabled ? theme.layout.disabledOpacity : 1,
                  },
                  theme.elevation.card,
                ]}
              >
                <View style={{ flexShrink: 1, gap: theme.spacing.xs }}>
                  <Text variant="titleMd" color="onSurface">
                    {row.name}
                  </Text>
                  <Text
                    variant="bodySm"
                    color="onSurfaceVariant"
                    tabular
                    testID={`practice-topic-subtopic-${row.id}-line`}
                  >
                    {line}
                  </Text>
                </View>
                {/* Nothing to practise yet: no score and no arrow that suggests it opens. */}
                {empty ? null : (
                  <View
                    style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}
                  >
                    <Text variant="monoMd" color="primary" tabular>
                      {accuracy ?? p.noAccuracy}
                    </Text>
                    <Icon name="chevron-right" size={24} color="onSurfaceVariant" />
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    );
  }

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: theme.colors.surface }}
      testID="practice-topic"
    >
      <PracticeHeader
        examLine={exam === null ? null : p.examLine(exam.name)}
        title={domain?.name ?? p.title}
        countdown={null}
        left={<IconButton icon="back" label={p.back} onPress={back} testID="practice-topic-back" />}
      />
      {body}
    </SafeAreaView>
  );
}
