import { useRouter } from 'expo-router';
import { useCallback, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useServices } from '@/bootstrap/ServicesContext';
import type { ExamConfig } from '@/config/schemas/examConfig';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  IconButton,
  LoadingState,
  ProgressBar,
  Text,
} from '@/components';
import { examCountdown } from '@/lib/dates';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import { QuestionOfTheDayCard } from './home/QuestionOfTheDayCard';
import { AccountNotice } from './settings/AccountNotice';
import { TodayPlanCard } from './home/TodayPlanCard';
import { planItemHref } from './home/todayPlanData';
import type { PlanItem } from '@/engine';
import { InProgressCard } from './simulationCards';
import type { DomainMastery } from '@/data/services/progressService';

import { loadHome, type HomeReadiness, type HomeState } from './home/homeData';
import { masteryText } from './progress/progressData';
import { readinessLook } from './results/readinessView';
import { domainName } from './results/resultsData';
import { useCurrentExam } from './useCurrentExam';
import { useFocusReload } from './useFocusReload';
import { useNow } from './useNow';

const h = appStrings.home;

/** Countdown pill text (D32): hidden without a date or once the date has passed. */
export function countdownText(examDate: string | null, nowMs: number): string | null {
  const days = examCountdown(examDate, nowMs);
  if (days === null) return null;
  return days === 0 ? h.countdownToday : h.countdownDays(days);
}

/** The Home header from design/home: exam pill, countdown pill and the Settings gear (D32). */
function HomeHeader({
  shortName,
  countdown,
  onChangeExam,
  onOpenSettings,
}: {
  readonly shortName: string | null;
  readonly countdown: string | null;
  readonly onChangeExam: () => void;
  readonly onOpenSettings: () => void;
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
        backgroundColor: theme.colors.surface,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: theme.colors.outline,
      }}
    >
      {shortName === null ? (
        <View />
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={h.examPillLabel(shortName)}
          onPress={onChangeExam}
          hitSlop={4}
          testID="home-exam-pill"
          style={({ pressed }) => ({
            minHeight: 36,
            flexDirection: 'row',
            alignItems: 'center',
            gap: theme.spacing.xs,
            backgroundColor: theme.colors.surfaceCard,
            borderWidth: 1,
            borderColor: pressed ? theme.colors.primary : theme.colors.outline,
            borderRadius: theme.radii.full,
            paddingHorizontal: theme.spacing.md,
            paddingVertical: theme.spacing.xs,
          })}
        >
          <View
            style={{
              width: 8,
              height: 8,
              borderRadius: theme.radii.full,
              backgroundColor: theme.colors.accent,
            }}
          />
          <Text variant="titleMd" color="primary">
            {shortName}
          </Text>
          <Icon name="expand-more" size={22} color="primary" />
        </Pressable>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs }}>
        {countdown === null ? null : (
          <View
            accessible
            accessibilityLabel={countdown}
            testID="home-countdown"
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
        <IconButton
          icon="settings"
          label={h.settings}
          onPress={onOpenSettings}
          testID="home-settings"
        />
      </View>
    </View>
  );
}

/**
 * design/home's row of small domain bars (PROMPT 017, 4a): each domain's mastery over the last 30
 * days (D56) as a value in text over a bar, or "Not enough data".
 */
function DomainMiniBars({
  exam,
  domains,
}: {
  readonly exam: ExamConfig;
  readonly domains: readonly DomainMastery[];
}) {
  const theme = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        gap: theme.spacing.xs,
        paddingTop: theme.spacing.sm,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: theme.colors.outline,
      }}
      testID="home-domains"
    >
      {domains.map((domain) => {
        const name = domainName(exam, domain.domainId);
        const value = masteryText(domain);
        return (
          <View
            key={domain.domainId}
            accessible
            accessibilityLabel={appStrings.progress.statLabel(value, name)}
            style={{ flex: 1, justifyContent: 'space-between', gap: theme.spacing.sm }}
            testID={`home-domain-${domain.domainId}`}
          >
            <View style={{ gap: theme.spacing.xs }}>
              <Text
                variant={domain.percent === null ? 'labelSm' : 'monoSm'}
                color={domain.percent === null ? 'onSurfaceVariant' : 'primary'}
                testID={`home-domain-${domain.domainId}-value`}
              >
                {value}
              </Text>
              <ProgressBar value={(domain.percent ?? 0) / 100} label={name} size="md" />
            </View>
            <Text variant="labelSm" color="onSurfaceVariant">
              {name}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

/** design/home's readiness card (D41, provisional): the average of the last three scores. */
function ReadinessCard({
  exam,
  readiness,
  domains,
}: {
  readonly exam: ExamConfig;
  readonly readiness: HomeReadiness;
  readonly domains: readonly DomainMastery[] | null;
}) {
  const theme = useTheme();
  const look = readinessLook(readiness.readiness);
  const percent = appStrings.results.percent(readiness.tenths);
  return (
    <Card testID="home-readiness">
      <View
        accessible
        accessibilityLabel={h.readinessLabel(look.label, percent, readiness.count)}
        testID="home-readiness-summary"
        style={{ gap: theme.spacing.md }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: theme.spacing.md,
          }}
        >
          <View style={{ flexShrink: 1, gap: theme.spacing.xs }}>
            <Text variant="labelMd" color="onSurfaceVariant">
              {h.readinessTitle}
            </Text>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: theme.spacing.sm,
              }}
            >
              <Icon name={look.icon} size={22} color="primary" />
              <Text variant="headlineMd" color="primary" testID="home-readiness-label">
                {look.label}
              </Text>
              <View
                style={{
                  paddingHorizontal: theme.spacing.sm,
                  paddingVertical: theme.spacing.xs,
                  borderRadius: theme.radii.full,
                  backgroundColor: theme.colors.accentContainer,
                }}
              >
                <Text variant="labelSm" color="onAccentContainer">
                  {h.target(exam.readinessBands.ready)}
                </Text>
              </View>
            </View>
          </View>
          <Text variant="displayLgMobile" color="primary" testID="home-readiness-percent">
            {percent}
          </Text>
        </View>
        <ProgressBar value={readiness.tenths / 1000} label={h.readinessTitle} size="lg" />
        <Text variant="bodySm" color="onSurfaceVariant" testID="home-readiness-based-on">
          {h.basedOn(readiness.count)}
        </Text>
      </View>
      {domains === null ? null : <DomainMiniBars exam={exam} domains={domains} />}
    </Card>
  );
}

/**
 * Before any simulation is submitted: an invitation to take the first one (5b). The button shows
 * only when Simulation 1 can be started or resumed (onStart is null otherwise, PROMPT 014).
 */
function NoReadinessCard({ onStart }: { readonly onStart: (() => void) | null }) {
  const theme = useTheme();
  return (
    <Card testID="home-no-readiness">
      <View style={{ gap: theme.spacing.xs }}>
        <Text variant="labelMd" color="onSurfaceVariant">
          {h.readinessTitle}
        </Text>
        <Text variant="titleMd" color="primary" accessibilityRole="header">
          {h.noReadinessTitle(1)}
        </Text>
        <Text variant="bodySm" color="onSurfaceVariant">
          {h.noReadinessMessage}
        </Text>
      </View>
      {onStart === null ? null : (
        <Button
          label={h.startSimulation(1)}
          icon="play"
          fullWidth
          onPress={onStart}
          testID="home-start-first"
        />
      )}
    </Card>
  );
}

/**
 * Home's cards for a given state. Order (D60): the Continue card while a simulation is in
 * progress, then Today's plan, the Question of the Day and the readiness card.
 */
export function HomeCards({
  state,
  now,
  onRetry,
  onContinue,
  onStartFirst,
  onAnswerQotd,
  qotdSaveFailed = false,
  onOpenPlanItem,
  onOpenSettings,
}: {
  readonly state: HomeState;
  readonly now: number;
  readonly onRetry: () => void;
  readonly onContinue: (attemptId: string) => void;
  readonly onStartFirst: () => void;
  /** Opens where a plan item is done. Without it the plan card is not shown. */
  readonly onOpenPlanItem?: (item: PlanItem) => void;
  readonly onOpenSettings?: () => void;
  /** Answers today's Question of the Day. Without it the card cannot be answered. */
  readonly onAnswerQotd?: (questionId: string, index: number) => void;
  readonly qotdSaveFailed?: boolean;
}) {
  const theme = useTheme();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  /** Where the Question of the Day card is in the scroll content, measured on the device. */
  const qotdTop = useRef(0);
  switch (state.kind) {
    case 'loading':
      return <LoadingState testID="home-loading" />;
    case 'no_exam':
      return (
        <EmptyState
          title={appStrings.intro.noExamTitle}
          message={appStrings.intro.noExamMessage}
          icon="home"
          testID="home-no-exam"
        />
      );
    case 'error':
      return (
        <ErrorState
          title={h.loadErrorTitle}
          message={h.loadErrorMessage}
          onRetry={onRetry}
          testID="home-error"
        />
      );
    case 'ready': {
      const { active } = state;
      return (
        <ScrollView
          ref={scroll}
          contentContainerStyle={{
            paddingHorizontal: theme.spacing.pageMargin,
            paddingTop: theme.spacing.lg,
            paddingBottom: theme.spacing.xl,
            gap: theme.spacing.lg,
          }}
          testID="home-content"
        >
          {active === null ? null : (
            <InProgressCard
              row={active}
              now={now}
              heading={h.activeExam}
              onPress={() => onContinue(active.attemptId)}
              testID="home-continue"
            />
          )}
          {state.plan === null || onOpenPlanItem === undefined ? null : (
            <TodayPlanCard
              exam={state.exam}
              plan={state.plan}
              onOpen={onOpenPlanItem}
              onOpenSettings={onOpenSettings ?? (() => undefined)}
              onGoToQotd={() =>
                scroll.current?.scrollTo({ y: qotdTop.current - theme.spacing.lg, animated: true })
              }
            />
          )}
          {state.qotd === null ? null : (
            <View
              onLayout={(event) => {
                qotdTop.current = event.nativeEvent.layout.y;
              }}
              testID="home-qotd-place"
            >
              <QuestionOfTheDayCard
                today={state.qotd}
                onAnswer={onAnswerQotd ?? null}
                saveFailed={qotdSaveFailed}
                streak={state.streak}
              />
            </View>
          )}
          {state.readiness === null ? (
            <NoReadinessCard onStart={state.canStartFirst ? onStartFirst : null} />
          ) : (
            <ReadinessCard exam={state.exam} readiness={state.readiness} domains={state.domains} />
          )}
        </ScrollView>
      );
    }
  }
}

/**
 * Home tab (S2): header (D32) and the cards, in the order of D60.
 */
export function HomeScreen() {
  const theme = useTheme();
  const router = useRouter();
  const services = useServices();
  const { clock } = services;
  const { current } = useCurrentExam();
  // Re-read on focus and when the app comes back to the foreground, so the countdown is right
  // after midnight passes in the background (PROMPT 011).
  const now = useNow(clock);
  const exam = current?.config ?? null;
  const [state, setState] = useState<HomeState>({ kind: 'loading' });
  const [qotdSaveFailed, setQotdSaveFailed] = useState(false);
  const examDate = current?.examDate ?? null;
  const reload = useCallback(() => {
    setQotdSaveFailed(false);
    setState(loadHome(services, exam, { examDate, now: clock() }));
  }, [services, exam, examDate, clock]);
  useFocusReload(reload);
  const answerQotd = useCallback(
    (questionId: string, index: number) => {
      if (exam === null) return;
      let saved = false;
      try {
        saved = services.practice.answerQuestionOfTheDay(exam.id, questionId, index).ok;
      } catch {
        saved = false;
      }
      // Re-read either way: an answer saved meanwhile shows as it is, without an error.
      const next = loadHome(services, exam, { examDate, now: clock() });
      setState(next);
      const answered = next.kind === 'ready' && next.qotd !== null && next.qotd.answer !== null;
      setQotdSaveFailed(!saved && !answered);
    },
    [services, exam, examDate, clock],
  );
  return (
    <SafeAreaView
      edges={['top', 'right', 'left']}
      style={{ flex: 1, backgroundColor: theme.colors.surface }}
      testID="tab-home"
    >
      <HomeHeader
        shortName={current?.config.name ?? null}
        countdown={countdownText(current?.examDate ?? null, now)}
        onChangeExam={() => router.push('/exam-picker?mode=change')}
        onOpenSettings={() => router.push('/settings')}
      />
      {/* D77: only if it was not dismissed at the exam picker. */}
      <View style={{ paddingHorizontal: theme.spacing.pageMargin }}>
        <AccountNotice />
      </View>
      <HomeCards
        state={state}
        now={now}
        onRetry={reload}
        onContinue={(attemptId) => router.push(`/exam/${attemptId}`)}
        onStartFirst={() => router.push('/simulation/1')}
        onAnswerQotd={answerQotd}
        qotdSaveFailed={qotdSaveFailed}
        onOpenPlanItem={(item) => router.push(planItemHref(item))}
        onOpenSettings={() => router.push('/settings')}
      />
    </SafeAreaView>
  );
}
