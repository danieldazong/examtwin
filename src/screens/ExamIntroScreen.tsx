import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';

import { useServices } from '@/bootstrap/ServicesContext';
import type { ExamConfig } from '@/config/schemas/examConfig';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  IconButton,
  Screen,
  Text,
  type IconName,
} from '@/components';
import type { StartResult } from '@/data/services/examSessionService';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import { loadSimulationCatalog } from './simulationCatalog';
import { simulationRowState, type SimulationRow } from './simulationRows';
import { useCurrentExam } from './useCurrentExam';

const s = appStrings.intro;

/**
 * The route's simulation number, or null unless it is a whole number from 1 to simulationsCount
 * (written plainly: no sign, no leading zero, no decimals).
 */
export function parseSimulationNumber(raw: unknown, simulationsCount: number): number | null {
  if (typeof raw !== 'string' || !/^[1-9][0-9]{0,5}$/.test(raw)) return null;
  const number = Number(raw);
  return number <= simulationsCount ? number : null;
}

type IntroState =
  | { readonly kind: 'no_exam' }
  | { readonly kind: 'invalid'; readonly exam: ExamConfig }
  | { readonly kind: 'error' }
  | {
      readonly kind: 'ready';
      readonly exam: ExamConfig;
      readonly row: SimulationRow;
      /** Another simulation of this exam that is in progress (D35), or null. */
      readonly other: { readonly number: number; readonly attemptId: string } | null;
    };

function readIntro(
  services: ReturnType<typeof useServices>,
  exam: ExamConfig | null,
  rawNumber: unknown,
): IntroState {
  if (exam === null) return { kind: 'no_exam' };
  const number = parseSimulationNumber(rawNumber, exam.simulationsCount);
  if (number === null) return { kind: 'invalid', exam };
  try {
    const result = loadSimulationCatalog(services, exam);
    if (!result.ok) return { kind: 'error' };
    const { inputs } = result.catalog;
    const other = inputs.active !== null && inputs.active.number !== number ? inputs.active : null;
    return { kind: 'ready', exam, row: simulationRowState(number, inputs), other };
  } catch {
    // A thrown storage error is shown as the error state, never as a crash.
    return { kind: 'error' };
  }
}

function Fact({ icon, label }: { readonly icon: IconName; readonly label: string }) {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
      <Icon name={icon} size={20} color="primary" />
      <Text variant="bodyMd" color="onSurface">
        {label}
      </Text>
    </View>
  );
}

function Rule({ text }: { readonly text: string }) {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.sm }}>
      <Icon name="info" size={18} color="onSurfaceVariant" />
      <Text variant="bodyMd" color="onSurfaceVariant" style={{ flexShrink: 1 }}>
        {text}
      </Text>
    </View>
  );
}

/**
 * D35: another simulation is in progress. Resume it (primary), end it and start this one (asks
 * again first: the ended one is never scored), or Cancel (nothing changes).
 */
function OtherInProgress({
  other,
  number,
  confirming,
  busy,
  onResume,
  onEnd,
  onConfirmEnd,
  onKeep,
  onCancel,
}: {
  readonly other: { readonly number: number };
  readonly number: number;
  readonly confirming: boolean;
  readonly busy: boolean;
  readonly onResume: () => void;
  readonly onEnd: () => void;
  readonly onConfirmEnd: () => void;
  readonly onKeep: () => void;
  readonly onCancel: () => void;
}) {
  if (confirming) {
    return (
      <Card testID="intro-end-confirmation">
        <Text variant="titleMd" color="primary" accessibilityRole="header">
          {s.endTitle(other.number)}
        </Text>
        <Text variant="bodyMd" color="onSurface">
          {s.endMessage(other.number, number)}
        </Text>
        <Button
          label={s.endKeep(other.number)}
          fullWidth
          onPress={onKeep}
          testID="intro-end-keep"
        />
        <Button
          label={s.endConfirm(other.number, number)}
          variant="outline"
          fullWidth
          loading={busy}
          onPress={onConfirmEnd}
          testID="intro-end-confirm"
        />
      </Card>
    );
  }
  return (
    <Card testID="intro-other-in-progress">
      <Text variant="bodyMd" color="onSurface" accessibilityRole="alert">
        {s.otherInProgress(other.number)}
      </Text>
      <Button
        label={s.resumeOther(other.number)}
        icon="play"
        fullWidth
        onPress={onResume}
        testID="intro-resume-other"
      />
      <Button
        label={s.endAndStart(other.number, number)}
        variant="outline"
        fullWidth
        onPress={onEnd}
        testID="intro-end-and-start"
      />
      <Button label={s.cancel} variant="text" fullWidth onPress={onCancel} testID="intro-cancel" />
    </Card>
  );
}

/**
 * Exam Intro (S4, provisional: no design yet, revisited in PROMPT 014). Every value comes from the
 * exam's config. Start and Resume both go through startSimulation, which checks access again and
 * returns the running attempt instead of creating a second one.
 */
export function ExamIntroScreen({ rawNumber }: { readonly rawNumber: unknown }) {
  const theme = useTheme();
  const router = useRouter();
  const services = useServices();
  const { current } = useCurrentExam();
  const exam = current?.config ?? null;

  const read = useCallback(() => readIntro(services, exam, rawNumber), [services, exam, rawNumber]);
  const [state, setState] = useState<IntroState>(read);
  const [starting, setStarting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // D35: the second confirmation before ending the running simulation.
  const [confirmingEnd, setConfirmingEnd] = useState(false);
  // A ref, not state: a second tap must see the first one at once. It stays set after a start
  // that navigated away, and is cleared when this screen is shown again.
  const busy = useRef(false);
  const reload = useCallback(() => setState(read()), [read]);
  useFocusEffect(
    useCallback(() => {
      busy.current = false;
      setStarting(false);
      setConfirmingEnd(false);
      reload();
    }, [reload]),
  );

  const run = (begin: () => StartResult) => {
    if (busy.current) return;
    busy.current = true;
    setStarting(true);
    setMessage(null);
    let result: StartResult | null = null;
    try {
      result = begin();
    } catch {
      // A thrown storage error is a failed start: said below.
    }
    if (result?.ok === true) {
      router.push(`/exam/${result.attemptId}`);
      return;
    }
    busy.current = false;
    setStarting(false);
    setConfirmingEnd(false);
    if (result === null) {
      setMessage(s.startFailed);
      return;
    }
    if (result.error.code === 'access_denied') {
      setMessage(s.accessDenied);
      router.push('/paywall');
      return;
    }
    if (result.error.code === 'active_exists' || result.error.code === 'active_changed') {
      // Another simulation started meanwhile: show the choice for it (D35).
      reload();
      return;
    }
    setMessage(s.startFailed);
  };
  const start = (examId: string, number: number) =>
    run(() => services.sessions.startSimulation(examId, number));
  const endAndStart = (examId: string, number: number, activeAttemptId: string) =>
    run(() => services.sessions.endActiveAndStart(examId, number, activeAttemptId));

  const back = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
      <IconButton
        icon="back"
        label={s.back}
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/exams'))}
        testID="intro-back"
      />
    </View>
  );

  if (state.kind === 'no_exam') {
    return (
      <Screen testID="intro">
        {back}
        <EmptyState title={s.noExamTitle} message={s.noExamMessage} icon="exams" />
      </Screen>
    );
  }
  if (state.kind === 'invalid') {
    return (
      <Screen testID="intro">
        {back}
        <EmptyState
          title={s.invalidTitle}
          message={s.invalidMessage(state.exam.simulationsCount)}
          icon="error"
          testID="intro-invalid"
        />
      </Screen>
    );
  }
  if (state.kind === 'error') {
    return (
      <Screen testID="intro">
        {back}
        <ErrorState onRetry={reload} testID="intro-error" />
      </Screen>
    );
  }

  const { exam: config, row } = state;
  return (
    <Screen scroll testID="intro">
      {back}
      <Card variant="hero">
        <Text variant="labelMd" color="accent">
          {config.fullName}
        </Text>
        <Text variant="headlineLg" color="onPrimary" accessibilityRole="header">
          {s.simulation(row.number)}
        </Text>
      </Card>
      <Card testID="intro-facts">
        <Fact icon="exams" label={s.questions(config.totalQuestions)} />
        <Fact icon="timer" label={s.minutes(config.minutes)} />
        <Fact
          icon="calculator"
          label={config.calculatorAllowed ? s.calculatorAllowed : s.calculatorNotAllowed}
        />
      </Card>
      <Card testID="intro-rules">
        <Text variant="titleMd" color="primary" accessibilityRole="header">
          {s.rulesTitle}
        </Text>
        <Rule text={s.ruleFlags} />
        <Rule text={s.ruleTimer} />
        <Rule text={s.ruleUnscored} />
      </Card>

      {message === null ? null : (
        <Text variant="bodyMd" color="error" accessibilityRole="alert" testID="intro-message">
          {message}
        </Text>
      )}

      {row.kind === 'locked' ? (
        <>
          <Text variant="bodyMd" color="onSurfaceVariant" testID="intro-locked">
            {s.lockedMessage}
          </Text>
          <Button
            label={s.goPremium}
            icon="lock"
            fullWidth
            onPress={() => router.push('/paywall')}
            testID="intro-go-premium"
          />
        </>
      ) : row.kind === 'not_installed' ? (
        <>
          <Text variant="bodyMd" color="onSurfaceVariant" testID="intro-not-downloaded">
            {s.notDownloaded}
          </Text>
          {/* Never a dead end (PROMPT 014). */}
          <Button
            label={s.backToExams}
            variant="outline"
            fullWidth
            onPress={() => router.dismissTo('/exams')}
            testID="intro-back-to-exams"
          />
        </>
      ) : state.other !== null ? (
        <OtherInProgress
          other={state.other}
          number={row.number}
          confirming={confirmingEnd}
          busy={starting}
          onResume={() => router.push(`/exam/${state.other?.attemptId ?? ''}`)}
          onEnd={() => setConfirmingEnd(true)}
          onConfirmEnd={() => {
            if (state.other !== null) endAndStart(config.id, row.number, state.other.attemptId);
          }}
          onKeep={() => setConfirmingEnd(false)}
          onCancel={() => (router.canGoBack() ? router.back() : router.replace('/exams'))}
        />
      ) : (
        <Button
          label={row.kind === 'in_progress' ? s.resume : s.start}
          icon="play"
          fullWidth
          loading={starting}
          onPress={() => start(config.id, row.number)}
          testID="intro-start"
        />
      )}
    </Screen>
  );
}
