import { useFocusEffect, useRouter } from 'expo-router';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, ScrollView, View } from 'react-native';

import { useServices } from '@/bootstrap/ServicesContext';
import {
  Button,
  Card,
  EmptyState,
  Icon,
  IconButton,
  LoadingState,
  OptionButton,
  ProgressBar,
  Screen,
  Text,
  type IconName,
} from '@/components';
import { applyExamAction, effectiveNow, type ExamAction } from '@/data/services/examSessionService';
import { getProgress, type ExamSession, type SessionAnswer, type SessionItem } from '@/engine';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import { CalculatorModal } from './CalculatorModal';
import { ExamDialog } from './ExamDialog';
import { ExamTimer, TimerWatch } from './ExamTimer';
import { claimFiveMinuteBanner } from './fiveMinuteBanner';
import { compactActions } from './pendingActions';
import { ReviewGrid } from './ReviewGrid';

const s = appStrings.exam;
const g = appStrings.grid;

type LoadState =
  | { readonly kind: 'not_found' }
  /** Finished, or submitted now because time ran out: the screen goes to the results. */
  | { readonly kind: 'finished' }
  | {
      readonly kind: 'ready';
      readonly stems: Readonly<Record<string, string>>;
      readonly calculatorAllowed: boolean;
      readonly live: Live;
    };

/**
 * Opens the attempt: restores its answers, flags and question (4c), and submits it first if its
 * time ran out while it was closed (openSimulation).
 */
function openAttempt(services: ReturnType<typeof useServices>, attemptId: string): LoadState {
  try {
    const opened = services.sessions.openSimulation(attemptId);
    if (!opened.ok) {
      return opened.error.code === 'time_expired_submitted'
        ? { kind: 'finished' }
        : { kind: 'not_found' };
    }
    if (opened.session.status !== 'in_progress') return { kind: 'finished' };
    return {
      kind: 'ready',
      stems: opened.stems,
      calculatorAllowed: services.getExamConfig(opened.session.examId)?.calculatorAllowed === true,
      live: { session: opened.session, position: opened.currentPosition },
    };
  } catch {
    return { kind: 'not_found' };
  }
}

interface Live {
  readonly session: ExamSession;
  readonly position: number;
}

/** The stem, the options and "Clear answer". Re-renders only when its question or answer changes. */
const QuestionView = memo(function QuestionView({
  item,
  answer,
  stem,
  onSelect,
  onClear,
}: {
  readonly item: SessionItem;
  readonly answer: SessionAnswer;
  readonly stem: string;
  readonly onSelect: (position: number, optionIndex: number) => void;
  readonly onClear: (position: number) => void;
}) {
  const theme = useTheme();
  return (
    <ScrollView
      contentContainerStyle={{ padding: theme.spacing.pageMargin, gap: theme.spacing.lg }}
      testID="exam-question"
    >
      <Card variant="elevated">
        <Text variant="bodyLg" color="onSurface" testID="exam-stem">
          {stem}
        </Text>
      </Card>
      <View accessibilityRole="radiogroup" accessibilityLabel={s.answerChoices} style={{ gap: 12 }}>
        {item.options.map((option, index) => (
          <OptionButton
            key={index}
            letter={s.optionLetters[index] ?? String(index + 1)}
            text={option}
            state={answer.selectedIndex === index ? 'selected' : 'default'}
            // Tapping the selected option again keeps it: only "Clear answer" removes an answer.
            onPress={() => {
              if (answer.selectedIndex !== index) onSelect(item.position, index);
            }}
            testID={`exam-option-${index}`}
          />
        ))}
      </View>
      {answer.selectedIndex === null ? null : (
        <View style={{ alignItems: 'flex-end' }}>
          <Button
            label={s.clearAnswer}
            variant="text"
            size="sm"
            onPress={() => onClear(item.position)}
            testID="exam-clear"
          />
        </View>
      )}
    </ScrollView>
  );
});

function FlagToggle({
  flagged,
  onPress,
}: {
  readonly flagged: boolean;
  readonly onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="togglebutton"
      accessibilityLabel={flagged ? s.unflagLabel : s.flagLabel}
      accessibilityState={{ checked: flagged }}
      onPress={onPress}
      testID="exam-flag"
      hitSlop={6}
      style={{
        minHeight: 32,
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.xs,
        paddingHorizontal: theme.spacing.md,
        borderRadius: theme.radii.full,
        borderWidth: 1,
        borderColor: flagged ? theme.colors.accent : theme.colors.outline,
        backgroundColor: flagged ? theme.colors.accentContainer : theme.colors.surface,
      }}
    >
      <Icon
        name={flagged ? 'flag-filled' : 'flag'}
        size={18}
        color={flagged ? 'onAccentContainer' : 'onSurfaceVariant'}
        testID={flagged ? 'exam-flag-icon-on' : 'exam-flag-icon-off'}
      />
      <Text
        variant="labelSm"
        color={flagged ? 'onAccentContainer' : 'onSurfaceVariant'}
        testID="exam-flag-text"
      >
        {flagged ? s.flagged : s.flag}
      </Text>
    </Pressable>
  );
}

function ToolTab({
  icon,
  label,
  accessibilityLabel,
  onPress,
  testID,
}: {
  readonly icon: IconName;
  readonly label: string;
  readonly accessibilityLabel: string;
  readonly onPress: () => void;
  readonly testID: string;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      testID={testID}
      style={{
        minWidth: theme.layout.minTouchTarget,
        minHeight: theme.layout.minTouchTarget,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: theme.spacing.xs,
      }}
    >
      <Icon name={icon} size={22} color="primary" />
      <Text variant="labelSm" color="primary">
        {label}
      </Text>
    </Pressable>
  );
}

function Banner({
  tone,
  message,
  onDismiss,
  testID,
}: {
  readonly tone: 'error' | 'warning';
  readonly message: string;
  readonly onDismiss?: () => void;
  readonly testID: string;
}) {
  const theme = useTheme();
  const error = tone === 'error';
  return (
    <View
      accessibilityLiveRegion="polite"
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.sm,
        marginHorizontal: theme.spacing.pageMargin,
        marginTop: theme.spacing.sm,
        paddingHorizontal: theme.spacing.md,
        paddingVertical: theme.spacing.sm,
        borderRadius: theme.radii.sm,
        backgroundColor: error ? theme.colors.errorContainer : theme.colors.accentContainer,
      }}
    >
      <Icon
        name={error ? 'error' : 'warning'}
        size={18}
        color={error ? 'error' : 'onAccentContainer'}
      />
      <Text
        variant="bodySm"
        color={error ? 'onErrorContainer' : 'onAccentContainer'}
        style={{ flex: 1 }}
      >
        {message}
      </Text>
      {onDismiss === undefined ? null : (
        <Button
          label={s.dismiss}
          variant="text"
          size="sm"
          onPress={onDismiss}
          testID={`${testID}-dismiss`}
        />
      )}
    </View>
  );
}

/**
 * The question screen (design/exam_question) and the review grid (design/review_grid) of one
 * attempt. Every action is saved at once through the session service with the current question
 * (D37). If a save fails, the change stays in memory, a small banner says so, and the next action
 * sends it again with the new one. Time is read from the clock every tick (D29, D36); at zero the
 * attempt is submitted exactly once.
 */
export function ExamScreen({ attemptId }: { readonly attemptId: string }) {
  const router = useRouter();
  const services = useServices();
  const theme = useTheme();

  const [load] = useState<LoadState>(() => openAttempt(services, attemptId));
  const [live, setLive] = useState<Live | null>(load.kind === 'ready' ? load.live : null);
  const [mode, setMode] = useState<'question' | 'grid'>('question');
  const [saveFailed, setSaveFailed] = useState(false);
  const [fiveMinutes, setFiveMinutes] = useState(false);
  const [dialog, setDialog] = useState<'leave' | 'submit' | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  /** D39: the Leave dialog offers Retry and Leave anyway while a change is unsaved. */
  const [leaveUnsaved, setLeaveUnsaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [calculatorOpen, setCalculatorOpen] = useState(false);

  const liveRef = useRef<Live | null>(live);
  const pending = useRef<ExamAction[]>([]);
  /** Set once the attempt is finished here (submitted or timed out): nothing else may happen. */
  const finished = useRef(false);

  const commit = useCallback((next: Live) => {
    liveRef.current = next;
    setLive(next);
  }, []);

  const toResults = useCallback(() => {
    finished.current = true;
    router.replace(`/results/${attemptId}`);
  }, [router, attemptId]);

  const now = useCallback(() => {
    const current = liveRef.current;
    const clockNow = services.clock();
    return current === null ? clockNow : effectiveNow(clockNow, current.session);
  }, [services]);

  useEffect(() => {
    if (load.kind === 'finished') toResults();
  }, [load.kind, toResults]);

  /** Tries to save the actions waiting after a failed save. True when nothing is left waiting. */
  const flush = useCallback((): boolean => {
    if (pending.current.length === 0) return true;
    try {
      const result = services.sessions.applyActions(attemptId, pending.current);
      if (result.ok) {
        pending.current = [];
        setSaveFailed(false);
        return true;
      }
      if (
        result.error.code === 'time_expired_submitted' ||
        result.error.code === 'not_in_progress'
      ) {
        toResults();
      }
    } catch {
      // Treated as a failed save below.
    }
    setSaveFailed(true);
    return false;
  }, [services, attemptId, toResults]);

  const expire = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    try {
      // After the end time the engine records expired_submitted. If this write fails, the next
      // open submits it (openSimulation), so the results screen still finds it finished.
      services.sessions.submit(attemptId);
    } catch {
      // See above.
    }
    toResults();
  }, [services, attemptId, toResults]);

  const dispatch = useCallback(
    (action: ExamAction) => {
      const current = liveRef.current;
      if (finished.current || current === null) return;
      const local = applyExamAction(current.session, action, now());
      if (!local.ok) {
        if (local.error.code === 'time_expired') expire();
        return;
      }
      const position = action.type === 'goto' ? action.position : current.position;
      const batch = compactActions([...pending.current, action]);
      let result;
      try {
        result = services.sessions.applyActions(attemptId, batch);
      } catch {
        result = null;
      }
      if (result?.ok === true) {
        pending.current = [];
        setSaveFailed(false);
        commit({ session: result.session, position: result.currentPosition });
        return;
      }
      if (
        result !== null &&
        (result.error.code === 'time_expired_submitted' || result.error.code === 'not_in_progress')
      ) {
        toResults();
        return;
      }
      // 4b: keep the change in memory, say so, and send it again with the next action.
      pending.current = batch;
      setSaveFailed(true);
      commit({ session: local.session, position });
    },
    [services, attemptId, now, commit, expire, toResults],
  );

  const dispatchRef = useRef(dispatch);
  useEffect(() => {
    dispatchRef.current = dispatch;
  }, [dispatch]);
  const onSelect = useCallback(
    (position: number, optionIndex: number) =>
      dispatchRef.current({ type: 'select', position, optionIndex }),
    [],
  );
  const onClear = useCallback(
    (position: number) => dispatchRef.current({ type: 'clear', position }),
    [],
  );

  const openDialog = (which: 'leave' | 'submit') => {
    setDialogError(null);
    setDialog(which);
  };
  const closeDialog = () => {
    if (!busy) setDialog(null);
  };

  /** D38, D39: the X button, Android back and the escape gesture all open this. */
  const openLeave = () => {
    setLeaveUnsaved(pending.current.length > 0);
    openDialog('leave');
  };
  const exitToExams = () => {
    setDialog(null);
    router.dismissTo('/exams');
  };
  const leave = () => {
    // Nothing is waiting here, so this saves nothing; if a change is waiting after all, ask (D39).
    if (!flush()) {
      if (!finished.current) setLeaveUnsaved(true);
      return;
    }
    if (!finished.current) exitToExams();
  };
  /** D39 Retry: save the waiting changes again; if that works, leave as normal. */
  const retryAndLeave = () => {
    if (flush()) {
      if (!finished.current) exitToExams();
      return;
    }
    if (!finished.current) setDialogError(s.retryFailed);
  };
  /** D39 Leave anyway: the waiting changes are dropped, so the stored attempt stays as it was. */
  const leaveAnyway = () => {
    pending.current = [];
    setSaveFailed(false);
    exitToExams();
  };

  /**
   * Android back and the VoiceOver escape gesture: close the calculator, or go from the grid back to
   * the question, or ask before leaving. An open dialog handles back itself.
   */
  const goBack = (): boolean => {
    if (finished.current) return false;
    if (calculatorOpen) setCalculatorOpen(false);
    else if (mode === 'grid') setMode('question');
    else if (dialog === null) openLeave();
    return true;
  };
  const goBackRef = useRef(goBack);
  useEffect(() => {
    goBackRef.current = goBack;
  });

  const submitting = useRef(false);
  const confirmSubmit = () => {
    // A second tap while the first is running does nothing: the attempt is submitted once.
    if (submitting.current || finished.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      if (!flush()) {
        setDialogError(g.submitFailed);
        return;
      }
      if (finished.current) return;
      const result = services.sessions.submit(attemptId);
      if (result.ok || result.error.code === 'not_in_progress') {
        setDialog(null);
        toResults();
        return;
      }
      setDialogError(g.submitFailed);
    } catch {
      setDialogError(g.submitFailed);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  // 2f: Android back asks before leaving (the iOS swipe is off in the route). From the grid or the
  // calculator, back returns to the question; an open dialog handles back itself.
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () =>
        goBackRef.current(),
      );
      return () => subscription.remove();
    }, []),
  );

  if (load.kind === 'not_found') {
    return (
      <Screen testID="exam-screen">
        <EmptyState
          title={s.notFoundTitle}
          message={s.notFoundMessage}
          icon="error"
          actionLabel={s.backToExams}
          onAction={() => router.dismissTo('/exams')}
          testID="exam-not-found"
        />
      </Screen>
    );
  }
  if (load.kind === 'finished' || live === null) {
    return (
      <Screen testID="exam-screen">
        <LoadingState label={s.loading} />
      </Screen>
    );
  }

  const { session, position } = live;
  const total = session.items.length;
  const item = session.items[position - 1]!;
  const answer = session.answers[position - 1]!;
  const progress = getProgress(session);
  const timer = (size: 'md' | 'sm') => <ExamTimer endsAt={session.endsAt} now={now} size={size} />;

  const banners = (
    <>
      {saveFailed ? <Banner tone="error" message={s.saveFailed} testID="exam-save-failed" /> : null}
      {fiveMinutes ? (
        <Banner
          tone="warning"
          message={s.fiveMinutesBanner}
          onDismiss={() => setFiveMinutes(false)}
          testID="exam-five-minutes"
        />
      ) : null}
    </>
  );

  const dialogs = (
    <>
      <ExamDialog
        visible={dialog === 'leave'}
        title={s.leaveTitle}
        message={leaveUnsaved ? s.unsavedMessage : s.leaveMessage}
        buttons={
          leaveUnsaved
            ? [
                { id: 'retry', label: s.retry, variant: 'primary', onPress: retryAndLeave },
                {
                  id: 'leave-anyway',
                  label: s.leaveAnyway,
                  variant: 'destructive',
                  onPress: leaveAnyway,
                },
                { id: 'safe', label: s.stay, variant: 'outline', onPress: closeDialog },
              ]
            : [
                { id: 'safe', label: s.stay, variant: 'primary', onPress: closeDialog },
                { id: 'action', label: s.leave, variant: 'outline', onPress: leave },
              ]
        }
        onDismiss={closeDialog}
        error={dialogError}
        testID="exam-leave-dialog"
      />
      <ExamDialog
        visible={dialog === 'submit'}
        title={g.submitTitle}
        message={
          progress.unanswered > 0 || progress.flagged > 0
            ? g.submitWithGaps(progress.unanswered, progress.flagged)
            : g.submitMessage
        }
        buttons={[
          { id: 'safe', label: g.keepReviewing, variant: 'primary', onPress: closeDialog },
          {
            id: 'action',
            label: g.confirmSubmit,
            variant: 'outline',
            onPress: confirmSubmit,
            loading: busy,
          },
        ]}
        onDismiss={closeDialog}
        error={dialogError}
        testID="exam-submit-dialog"
      />
      {load.calculatorAllowed ? (
        <CalculatorModal
          attemptId={attemptId}
          visible={calculatorOpen}
          onClose={() => setCalculatorOpen(false)}
        />
      ) : null}
    </>
  );

  const watch = (
    <TimerWatch
      endsAt={session.endsAt}
      now={now}
      onExpire={expire}
      onBanner={() => {
        // Once per attempt while the app runs, even after leaving and reopening (PROMPT 012.1).
        if (claimFiveMinuteBanner(attemptId)) setFiveMinutes(true);
      }}
    />
  );

  if (mode === 'grid') {
    return (
      <Screen padded={false} testID="exam-screen">
        <View style={{ flex: 1 }} onAccessibilityEscape={goBack} testID="exam-escape">
          {watch}
          <ReviewGrid
            session={session}
            currentPosition={position}
            timer={timer('sm')}
            onBack={() => setMode('question')}
            onOpen={(target) => {
              setMode('question');
              if (target !== position) dispatch({ type: 'goto', position: target });
            }}
            onSubmit={() => openDialog('submit')}
          />
          {banners}
          {dialogs}
        </View>
      </Screen>
    );
  }

  return (
    <Screen padded={false} testID="exam-screen">
      <View style={{ flex: 1 }} onAccessibilityEscape={goBack} testID="exam-escape">
        {watch}
        <View
          style={{
            backgroundColor: theme.colors.surfaceCard,
            borderBottomWidth: 1,
            borderBottomColor: theme.colors.outline,
          }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: theme.spacing.xs,
              paddingLeft: theme.spacing.xs,
              paddingRight: theme.spacing.pageMargin,
              paddingVertical: theme.spacing.xs,
            }}
            testID="exam-header"
          >
            <IconButton icon="close" label={s.leaveLabel} onPress={openLeave} testID="exam-close" />
            <Text
              variant="titleMd"
              color="primary"
              accessibilityRole="header"
              style={{ flex: 1, flexShrink: 1, minWidth: 0 }}
              testID="exam-question-of"
            >
              {s.questionOf(position, total)}
            </Text>
            {timer('md')}
            <FlagToggle
              flagged={answer.flagged}
              onPress={() => dispatch({ type: 'flag', position, flagged: !answer.flagged })}
            />
          </View>
          <ProgressBar
            value={position / total}
            label={s.questionOf(position, total)}
            size="sm"
            square
            testID="exam-progress"
          />
        </View>
        {banners}
        <View style={{ flex: 1 }}>
          <QuestionView
            item={item}
            answer={answer}
            stem={load.stems[item.questionId] ?? ''}
            onSelect={onSelect}
            onClear={onClear}
          />
        </View>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: theme.spacing.sm,
            padding: theme.spacing.md,
            backgroundColor: theme.colors.surfaceCard,
            borderTopWidth: 1,
            borderTopColor: theme.colors.outline,
          }}
        >
          <Button
            label={s.previous}
            variant="outline"
            icon="chevron-left"
            disabled={position <= 1}
            onPress={() => dispatch({ type: 'goto', position: position - 1 })}
            testID="exam-previous"
          />
          <View style={{ flexDirection: 'row', gap: theme.spacing.xs }}>
            {load.calculatorAllowed ? (
              <ToolTab
                icon="calculator"
                label={s.calculator}
                accessibilityLabel={s.calculatorLabel}
                onPress={() => setCalculatorOpen(true)}
                testID="exam-calculator"
              />
            ) : null}
            <ToolTab
              icon="review-grid"
              label={s.review}
              accessibilityLabel={s.reviewLabel}
              onPress={() => setMode('grid')}
              testID="exam-review"
            />
          </View>
          <Button
            label={s.next}
            trailingIcon="chevron-right"
            onPress={() =>
              position >= total
                ? setMode('grid')
                : dispatch({ type: 'goto', position: position + 1 })
            }
            testID="exam-next"
          />
        </View>
        {dialogs}
      </View>
    </Screen>
  );
}
