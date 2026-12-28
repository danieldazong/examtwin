import { useRouter } from 'expo-router';
import { useCallback } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  IconButton,
  LoadingState,
  Text,
} from '@/components';
import { isCurrentSubtopic, pctTenths } from '@/engine';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import { DEFAULT_SET_SIZE, sessionHref } from '../practice/practiceData';
import { useResultsRedirect, useResultsState } from './ResultsScreen';
import {
  domainName,
  subtopicName,
  weakestDomainId,
  weakestSubtopicId,
  type ResultsState,
} from './resultsData';

const s = appStrings.subtopics;
const r = appStrings.results;
const p = appStrings.practice;

type Ready = ResultsState & { readonly kind: 'ready' };
type DomainTally = Ready['result']['domains'][number];

function percentOf(correct: number, total: number): string {
  return total === 0 ? r.noScored : r.percent(pctTenths(correct, total));
}

/** The opened domain first, then the others in config order (design: one card per domain). */
export function orderDomains(
  domains: readonly DomainTally[],
  openedId: string | null,
): readonly DomainTally[] {
  const opened = domains.filter((d) => d.domainId === openedId);
  return [...opened, ...domains.filter((d) => d.domainId !== openedId)];
}

function DomainCard({
  state,
  domain,
  weakest,
  onPractise,
}: {
  readonly state: Ready;
  readonly domain: DomainTally;
  readonly weakest: boolean;
  readonly onPractise: () => void;
}) {
  const theme = useTheme();
  const name = domainName(state.exam, domain.domainId);
  const percent = percentOf(domain.correct, domain.total);
  const subtopics = state.subtopics.filter((t) => t.domainId === domain.domainId);
  return (
    <Card testID={`subtopics-domain-${domain.domainId}`}>
      <View
        accessible
        accessibilityRole="header"
        accessibilityLabel={s.domainLabel(name, domain.correct, domain.total, percent)}
        style={[styles.line, { gap: theme.spacing.sm }]}
      >
        <View
          style={[
            styles.line,
            { gap: theme.spacing.xs, flexShrink: 1, justifyContent: 'flex-start' },
          ]}
        >
          <Text variant="titleMd" color="primary" style={{ flexShrink: 1 }}>
            {name}
          </Text>
          {weakest ? <Badge label={r.weakest} icon="warning" tone="warning" /> : null}
        </View>
        <Text variant="labelLg" color="primary" tabular>
          {percent}
        </Text>
      </View>
      {subtopics.length === 0 ? (
        <Text variant="bodySm" color="onSurfaceVariant">
          {s.noScored}
        </Text>
      ) : (
        subtopics.map((topic) => {
          const topicName = subtopicName(state.exam, topic.subtopicId);
          const topicPercent = percentOf(topic.correct, topic.total);
          return (
            <View
              key={topic.subtopicId}
              accessible
              accessibilityLabel={s.subtopicLabel(
                topicName,
                topic.correct,
                topic.total,
                topicPercent,
              )}
              testID={`subtopics-topic-${topic.subtopicId}`}
              style={[
                styles.line,
                {
                  gap: theme.spacing.md,
                  paddingTop: theme.spacing.sm,
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: theme.colors.outline,
                },
              ]}
            >
              <Text variant="bodyMd" color="onSurface" style={{ flexShrink: 1 }}>
                {topicName}
              </Text>
              <View style={{ alignItems: 'flex-end' }}>
                <Text variant="labelMd" color="primary" tabular>
                  {topicPercent}
                </Text>
                <Text
                  variant="bodySm"
                  color="onSurfaceVariant"
                  tabular
                  testID={`subtopics-topic-${topic.subtopicId}-value`}
                >
                  {r.domainValue(topic.correct, topic.total)}
                </Text>
              </View>
            </View>
          );
        })
      )}
      <Button
        label={p.practiseDomain}
        icon="practice"
        variant="outline"
        size="sm"
        fullWidth
        onPress={onPractise}
        testID={`subtopics-practise-${domain.domainId}`}
      />
    </Card>
  );
}

/** design/subtopic_breakdown for one attempt; the tapped domain comes first (PROMPT 013). */
export function SubtopicsScreen({
  rawAttemptId,
  domainId,
}: {
  readonly rawAttemptId: unknown;
  readonly domainId: string | null;
}) {
  const theme = useTheme();
  const router = useRouter();
  const { state, reload } = useResultsState(rawAttemptId);
  useResultsRedirect(state);
  const back = useCallback(
    () => (router.canGoBack() ? router.back() : router.replace('/exams')),
    [router],
  );
  const ready = state.kind === 'ready' ? state : null;
  // Only today's subtopics can be practised, so a former one is never "weakest" (PROMPT 026).
  const weakestTopic =
    ready === null
      ? null
      : weakestSubtopicId({
          subtopics: ready.subtopics.filter((t) =>
            isCurrentSubtopic(ready.exam, t.domainId, t.subtopicId),
          ),
        });
  const practise = (
    scope: { kind: 'domain'; domainId: string } | { kind: 'subtopic'; subtopicId: string },
  ) => router.push(sessionHref({ scope, size: DEFAULT_SET_SIZE, source: 'domain' }));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.surface }} testID="subtopics">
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
        <IconButton icon="back" label={s.back} onPress={back} testID="subtopics-back" />
        <View style={{ flexShrink: 1 }}>
          {ready === null ? null : (
            <Text variant="labelSm" color="onSurfaceVariant" testID="subtopics-exam-line">
              {s.examLine(ready.exam.name, ready.number, r.percent(ready.result.scoreTenths))}
            </Text>
          )}
          <Text variant="titleMd" color="primary" accessibilityRole="header">
            {s.title}
          </Text>
        </View>
      </View>
      {state.kind === 'loading' || state.kind === 'in_progress' || state.kind === 'abandoned' ? (
        <LoadingState label={r.loading} testID="subtopics-loading" />
      ) : null}
      {state.kind === 'not_found' || state.kind === 'content_missing' ? (
        <EmptyState
          title={state.kind === 'not_found' ? r.notFoundTitle : r.contentMissingTitle}
          message={state.kind === 'not_found' ? r.notFoundMessage : r.contentMissingMessage}
          icon="error"
          testID="subtopics-missing"
        />
      ) : null}
      {state.kind === 'error' ? (
        <ErrorState
          title={r.errorTitle}
          message={r.errorMessage}
          onRetry={reload}
          testID="subtopics-error"
        />
      ) : null}
      {ready === null ? null : (
        <ScrollView
          contentContainerStyle={{
            paddingHorizontal: theme.spacing.pageMargin,
            paddingVertical: theme.spacing.lg,
            gap: theme.spacing.lg,
          }}
          testID="subtopics-list"
        >
          {ready.exam.blueprintVerified ? null : (
            <View
              accessible
              accessibilityLabel={`${r.provisional}. ${s.provisionalNote}`}
              testID="subtopics-provisional"
              style={{
                flexDirection: 'row',
                gap: theme.spacing.sm,
                padding: theme.spacing.md,
                borderRadius: theme.radii.md,
                backgroundColor: theme.colors.primaryContainer,
              }}
            >
              <Icon name="info" size={20} color="primary" />
              <View style={{ flexShrink: 1, gap: theme.spacing.xs }}>
                <Text variant="labelMd" color="onPrimaryContainer">
                  {r.provisional}
                </Text>
                <Text variant="bodySm" color="onPrimaryContainer">
                  {s.provisionalNote}
                </Text>
              </View>
            </View>
          )}
          {weakestTopic === null ? null : (
            <Button
              label={p.practiseWeakestSubtopic}
              icon="practice"
              fullWidth
              accessibilityHint={p.practiseWeakestSubtopicHint(
                subtopicName(ready.exam, weakestTopic),
              )}
              onPress={() => practise({ kind: 'subtopic', subtopicId: weakestTopic })}
              testID="subtopics-practise-weakest"
            />
          )}
          {orderDomains(ready.result.domains, domainId).map((domain) => (
            <DomainCard
              key={domain.domainId}
              state={ready}
              domain={domain}
              weakest={domain.domainId === weakestDomainId(ready.result)}
              onPractise={() => practise({ kind: 'domain', domainId: domain.domainId })}
            />
          ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
