import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { BackHandler, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useServices } from '@/bootstrap/ServicesContext';
import type { Services } from '@/bootstrap/services';
import type { ExamConfig } from '@/config/schemas/examConfig';
import type { Question } from '@/config/schemas/question';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  IconButton,
  OptionButton,
  Text,
  type OptionState,
} from '@/components';
import type { ActiveSimulation, DailyUsage } from '@/data/services/practiceService';
import { hashString } from '@/engine';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import { ExamDialog } from '../exam/ExamDialog';
import { AddToFlashcards } from '../flashcards/AddToFlashcards';
import { ReportLink } from '../report/ReportLink';
import { domainName, subtopicName } from '../results/resultsData';
import { useCurrentExam } from '../useCurrentExam';
import { InSimulationCard } from './InSimulationCard';
import { LimitCard } from './LimitCard';
import { parseSessionRequest, type SessionRequest } from './practiceData';

const p = appStrings.practice;

/** One checked answer of the set. */
export interface CheckedItem {
  readonly questionId: string;
  readonly selectedIndex: number;
  readonly correctIndex: number;
  readonly isCorrect: boolean;
}

export type SessionState =
  | { readonly kind: 'invalid' }
  | { readonly kind: 'empty' }
  /** Every question of the set is in the simulation in progress (PROMPT 016, step 1). */
  | { readonly kind: 'in_simulation'; readonly simulation: ActiveSimulation }
  | { readonly kind: 'error' }
  | { readonly kind: 'limit'; readonly usage: DailyUsage }
  | {
      readonly kind: 'question';
      readonly questions: readonly Question[];
      readonly index: number;
      readonly selected: number | null;
      /** The current question's checked answer, or null before Check answer. */
      readonly checked: CheckedItem | null;
      readonly done: readonly CheckedItem[];
      /** Set when today's free questions ran out: the set ends after this question (3b). */
      readonly limitUsage: DailyUsage | null;
      readonly checkFailed: boolean;
    }
  | {
      readonly kind: 'summary';
      readonly questions: readonly Question[];
      readonly done: readonly CheckedItem[];
    };

/** Builds a new set (PROMPT 015, 2b). The seed comes from a new id, so each set differs. */
export function startSession(
  services: Pick<Services, 'practice' | 'newId'>,
  exam: ExamConfig | null,
  request: SessionRequest | null,
): SessionState {
  if (exam === null || request === null) return { kind: 'invalid' };
  try {
    const built = services.practice.buildSet(exam.id, request.scope, {
      size: request.size,
      seed: hashString(services.newId()),
    });
    if (built.ok) {
      return built.questions.length === 0
        ? { kind: 'empty' }
        : {
            kind: 'question',
            questions: built.questions,
            index: 0,
            selected: null,
            checked: null,
            done: [],
            limitUsage: null,
            checkFailed: false,
          };
    }
    if (built.error.code === 'daily_limit_reached') {
      const usage = services.practice.dailyUsage(exam.id);
      return usage.ok ? { kind: 'limit', usage: usage.usage } : { kind: 'error' };
    }
    if (built.error.code === 'in_simulation') {
      const eligible = services.practice.eligibleQuestions(exam.id);
      if (eligible.ok && eligible.activeSimulation !== null) {
        return { kind: 'in_simulation', simulation: eligible.activeSimulation };
      }
      return { kind: 'error' };
    }
    return built.error.code === 'not_found' || built.error.code === 'invalid_input'
      ? { kind: 'empty' }
      : { kind: 'error' };
  } catch {
    return { kind: 'error' };
  }
}

/** The look of one option after checking: the correct one and the user's wrong one are marked. */
export function optionLook(
  checked: CheckedItem | null,
  selected: number | null,
  index: number,
): { readonly state: OptionState; readonly caption?: string } {
  if (checked === null) return { state: selected === index ? 'selected' : 'default' };
  const mine = checked.selectedIndex === index;
  if (index === checked.correctIndex) {
    return { state: 'correct', caption: mine ? p.yourAnswerCorrect : p.correctAnswer };
  }
  if (mine) return { state: 'incorrect', caption: p.yourAnswer };
  return { state: 'default' };
}

/** The explanation, or the fallback when there is none yet (2c). */
export function practiceExplanation(question: Pick<Question, 'explanation'>): string {
  const text = question.explanation.trim();
  return text.length === 0 ? p.noExplanation : text;
}

function ResultLine({
  isCorrect,
  testID,
}: {
  readonly isCorrect: boolean;
  readonly testID: string;
}) {
  const theme = useTheme();
  return (
    <View
      accessible
      accessibilityRole="alert"
      accessibilityLabel={isCorrect ? p.correct : p.incorrect}
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.sm,
        padding: theme.spacing.md,
        borderRadius: theme.radii.md,
        backgroundColor: isCorrect ? theme.colors.successContainer : theme.colors.errorContainer,
      }}
    >
      <Icon
        name={isCorrect ? 'check' : 'cross'}
        size={24}
        color={isCorrect ? 'success' : 'error'}
        testID={`${testID}-${isCorrect ? 'correct' : 'incorrect'}-icon`}
      />
      <Text variant="titleMd" color={isCorrect ? 'onSuccessContainer' : 'onErrorContainer'}>
        {isCorrect ? p.correct : p.incorrect}
      </Text>
    </View>
  );
}

function QuestionView({
  state,
  exam,
  now,
  onSelect,
  onCheck,
  onNext,
  onSeePlans,
}: {
  readonly state: SessionState & { readonly kind: 'question' };
  readonly exam: ExamConfig;
  readonly now: number;
  readonly onSelect: (index: number) => void;
  readonly onCheck: () => void;
  readonly onNext: () => void;
  readonly onSeePlans: () => void;
}) {
  const theme = useTheme();
  const question = state.questions[state.index]!;
  const { checked, limitUsage } = state;
  const last = state.index === state.questions.length - 1;
  const ending = last || limitUsage !== null;
  return (
    <>
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: theme.spacing.pageMargin,
          paddingVertical: theme.spacing.lg,
          gap: theme.spacing.lg,
        }}
        testID="practice-session-question"
      >
        <View style={{ gap: theme.spacing.xs }}>
          <Text variant="labelLg" color="primary" tabular testID="practice-session-position">
            {p.questionOf(state.index + 1, state.questions.length)}
          </Text>
          <Text variant="labelMd" color="onSurfaceVariant">
            {p.topic(domainName(exam, question.domain), subtopicName(exam, question.subtopic))}
          </Text>
        </View>
        <Card>
          <Text variant="bodyLg" color="onSurface" testID="practice-session-stem">
            {question.stem}
          </Text>
        </Card>
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={p.optionsLabel}
          style={{ gap: theme.spacing.sm }}
        >
          {question.options.map((option, index) => {
            const look = optionLook(checked, state.selected, index);
            return (
              <OptionButton
                key={index}
                letter={String.fromCharCode(65 + index)}
                text={option}
                state={look.state}
                caption={look.caption}
                onPress={
                  checked === null && limitUsage === null ? () => onSelect(index) : undefined
                }
                testID={`practice-option-${index}`}
              />
            );
          })}
        </View>
        {checked === null ? null : (
          <>
            <ResultLine isCorrect={checked.isCorrect} testID="practice-result" />
            <Card testID="practice-explanation">
              <Text variant="titleLg" color="primary" accessibilityRole="header">
                {p.explanationTitle}
              </Text>
              <Text variant="bodyMd" color="onSurface" testID="practice-explanation-text">
                {practiceExplanation(question)}
              </Text>
            </Card>
            <AddToFlashcards examId={exam.id} questionId={question.id} testID="practice-add-card" />
            <ReportLink examId={exam.id} questionId={question.id} testID="practice-report" />
          </>
        )}
        {limitUsage === null || limitUsage.limit === null ? null : (
          <LimitCard
            limit={limitUsage.limit}
            resetsAt={limitUsage.resetsAt}
            now={now}
            onSeePlans={onSeePlans}
            testID="practice-session-limit"
          />
        )}
      </ScrollView>
      <View
        style={{
          paddingHorizontal: theme.spacing.pageMargin,
          paddingVertical: theme.spacing.md,
          gap: theme.spacing.sm,
          backgroundColor: theme.colors.surfaceCard,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: theme.colors.outline,
        }}
      >
        {/* Next to the button, so a long question cannot hide it (PROMPT 020.1). */}
        {state.checkFailed ? (
          <Text
            variant="bodyMd"
            color="error"
            accessibilityRole="alert"
            testID="practice-check-error"
          >
            {p.checkError}
          </Text>
        ) : null}
        {checked === null && limitUsage === null ? (
          <Button
            label={p.checkAnswer}
            fullWidth
            disabled={state.selected === null}
            onPress={onCheck}
            testID="practice-check"
          />
        ) : (
          <Button
            label={ending ? p.seeSummary : p.next}
            trailingIcon={ending ? undefined : 'arrow-forward'}
            variant="secondary"
            fullWidth
            onPress={onNext}
            testID={ending ? 'practice-see-summary' : 'practice-next'}
          />
        )}
      </View>
    </>
  );
}

function SummaryView({
  state,
  onAgain,
  onDone,
}: {
  readonly state: SessionState & { readonly kind: 'summary' };
  readonly onAgain: () => void;
  readonly onDone: () => void;
}) {
  const theme = useTheme();
  const correct = state.done.filter((item) => item.isCorrect).length;
  const byId = new Map(state.questions.map((q) => [q.id, q] as const));
  return (
    <>
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: theme.spacing.pageMargin,
          paddingVertical: theme.spacing.lg,
          gap: theme.spacing.lg,
        }}
        testID="practice-summary"
      >
        <Card>
          <Text variant="labelMd" color="onSurfaceVariant">
            {p.summaryTitle}
          </Text>
          <Text variant="headlineMd" color="primary" tabular testID="practice-summary-score">
            {p.summaryScore(correct, state.done.length)}
          </Text>
        </Card>
        <Card>
          {state.done.map((item, i) => {
            const result = item.isCorrect ? p.correct : p.incorrect;
            return (
              <View
                key={item.questionId}
                accessible
                accessibilityLabel={p.summaryItem(i + 1, result)}
                testID={`practice-summary-item-${i + 1}`}
                style={{
                  flexDirection: 'row',
                  alignItems: 'flex-start',
                  gap: theme.spacing.sm,
                  paddingVertical: theme.spacing.sm,
                  borderTopWidth: i === 0 ? 0 : StyleSheet.hairlineWidth,
                  borderTopColor: theme.colors.outline,
                }}
              >
                <Icon
                  name={item.isCorrect ? 'check' : 'cross'}
                  size={22}
                  color={item.isCorrect ? 'success' : 'error'}
                />
                <View style={{ flexShrink: 1, gap: theme.spacing.xs }}>
                  <Text variant="labelMd" color="primary">
                    {`${p.questionOf(i + 1, state.done.length)} · ${result}`}
                  </Text>
                  <Text variant="bodySm" color="onSurfaceVariant" numberOfLines={2}>
                    {byId.get(item.questionId)?.stem ?? ''}
                  </Text>
                </View>
              </View>
            );
          })}
        </Card>
      </ScrollView>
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
          label={p.practiseAgain}
          icon="retry"
          fullWidth
          onPress={onAgain}
          testID="practice-again"
        />
        <Button
          label={p.done}
          variant="outline"
          fullWidth
          onPress={onDone}
          testID="practice-done"
        />
      </View>
    </>
  );
}

/**
 * A practice set (PROMPT 015, step 2): untimed, one question at a time with Check answer and
 * immediate feedback, then a summary. Leaving mid-set asks first; checked answers are already
 * saved and the set is not resumed (no keep-awake: practice lets the screen sleep).
 */
export function PracticeSessionScreen({ params }: { readonly params: Record<string, unknown> }) {
  const theme = useTheme();
  const router = useRouter();
  const services = useServices();
  const { current } = useCurrentExam();
  const exam = current?.config ?? null;
  const [request] = useState(() => parseSessionRequest(params));
  const [state, setState] = useState<SessionState>(() => startSession(services, exam, request));
  const [leaving, setLeaving] = useState(false);
  const now = services.clock();

  const exit = useCallback(
    () => (router.canGoBack() ? router.back() : router.replace('/practice')),
    [router],
  );
  const inSet = state.kind === 'question';
  const close = useCallback(() => (inSet ? setLeaving(true) : exit()), [inSet, exit]);

  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        close();
        return true;
      });
      return () => subscription.remove();
    }, [close]),
  );

  const check = () => {
    if (state.kind !== 'question' || state.selected === null || exam === null || request === null)
      return;
    const question = state.questions[state.index]!;
    const selected = state.selected;
    let result;
    try {
      result = services.practice.checkAnswer(exam.id, question.id, selected, request.source);
    } catch {
      setState({ ...state, checkFailed: true });
      return;
    }
    if (result.ok) {
      const item: CheckedItem = {
        questionId: question.id,
        selectedIndex: selected,
        correctIndex: result.correctIndex,
        isCorrect: result.answer.isCorrect,
      };
      const more = state.index < state.questions.length - 1;
      const ranOut = result.usage.limit !== null && result.usage.remaining === 0 && more;
      setState({
        ...state,
        checked: item,
        done: [...state.done, item],
        limitUsage: ranOut ? result.usage : null,
        checkFailed: false,
      });
    } else if (result.error.code === 'daily_limit_reached') {
      const usage = services.practice.dailyUsage(exam.id);
      setState(
        usage.ok
          ? { ...state, limitUsage: usage.usage, checkFailed: false }
          : { ...state, checkFailed: true },
      );
    } else {
      setState({ ...state, checkFailed: true });
    }
  };

  const next = () => {
    if (state.kind !== 'question') return;
    const last = state.index === state.questions.length - 1;
    if (last || state.limitUsage !== null) {
      setState({ kind: 'summary', questions: state.questions, done: state.done });
      return;
    }
    setState({
      ...state,
      index: state.index + 1,
      selected: null,
      checked: null,
      checkFailed: false,
    });
  };

  let body: React.ReactNode = null;
  switch (state.kind) {
    case 'invalid':
    case 'empty':
      body = (
        <EmptyState
          title={p.emptyTitle}
          message={p.emptyMessage}
          icon="practice"
          actionLabel={p.done}
          onAction={exit}
          testID="practice-session-empty"
        />
      );
      break;
    case 'in_simulation':
      body = (
        <ScrollView
          contentContainerStyle={{
            paddingHorizontal: theme.spacing.pageMargin,
            paddingVertical: theme.spacing.lg,
            gap: theme.spacing.lg,
          }}
        >
          <InSimulationCard
            simulation={state.simulation}
            onOpen={(attemptId) => router.replace(`/exam/${attemptId}`)}
            testID="practice-session-in-simulation"
          />
          <Button
            label={p.done}
            variant="outline"
            fullWidth
            onPress={exit}
            testID="practice-done"
          />
        </ScrollView>
      );
      break;
    case 'error':
      body = (
        <ErrorState
          title={p.errorTitle}
          message={p.errorMessage}
          onRetry={() => setState(startSession(services, exam, request))}
          testID="practice-session-error"
        />
      );
      break;
    case 'limit':
      body = (
        <ScrollView
          contentContainerStyle={{
            paddingHorizontal: theme.spacing.pageMargin,
            paddingVertical: theme.spacing.lg,
            gap: theme.spacing.lg,
          }}
        >
          {state.usage.limit === null ? null : (
            <LimitCard
              limit={state.usage.limit}
              resetsAt={state.usage.resetsAt}
              now={now}
              onSeePlans={() => router.push('/paywall')}
              testID="practice-session-limit"
            />
          )}
          <Button
            label={p.done}
            variant="outline"
            fullWidth
            onPress={exit}
            testID="practice-done"
          />
        </ScrollView>
      );
      break;
    case 'question':
      body =
        exam === null ? null : (
          <QuestionView
            state={state}
            exam={exam}
            now={now}
            onSelect={(index) => setState({ ...state, selected: index })}
            onCheck={check}
            onNext={next}
            onSeePlans={() => router.push('/paywall')}
          />
        );
      break;
    case 'summary':
      body = (
        <SummaryView
          state={state}
          onAgain={() => setState(startSession(services, exam, request))}
          onDone={exit}
        />
      );
      break;
  }

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: theme.colors.surface }}
      testID="practice-session"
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
        <IconButton icon="close" label={p.close} onPress={close} testID="practice-session-close" />
        <View style={{ flexShrink: 1 }}>
          {exam === null ? null : (
            <Text variant="labelSm" color="onSurfaceVariant">
              {p.examLine(exam.name)}
            </Text>
          )}
          <Text variant="titleMd" color="primary" accessibilityRole="header">
            {state.kind === 'summary' ? p.summaryTitle : p.sessionTitle}
          </Text>
        </View>
      </View>
      {body}
      <ExamDialog
        visible={leaving}
        title={p.leaveTitle}
        message={p.leaveMessage}
        onDismiss={() => setLeaving(false)}
        buttons={[
          {
            id: 'stay',
            label: p.keepPractising,
            variant: 'primary',
            onPress: () => setLeaving(false),
          },
          {
            id: 'leave',
            label: p.leave,
            variant: 'outline',
            onPress: () => {
              setLeaving(false);
              exit();
            },
          },
        ]}
        testID="practice-leave-dialog"
      />
    </SafeAreaView>
  );
}
