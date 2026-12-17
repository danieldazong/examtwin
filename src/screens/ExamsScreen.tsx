import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useServices } from '@/bootstrap/ServicesContext';
import type { ExamConfig } from '@/config/schemas/examConfig';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  LoadingState,
  ProgressBar,
  Text,
} from '@/components';
import { pctTenths } from '@/engine';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import { countdownText } from './HomeScreen';
import { readinessLook } from './results/readinessView';
import { minutesOf } from './results/resultsData';
import { loadSimulationCatalog } from './simulationCatalog';
import { hasFullAccess, minutesLeft, simulationRows, type SimulationRow } from './simulationRows';
import { useCurrentExam } from './useCurrentExam';
import { useNow } from './useNow';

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

export type ExamsViewState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'no_exam' }
  | { readonly kind: 'error' }
  | {
      readonly kind: 'ready';
      readonly exam: ExamConfig;
      readonly rows: readonly SimulationRow[];
      readonly fullAccess: boolean;
      /** How many simulations are on the device. None gives the empty state. */
      readonly installedCount: number;
    };

export interface ExamsViewProps {
  readonly state: ExamsViewState;
  /** The clock's time (D29), for the in-progress card's minutes left. */
  readonly now: number;
  readonly countdown: string | null;
  /** The not-downloaded notice, or null. */
  readonly notice: string | null;
  /** Development builds only: the hint to load development content in the empty state. */
  readonly showDevHint: boolean;
  readonly onRetry: () => void;
  readonly onPressRow: (row: SimulationRow) => void;
  /** A completed simulation's latest results (PROMPT 013). */
  readonly onReview: (row: SimulationRow & { readonly kind: 'completed' }) => void;
  /** A new attempt of a completed simulation, through its Intro (D35 applies there). */
  readonly onRetake: (row: SimulationRow & { readonly kind: 'completed' }) => void;
  readonly onGoPremium: () => void;
}

function Header({
  exam,
  countdown,
}: {
  readonly exam: ExamConfig | null;
  readonly countdown: string | null;
}) {
  const theme = useTheme();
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
        {exam === null ? null : (
          <Text variant="labelSm" color="onSurfaceVariant" testID="exams-exam-line">
            {s.examLine(exam.name, exam.totalQuestions, exam.minutes)}
          </Text>
        )}
        <Text variant="titleLg" color="primary" accessibilityRole="header">
          {s.title}
        </Text>
      </View>
      {countdown === null ? null : (
        <View
          accessible
          accessibilityLabel={countdown}
          testID="exams-countdown"
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: theme.spacing.xs,
            backgroundColor: theme.colors.primaryContainer,
            borderRadius: theme.radii.full,
            paddingHorizontal: theme.spacing.md,
            paddingVertical: theme.spacing.xs,
          }}
        >
          <Icon name="calendar" size={16} color="primary" />
          <Text variant="labelMd" color="primary">
            {countdown}
          </Text>
        </View>
      )}
    </View>
  );
}

/** design/home_free_user's upsell card: lock tile, title, line and a soft "Go Premium" pill. */
function GoPremiumCard({
  count,
  onPress,
}: {
  readonly count: number;
  readonly onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Card onPress={onPress} accessibilityLabel={s.goPremiumLabel(count)} testID="exams-go-premium">
      <View style={styles.rowLine}>
        <View style={[styles.rowLine, { gap: theme.spacing.md, flexShrink: 1 }]}>
          <View
            style={{
              width: 40,
              height: 40,
              borderRadius: theme.radii.sm,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: theme.colors.primaryContainer,
            }}
          >
            <Icon name="lock" size={22} color="primary" />
          </View>
          <View style={{ flexShrink: 1, gap: theme.spacing.xs }}>
            <Text variant="titleMd" color="primary">
              {s.goPremiumTitle}
            </Text>
            <Text variant="bodySm" color="onSurfaceVariant">
              {s.goPremiumMessage(count)}
            </Text>
          </View>
        </View>
        <View
          style={{
            paddingHorizontal: theme.spacing.md,
            paddingVertical: theme.spacing.sm,
            borderRadius: theme.radii.sm,
            backgroundColor: theme.colors.primaryContainer,
          }}
        >
          <Text variant="labelSm" color="onPrimaryContainer">
            {s.goPremiumTitle}
          </Text>
        </View>
      </View>
    </Card>
  );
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
      <View style={[styles.rowLine, { gap: theme.spacing.sm }]}>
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
          <Text variant="monoSm" color="onPrimary" testID={`${id}-minutes-left`}>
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

function TrailingStatus({ row }: { readonly row: SimulationRow }) {
  const theme = useTheme();
  switch (row.kind) {
    case 'available':
      return (
        <View
          style={{
            paddingHorizontal: theme.spacing.md,
            paddingVertical: theme.spacing.sm,
            borderRadius: theme.radii.sm,
            backgroundColor: theme.colors.accent,
          }}
        >
          <Text variant="labelMd" color="onAccent">
            {s.start}
          </Text>
        </View>
      );
    case 'not_installed':
      return <Badge label={s.notDownloaded} icon="download" />;
    case 'locked':
      return <Badge label={s.premium} icon="lock" />;
    default:
      return null;
  }
}

/**
 * design/exams' completed row: title with the latest score and readiness, time used and the
 * attempt count, then Review (the latest results) and Retake (PROMPT 013). Not pressable itself.
 */
function CompletedCard({
  row,
  now,
  onReview,
  onRetake,
}: {
  readonly row: SimulationRow & { readonly kind: 'completed' };
  readonly now: number;
  readonly onReview: () => void;
  readonly onRetake: () => void;
}) {
  const theme = useTheme();
  const look = readinessLook(row.readiness);
  return (
    <Card style={{ minHeight: theme.layout.minTouchTarget }}>
      <View
        accessible
        accessibilityLabel={rowLabel(row, now)}
        testID={`exams-row-${row.number}`}
        style={{ gap: theme.spacing.xs }}
      >
        <View style={[styles.rowLine, { justifyContent: 'flex-start', gap: theme.spacing.sm }]}>
          <Text variant="titleMd" color="onSurface">
            {s.simulation(row.number)}
          </Text>
          <Badge label={formatScore(row.scorePct)} tone={look.badgeTone} icon={look.icon} />
        </View>
        <Text variant="bodySm" color="onSurfaceVariant" testID={`exams-row-${row.number}-details`}>
          {s.completedDetails(
            look.label,
            minutesOf(row.timeUsedMs),
            minutesOf(row.timeLimitMs),
            row.attempts,
          )}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
        <Button
          label={s.review}
          variant="outline"
          size="sm"
          onPress={onReview}
          accessibilityHint={s.reviewLabel(row.number)}
          testID={`exams-review-${row.number}`}
        />
        <Button
          label={s.retake}
          variant="outline"
          size="sm"
          icon="retry"
          onPress={onRetake}
          accessibilityHint={s.retakeLabel(row.number)}
          testID={`exams-retake-${row.number}`}
        />
      </View>
    </Card>
  );
}

/** design/exams' elevated row: title, line and status (available, not downloaded, locked). */
function SimulationCard({
  row,
  exam,
  onPress,
}: {
  readonly row: SimulationRow;
  readonly exam: ExamConfig;
  readonly onPress: () => void;
}) {
  const theme = useTheme();
  const startable = row.kind === 'available';
  const line =
    row.kind === 'not_installed'
      ? s.notDownloadedLine
      : s.details(exam.totalQuestions, exam.minutes);
  return (
    <Card
      onPress={onPress}
      accessibilityLabel={rowLabel(row, 0)}
      testID={`exams-row-${row.number}`}
      style={{ minHeight: theme.layout.minTouchTarget }}
    >
      <View style={[styles.rowLine, { gap: theme.spacing.md }]}>
        <View style={{ flexShrink: 1, gap: theme.spacing.xs }}>
          <View style={[styles.rowLine, { justifyContent: 'flex-start', gap: theme.spacing.sm }]}>
            <Text variant="titleMd" color={startable ? 'primary' : 'onSurface'}>
              {s.simulation(row.number)}
            </Text>
          </View>
          <Text variant="bodySm" color="onSurfaceVariant">
            {line}
          </Text>
        </View>
        <TrailingStatus row={row} />
      </View>
    </Card>
  );
}

function ReadyList({
  state,
  now,
  notice,
  showDevHint,
  onPressRow,
  onReview,
  onRetake,
  onGoPremium,
}: Pick<
  ExamsViewProps,
  'now' | 'notice' | 'showDevHint' | 'onPressRow' | 'onReview' | 'onRetake' | 'onGoPremium'
> & {
  readonly state: ExamsViewState & { readonly kind: 'ready' };
}) {
  const theme = useTheme();
  if (state.installedCount === 0) {
    return (
      <EmptyState
        title={s.emptyTitle}
        message={showDevHint ? `${s.emptyMessage}\n\n${s.emptyDevHint}` : s.emptyMessage}
        icon="exams"
        testID="exams-empty"
      />
    );
  }
  const active = state.rows.find((row) => row.kind === 'in_progress');
  return (
    <ScrollView
      contentContainerStyle={{
        paddingHorizontal: theme.spacing.pageMargin,
        paddingVertical: theme.spacing.lg,
        gap: theme.spacing.md,
      }}
      testID="exams-list"
    >
      {notice === null ? null : (
        <View
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          testID="exams-notice"
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: theme.spacing.sm,
            padding: theme.spacing.md,
            borderRadius: theme.radii.md,
            backgroundColor: theme.colors.primaryContainer,
          }}
        >
          <Icon name="info" size={20} color="primary" />
          <Text variant="bodyMd" color="onPrimaryContainer" style={{ flexShrink: 1 }}>
            {notice}
          </Text>
        </View>
      )}
      {state.fullAccess ? null : (
        <GoPremiumCard count={state.exam.simulationsCount} onPress={onGoPremium} />
      )}
      {active === undefined || active.kind !== 'in_progress' ? null : (
        <InProgressCard row={active} now={now} onPress={() => onPressRow(active)} />
      )}
      {state.rows
        .filter((row) => row.kind !== 'in_progress')
        .map((row) =>
          row.kind === 'completed' ? (
            <CompletedCard
              key={row.number}
              row={row}
              now={now}
              onReview={() => onReview(row)}
              onRetake={() => onRetake(row)}
            />
          ) : (
            <SimulationCard
              key={row.number}
              row={row}
              exam={state.exam}
              onPress={() => onPressRow(row)}
            />
          ),
        )}
    </ScrollView>
  );
}

/** The Exams list (S3) for a given state. Pure: ExamsScreen below reads the data. */
export function ExamsView({
  state,
  now,
  countdown,
  notice,
  showDevHint,
  onRetry,
  onPressRow,
  onReview,
  onRetake,
  onGoPremium,
}: ExamsViewProps) {
  const theme = useTheme();
  return (
    <SafeAreaView
      edges={['top', 'right', 'left']}
      style={{ flex: 1, backgroundColor: theme.colors.surface }}
      testID="tab-exams"
    >
      <Header exam={state.kind === 'ready' ? state.exam : null} countdown={countdown} />
      {state.kind === 'loading' ? <LoadingState label={s.loading} testID="exams-loading" /> : null}
      {state.kind === 'error' ? (
        <ErrorState
          title={s.errorTitle}
          message={s.errorMessage}
          onRetry={onRetry}
          testID="exams-error"
        />
      ) : null}
      {state.kind === 'no_exam' ? (
        <EmptyState
          title={appStrings.intro.noExamTitle}
          message={appStrings.intro.noExamMessage}
          icon="exams"
          testID="exams-no-exam"
        />
      ) : null}
      {state.kind === 'ready' ? (
        <ReadyList
          state={state}
          now={now}
          notice={notice}
          showDevHint={showDevHint}
          onPressRow={onPressRow}
          onReview={onReview}
          onRetake={onRetake}
          onGoPremium={onGoPremium}
        />
      ) : null}
    </SafeAreaView>
  );
}

/** Reads the current exam's simulations; every focus re-reads them (e.g. after the Intro). */
function useExamsState(exam: ExamConfig | null): {
  readonly state: ExamsViewState;
  readonly reload: () => void;
} {
  const services = useServices();
  const read = useCallback((): ExamsViewState => {
    if (exam === null) return { kind: 'no_exam' };
    try {
      const result = loadSimulationCatalog(services, exam);
      if (!result.ok) return { kind: 'error' };
      const { inputs } = result.catalog;
      return {
        kind: 'ready',
        exam,
        rows: simulationRows(inputs),
        fullAccess: hasFullAccess(inputs),
        installedCount: inputs.installed.size,
      };
    } catch {
      // A thrown storage error is shown as the error state, never as a crash.
      return { kind: 'error' };
    }
  }, [services, exam]);
  const [state, setState] = useState<ExamsViewState>({ kind: 'loading' });
  const reload = useCallback(() => setState(read()), [read]);
  useFocusEffect(reload);
  return { state, reload };
}

/** The Exams tab (S3). Access always comes from the access policy, through simulationRows. */
export function ExamsScreen() {
  const router = useRouter();
  const { clock } = useServices();
  const { current } = useCurrentExam();
  const now = useNow(clock);
  const { state, reload } = useExamsState(current?.config ?? null);
  const [notice, setNotice] = useState<string | null>(null);

  const onPressRow = useCallback(
    (row: SimulationRow) => {
      if (row.kind === 'not_installed') {
        // Nothing is downloaded in this build: say so, with no network call.
        setNotice(s.notDownloadedNotice(row.number));
        return;
      }
      setNotice(null);
      if (row.kind === 'locked') {
        router.push('/paywall');
        return;
      }
      router.push(`/simulation/${row.number}`);
    },
    [router],
  );

  return (
    <ExamsView
      state={state}
      now={now}
      countdown={countdownText(current?.examDate ?? null, now)}
      notice={notice}
      showDevHint={__DEV__}
      onRetry={reload}
      onPressRow={onPressRow}
      onReview={(row) => router.push(`/results/${row.attemptId}`)}
      onRetake={(row) => {
        setNotice(null);
        router.push(`/simulation/${row.number}`);
      }}
      onGoPremium={() => router.push('/paywall')}
    />
  );
}

const styles = StyleSheet.create({
  rowLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
