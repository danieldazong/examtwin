import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useServices } from '@/bootstrap/ServicesContext';
import type { ExamConfig } from '@/config/schemas/examConfig';
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  LoadingState,
  Text,
  type BadgeTone,
} from '@/components';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import { countdownText } from './HomeScreen';
import { loadSimulationCatalog } from './simulationCatalog';
import { hasFullAccess, simulationRows, type SimulationRow } from './simulationRows';
import { useCurrentExam } from './useCurrentExam';
import { useNow } from './useNow';

const s = appStrings.exams;

/** A stored score (tenths of a percent) as text: "74%" or "74.5%". */
export function formatScore(scorePctTenths: number): string {
  const value = scorePctTenths / 10;
  return s.score(Number.isInteger(value) ? value : Number(value.toFixed(1)));
}

/** The screen-reader label of a row, which always says the state in words (not colour alone). */
export function rowLabel(row: SimulationRow): string {
  switch (row.kind) {
    case 'in_progress':
      return s.rowLabel.in_progress(row.number);
    case 'completed':
      return s.rowLabel.completed(
        row.number,
        formatScore(row.scorePct),
        s.readiness[row.readiness],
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
  readonly countdown: string | null;
  /** The not-downloaded notice, or null. */
  readonly notice: string | null;
  /** Development builds only: the hint to load development content in the empty state. */
  readonly showDevHint: boolean;
  readonly onRetry: () => void;
  readonly onPressRow: (row: SimulationRow) => void;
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

/** design/exams' hero card for the simulation in progress. */
function InProgressCard({
  row,
  onPress,
}: {
  readonly row: SimulationRow & { readonly kind: 'in_progress' };
  readonly onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Card
      variant="hero"
      onPress={onPress}
      accessibilityLabel={rowLabel(row)}
      testID={`exams-row-${row.number}`}
    >
      <View style={styles.rowLine}>
        <Text variant="labelMd" color="accent">
          {s.inProgress}
        </Text>
        <Icon name="timer" size={18} color="accent" />
      </View>
      <Text variant="headlineMd" color="onPrimary">
        {s.simulation(row.number)}
      </Text>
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

const COMPLETED_TONE: Record<'ready' | 'close' | 'not_ready', BadgeTone> = {
  ready: 'success',
  close: 'accent',
  not_ready: 'accent',
};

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

/** design/exams' elevated row: title (with the score badge once completed), line, status. */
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
    row.kind === 'completed'
      ? s.completedLine(s.readiness[row.readiness])
      : row.kind === 'not_installed'
        ? s.notDownloadedLine
        : s.details(exam.totalQuestions, exam.minutes);
  return (
    <Card
      onPress={onPress}
      accessibilityLabel={rowLabel(row)}
      testID={`exams-row-${row.number}`}
      style={{ minHeight: theme.layout.minTouchTarget }}
    >
      <View style={[styles.rowLine, { gap: theme.spacing.md }]}>
        <View style={{ flexShrink: 1, gap: theme.spacing.xs }}>
          <View style={[styles.rowLine, { justifyContent: 'flex-start', gap: theme.spacing.sm }]}>
            <Text variant="titleMd" color={startable ? 'primary' : 'onSurface'}>
              {s.simulation(row.number)}
            </Text>
            {row.kind === 'completed' ? (
              <Badge
                label={formatScore(row.scorePct)}
                tone={COMPLETED_TONE[row.readiness]}
                icon={row.readiness === 'ready' ? 'check' : undefined}
              />
            ) : null}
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
  notice,
  showDevHint,
  onPressRow,
  onGoPremium,
}: Pick<ExamsViewProps, 'notice' | 'showDevHint' | 'onPressRow' | 'onGoPremium'> & {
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
        <InProgressCard row={active} onPress={() => onPressRow(active)} />
      )}
      {state.rows
        .filter((row) => row.kind !== 'in_progress')
        .map((row) => (
          <SimulationCard
            key={row.number}
            row={row}
            exam={state.exam}
            onPress={() => onPressRow(row)}
          />
        ))}
    </ScrollView>
  );
}

/** The Exams list (S3) for a given state. Pure: ExamsScreen below reads the data. */
export function ExamsView({
  state,
  countdown,
  notice,
  showDevHint,
  onRetry,
  onPressRow,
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
          notice={notice}
          showDevHint={showDevHint}
          onPressRow={onPressRow}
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
      countdown={countdownText(current?.examDate ?? null, now)}
      notice={notice}
      showDevHint={__DEV__}
      onRetry={reload}
      onPressRow={onPressRow}
      onGoPremium={() => router.push('/paywall')}
    />
  );
}

const styles = StyleSheet.create({
  rowLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
