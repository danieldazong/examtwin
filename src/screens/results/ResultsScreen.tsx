import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useServices } from '@/bootstrap/ServicesContext';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  IconButton,
  LoadingState,
  ProgressBar,
  ProgressRing,
  Text,
} from '@/components';
import { pctTenths } from '@/engine';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import { Banner } from '../exam/Banner';
import { DEFAULT_SET_SIZE, sessionHref } from '../practice/practiceData';
import { readinessLook } from './readinessView';
import {
  domainName,
  loadResults,
  minutesOf,
  weakestDomainId,
  type ResultsState,
} from './resultsData';

const s = appStrings.results;

type Ready = ResultsState & { readonly kind: 'ready' };

/** Reads the results on every focus; Retry reads them again. */
export function useResultsState(rawAttemptId: unknown): {
  readonly state: ResultsState;
  readonly reload: () => void;
} {
  const services = useServices();
  const [state, setState] = useState<ResultsState>({ kind: 'loading' });
  const reload = useCallback(
    () => setState(loadResults(services, rawAttemptId)),
    [services, rawAttemptId],
  );
  useFocusEffect(reload);
  return { state, reload };
}

/** Sends an attempt in progress back to its exam, and an abandoned one to Exams (2f). */
export function useResultsRedirect(state: ResultsState): void {
  const router = useRouter();
  useEffect(() => {
    if (state.kind === 'in_progress') router.replace(`/exam/${state.attemptId}`);
    if (state.kind === 'abandoned') router.replace('/exams');
  }, [router, state]);
}

/** Android back leaves to Exams, never back into the finished exam. */
export function useBackToExams(): () => void {
  const router = useRouter();
  const backToExams = useCallback(() => router.dismissTo('/exams'), [router]);
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        backToExams();
        return true;
      });
      return () => subscription.remove();
    }, [backToExams]),
  );
  return backToExams;
}

function Header({
  state,
  onClose,
}: {
  readonly state: ResultsState;
  readonly onClose: () => void;
}) {
  const theme = useTheme();
  const ready = state.kind === 'ready' ? state : null;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: theme.spacing.sm,
        paddingHorizontal: theme.spacing.pageMargin,
        paddingVertical: theme.spacing.md,
        backgroundColor: theme.colors.surfaceCard,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: theme.colors.outline,
      }}
    >
      <View style={{ flexShrink: 1 }}>
        {ready === null || ready.number === null ? null : (
          <Text variant="labelSm" color="onSurfaceVariant" testID="results-exam-line">
            {s.examLine(ready.exam.name, ready.number)}
          </Text>
        )}
        <Text variant="titleLg" color="primary" accessibilityRole="header" testID="results-title">
          {ready === null || ready.number === null ? s.titleUnknown : s.title(ready.number)}
        </Text>
      </View>
      <IconButton icon="close" label={s.close} onPress={onClose} testID="results-close" />
    </View>
  );
}

function Pill({
  icon,
  text,
  label,
  testID,
}: {
  readonly icon: 'clock' | 'timer';
  readonly text: string;
  readonly label: string;
  readonly testID: string;
}) {
  const theme = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={label}
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.xs,
        paddingHorizontal: theme.spacing.md,
        paddingVertical: theme.spacing.xs,
        borderRadius: theme.radii.full,
        backgroundColor: theme.colors.primaryContainer,
      }}
    >
      <Icon name={icon} size={18} color="primary" />
      <Text variant="labelMd" color="primary">
        {text}
      </Text>
    </View>
  );
}

/** design/exam_results' hero card: score ring, readiness, the note and the time used. */
function ScoreCard({ state }: { readonly state: Ready }) {
  const theme = useTheme();
  const { result, exam } = state;
  const look = readinessLook(result.readiness);
  const percent = s.percent(result.scoreTenths);
  const used = minutesOf(result.timeUsedMs);
  const limit = minutesOf(result.timeLimitMs);
  const unscored = result.items.length - result.total;
  return (
    <Card
      style={{ alignItems: 'center', paddingVertical: theme.spacing.xl }}
      testID="results-score-card"
    >
      {result.timeRanOut ? (
        <Badge label={s.timeRanOut} icon="timer" tone="warning" testID="results-time-ran-out" />
      ) : null}
      <ProgressRing
        value={result.scoreTenths / 1000}
        label={s.scoreLabel(percent)}
        tone={look.ringTone}
        testID="results-ring"
      >
        <Text variant="displayLg" color="primary" testID="results-score">
          {percent}
        </Text>
      </ProgressRing>
      <Text variant="bodyMd" color="onSurface" testID="results-correct-of">
        {s.correctOf(result.correct, result.total)}
      </Text>
      <Badge
        label={s.readiness(look.label)}
        tone={look.badgeTone}
        icon={look.icon}
        testID="results-readiness"
      />
      <Text
        variant="bodySm"
        color="onSurfaceVariant"
        style={{ textAlign: 'center' }}
        testID="results-note"
      >
        {s.note(result.total, unscored, exam.examBodyShort ?? exam.examBody)}
      </Text>
      <Pill
        icon="clock"
        text={s.timeUsed(used, limit)}
        label={s.timeUsedLabel(used, limit)}
        testID="results-time"
      />
    </Card>
  );
}

function DomainRow({
  state,
  domain,
  weakest,
  onPress,
}: {
  readonly state: Ready;
  readonly domain: Ready['result']['domains'][number];
  readonly weakest: boolean;
  readonly onPress: () => void;
}) {
  const theme = useTheme();
  const name = domainName(state.exam, domain.domainId);
  const percent =
    domain.total === 0 ? s.noScored : s.percent(pctTenths(domain.correct, domain.total));
  const value = s.domainValue(domain.correct, domain.total);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={s.domainLabel(name, domain.correct, domain.total, percent, weakest)}
      onPress={onPress}
      testID={`results-domain-${domain.domainId}`}
      style={({ pressed }) => ({
        gap: theme.spacing.xs,
        padding: weakest ? theme.spacing.md : 0,
        paddingVertical: theme.spacing.xs,
        minHeight: theme.layout.minTouchTarget,
        borderRadius: theme.radii.sm,
        borderWidth: weakest ? 1 : 0,
        borderColor: theme.colors.accent,
        backgroundColor: weakest ? theme.colors.accentContainer : undefined,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <View style={[styles.line, { gap: theme.spacing.sm }]}>
        <View
          style={[
            styles.line,
            { gap: theme.spacing.xs, flexShrink: 1, justifyContent: 'flex-start' },
          ]}
        >
          <Text
            variant="labelMd"
            color={weakest ? 'onAccentContainer' : 'onSurface'}
            style={{ flexShrink: 1 }}
          >
            {name}
          </Text>
          {weakest ? <Badge label={s.weakest} icon="warning" tone="warning" /> : null}
        </View>
        <View style={[styles.line, { gap: theme.spacing.xs }]}>
          <Text variant="labelLg" color={weakest ? 'onAccentContainer' : 'primary'} tabular>
            {percent}
          </Text>
          <Icon name="chevron-right" size={20} color="primary" />
        </View>
      </View>
      {weakest ? (
        <ProgressBar
          value={domain.total === 0 ? 0 : domain.correct / domain.total}
          label={name}
          tone="accent"
          valueLabel={value}
          size="lg"
        />
      ) : (
        <ProgressBar
          value={domain.total === 0 ? 0 : domain.correct / domain.total}
          label={name}
          valueLabel={value}
          size="lg"
        />
      )}
    </Pressable>
  );
}

function DomainsCard({
  state,
  onOpenDomain,
}: {
  readonly state: Ready;
  readonly onOpenDomain: (domainId: string) => void;
}) {
  const theme = useTheme();
  const weakest = weakestDomainId(state.result);
  return (
    <Card testID="results-domains">
      <View style={[styles.line, { gap: theme.spacing.sm }]}>
        <Text variant="titleLg" color="primary" accessibilityRole="header">
          {s.domainsTitle}
        </Text>
        {state.exam.blueprintVerified ? null : (
          <Badge label={s.provisional} icon="info" testID="results-provisional" />
        )}
      </View>
      {state.result.domains.map((domain) => (
        <DomainRow
          key={domain.domainId}
          state={state}
          domain={domain}
          weakest={domain.domainId === weakest}
          onPress={() => onOpenDomain(domain.domainId)}
        />
      ))}
    </Card>
  );
}

function SummaryCard({ state }: { readonly state: Ready }) {
  const theme = useTheme();
  const { result } = state;
  const rows: { id: string; label: string; value: string }[] = [
    { id: 'answered', label: s.answered, value: String(result.answered) },
    { id: 'unanswered', label: s.unanswered, value: String(result.unanswered) },
    { id: 'flagged', label: s.flagged, value: String(result.flagged) },
    {
      id: 'time',
      label: s.timeUsedTitle,
      value: s.minutesValue(minutesOf(result.timeUsedMs), minutesOf(result.timeLimitMs)),
    },
  ];
  return (
    <Card testID="results-summary">
      <Text variant="titleLg" color="primary" accessibilityRole="header">
        {s.summaryTitle}
      </Text>
      {rows.map((row) => (
        <View
          key={row.id}
          accessible
          accessibilityLabel={`${row.label}: ${row.value}`}
          testID={`results-summary-${row.id}`}
          style={[styles.line, { gap: theme.spacing.md }]}
        >
          <Text variant="bodyMd" color="onSurfaceVariant">
            {row.label}
          </Text>
          <Text
            variant="labelLg"
            color="primary"
            tabular
            testID={`results-summary-${row.id}-value`}
          >
            {row.value}
          </Text>
        </View>
      ))}
    </Card>
  );
}

function Footer({
  state,
  onReview,
  onRetake,
  onBack,
}: {
  readonly state: Ready;
  readonly onReview: () => void;
  readonly onRetake: (n: number) => void;
  readonly onBack: () => void;
}) {
  const theme = useTheme();
  const { number } = state;
  return (
    <View
      style={{
        gap: theme.spacing.sm,
        paddingHorizontal: theme.spacing.pageMargin,
        paddingVertical: theme.spacing.md,
        backgroundColor: theme.colors.surfaceCard,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: theme.colors.outline,
      }}
    >
      <Button
        label={s.reviewAnswers}
        icon="review-grid"
        fullWidth
        onPress={onReview}
        testID="results-review"
      />
      {number === null ? null : (
        <Button
          label={s.retake}
          icon="retry"
          variant="secondary"
          fullWidth
          onPress={() => onRetake(number)}
          testID="results-retake"
        />
      )}
      <Button
        label={s.backToExams}
        variant="outline"
        fullWidth
        onPress={onBack}
        testID="results-back-to-exams"
      />
    </View>
  );
}

/** Whether "Retake wrong answers" shows: the attempt has a wrong or unanswered question (5c). */
export function hasWrongAnswers(state: Ready): boolean {
  return state.result.items.some((item) => !item.isCorrect);
}

export interface ResultsViewProps {
  /** The last exam changes were never saved, so they are not in these results (PROMPT 020.1). */
  readonly unsaved?: boolean;
  readonly state: ResultsState;
  readonly onRetry: () => void;
  readonly onBackToExams: () => void;
  readonly onOpenDomain: (attemptId: string, domainId: string) => void;
  readonly onReview: (attemptId: string) => void;
  readonly onRetake: (simulationNumber: number) => void;
  /** Starts a practice set of this attempt's wrong and unanswered questions (PROMPT 015, 5c). */
  readonly onRetakeWrong?: (attemptId: string) => void;
}

/** The results screen (PROMPT 013, design/exam_results) for a given state. Pure. */
export function ResultsView({
  state,
  unsaved = false,
  onRetry,
  onBackToExams,
  onOpenDomain,
  onReview,
  onRetake,
  onRetakeWrong,
}: ResultsViewProps) {
  const theme = useTheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.surface }} testID="results">
      <Header state={state} onClose={onBackToExams} />
      {state.kind === 'loading' || state.kind === 'in_progress' || state.kind === 'abandoned' ? (
        <LoadingState label={s.loading} testID="results-loading" />
      ) : null}
      {state.kind === 'not_found' ? (
        <EmptyState
          title={s.notFoundTitle}
          message={s.notFoundMessage}
          icon="error"
          actionLabel={s.backToExams}
          onAction={onBackToExams}
          testID="results-not-found"
        />
      ) : null}
      {state.kind === 'content_missing' ? (
        <EmptyState
          title={s.contentMissingTitle}
          message={s.contentMissingMessage}
          icon="error"
          actionLabel={s.backToExams}
          onAction={onBackToExams}
          testID="results-content-missing"
        />
      ) : null}
      {state.kind === 'error' ? (
        <ErrorState
          title={s.errorTitle}
          message={s.errorMessage}
          onRetry={onRetry}
          testID="results-error"
        />
      ) : null}
      {state.kind === 'ready' ? (
        <>
          {unsaved ? (
            <Banner tone="error" message={s.unsavedChanges} testID="results-unsaved" />
          ) : null}
          <ScrollView
            contentContainerStyle={{
              paddingHorizontal: theme.spacing.pageMargin,
              paddingVertical: theme.spacing.lg,
              gap: theme.spacing.lg,
            }}
            testID="results-content"
          >
            <ScoreCard state={state} />
            <DomainsCard
              state={state}
              onOpenDomain={(domainId) => onOpenDomain(state.attemptId, domainId)}
            />
            <SummaryCard state={state} />
            {onRetakeWrong === undefined || !hasWrongAnswers(state) ? null : (
              <Button
                label={appStrings.practice.retakeWrong}
                icon="practice"
                variant="outline"
                fullWidth
                onPress={() => onRetakeWrong(state.attemptId)}
                testID="results-retake-wrong"
              />
            )}
          </ScrollView>
          <Footer
            state={state}
            onReview={() => onReview(state.attemptId)}
            onRetake={onRetake}
            onBack={onBackToExams}
          />
        </>
      ) : null}
    </SafeAreaView>
  );
}

/** The results route's screen: reads the state, redirects (2f) and navigates. */
export function ResultsScreen({
  rawAttemptId,
  unsaved = false,
}: {
  readonly rawAttemptId: unknown;
  readonly unsaved?: boolean;
}) {
  const router = useRouter();
  const { state, reload } = useResultsState(rawAttemptId);
  useResultsRedirect(state);
  const backToExams = useBackToExams();
  return (
    <ResultsView
      state={state}
      unsaved={unsaved}
      onRetry={reload}
      onBackToExams={backToExams}
      onOpenDomain={(attemptId, domainId) =>
        router.push(`/subtopics/${attemptId}?domain=${encodeURIComponent(domainId)}`)
      }
      onReview={(attemptId) => router.push(`/review/${attemptId}`)}
      onRetake={(n) => router.push(`/simulation/${n}`)}
      onRetakeWrong={(attemptId) =>
        router.push(
          sessionHref({
            scope: { kind: 'retake', attemptId },
            size: DEFAULT_SET_SIZE,
            source: 'retake',
          }),
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
