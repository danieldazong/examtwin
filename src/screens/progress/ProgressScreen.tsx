import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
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
  ProgressBar,
  Text,
} from '@/components';
import type { ActivityDay, FlashcardTotals, TrendPoint } from '@/data/services/progressService';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import type { HomeReadiness } from '../home/homeData';
import { readinessLook } from '../results/readinessView';
import { useCurrentExam } from '../useCurrentExam';
import { useFocusReload } from '../useFocusReload';
import { useNow } from '../useNow';
import {
  activityLabel,
  dayLabel,
  domainRows,
  loadProgress,
  scoreText,
  paceTexts,
  toExamText,
  type PaceTexts,
  trendLabel,
  type DomainRow,
  type ProgressState,
} from './progressData';

const p = appStrings.progress;
const h = appStrings.home;

/** Bars of the trend and activity charts: plain Views, no chart library (PROMPT 017, 3). */
const CHART_HEIGHT = 72;

/** A small hint inside a section that has nothing to show yet. */
function SectionHint({ text, testID }: { readonly text: string; readonly testID: string }) {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
      <Icon name="info" size={18} color="onSurfaceVariant" />
      <Text variant="bodySm" color="onSurfaceVariant" style={{ flexShrink: 1 }} testID={testID}>
        {text}
      </Text>
    </View>
  );
}

/** One stat under the readiness bar (design/progress): a value over its label. */
function Stat({
  value,
  label,
  testID,
}: {
  readonly value: string;
  readonly label: string;
  readonly testID: string;
}) {
  const theme = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={p.statLabel(value, label)}
      style={{ flex: 1, alignItems: 'center', gap: theme.spacing.xs }}
      testID={testID}
    >
      <Text variant="titleMd" color="primary" align="center" tabular testID={`${testID}-value`}>
        {value}
      </Text>
      <Text variant="bodySm" color="onSurfaceVariant" align="center">
        {label}
      </Text>
    </View>
  );
}

/** Up to 10 simulation scores, oldest to newest, as bars with their value above each one. */
function TrendBars({ trend }: { readonly trend: readonly TrendPoint[] }) {
  const theme = useTheme();
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={trendLabel(trend)}
      style={{ flexDirection: 'row', alignItems: 'flex-end', gap: theme.spacing.xs }}
      testID="progress-trend"
    >
      {trend.map((point, i) => (
        <View
          key={point.attemptId}
          style={{ flex: 1, alignItems: 'center', gap: theme.spacing.xs }}
          testID={`progress-trend-${i}`}
        >
          <Text variant="monoSm" color="primary" testID={`progress-trend-${i}-value`}>
            {scoreText(point)}
          </Text>
          <View
            style={{
              width: '100%',
              maxWidth: 28,
              height: Math.max(2, Math.round((point.scoreTenths / 1000) * CHART_HEIGHT)),
              backgroundColor: theme.colors.primary,
              borderTopLeftRadius: theme.radii.sm,
              borderTopRightRadius: theme.radii.sm,
            }}
          />
        </View>
      ))}
    </View>
  );
}

/** design/progress's readiness card, with the stats row and the score trend under it. */
function ReadinessSection({
  exam,
  readiness,
  trend,
  questionsDone,
  toExam,
  pace,
}: {
  readonly exam: ExamConfig;
  readonly readiness: HomeReadiness | null;
  readonly trend: readonly TrendPoint[];
  readonly questionsDone: number;
  readonly toExam: string;
  readonly pace: PaceTexts;
}) {
  const theme = useTheme();
  const look = readiness === null ? null : readinessLook(readiness.readiness);
  const percent = readiness === null ? null : appStrings.results.percent(readiness.tenths);
  return (
    <Card testID="progress-readiness">
      {readiness === null || look === null || percent === null ? (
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
      ) : (
        <View
          accessible
          accessibilityLabel={h.readinessLabel(look.label, percent, readiness.count)}
          style={{ gap: theme.spacing.md }}
          testID="progress-readiness-summary"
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
                <Text variant="headlineMd" color="primary" testID="progress-readiness-label">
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
            <Text variant="displayLgMobile" color="primary" testID="progress-readiness-percent">
              {percent}
            </Text>
          </View>
          <ProgressBar value={readiness.tenths / 1000} label={h.readinessTitle} size="lg" />
          <Text variant="bodySm" color="onSurfaceVariant">
            {h.basedOn(readiness.count)}
          </Text>
        </View>
      )}
      <View
        style={{
          gap: theme.spacing.sm,
          paddingTop: theme.spacing.sm,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: theme.colors.outline,
        }}
      >
        <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
          <Stat
            value={String(questionsDone)}
            label={p.questionsDone}
            testID="progress-questions-done"
          />
          <Stat value={toExam} label={p.toExam} testID="progress-to-exam" />
          <Stat value={pace.average} label={p.avgPace} testID="progress-avg-pace" />
        </View>
        <View style={{ alignItems: 'center', gap: theme.spacing.xs }}>
          <Text
            variant="bodySm"
            color="onSurfaceVariant"
            align="center"
            testID="progress-exam-pace"
          >
            {pace.exam}
          </Text>
          {pace.slower ? (
            <Text variant="labelMd" color="onSurface" align="center" testID="progress-pace-slower">
              {p.slowerThanExam}
            </Text>
          ) : null}
        </View>
      </View>
      <View
        style={{
          gap: theme.spacing.sm,
          paddingTop: theme.spacing.sm,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: theme.colors.outline,
        }}
      >
        <Text variant="titleMd" color="primary" accessibilityRole="header">
          {p.trendTitle}
        </Text>
        {trend.length === 0 ? (
          <SectionHint text={p.trendEmpty} testID="progress-trend-empty" />
        ) : (
          <TrendBars trend={trend} />
        )}
      </View>
    </Card>
  );
}

/** One domain: name, value label and bar (D28); the weakest one is highlighted with a word. */
function DomainBar({ row, onPress }: { readonly row: DomainRow; readonly onPress: () => void }) {
  const theme = useTheme();
  const testID = `progress-domain-${row.mastery.domainId}`;
  const label = p.masteryLabel(row.name, row.value, row.mastery.correct, row.mastery.answered);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={row.weakest ? p.weakestLabel(label) : label}
      accessibilityHint={p.domainHint}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => ({
        gap: theme.spacing.xs,
        padding: row.weakest ? theme.spacing.md : 0,
        borderRadius: theme.radii.sm,
        borderWidth: row.weakest ? 1 : 0,
        borderColor: theme.colors.accent,
        backgroundColor: row.weakest ? theme.colors.accentContainer : 'transparent',
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: theme.spacing.sm,
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: theme.spacing.xs,
            flexShrink: 1,
          }}
        >
          <Text variant="labelMd" color={row.weakest ? 'onAccentContainer' : 'onSurface'}>
            {row.name}
          </Text>
          {row.weakest ? (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: theme.spacing.xs,
                paddingHorizontal: theme.spacing.sm,
                paddingVertical: 2,
                borderRadius: theme.radii.full,
                backgroundColor: theme.colors.surfaceCard,
              }}
              testID={`${testID}-weakest`}
            >
              <Icon name="warning" size={14} color="streak" />
              <Text variant="labelSm" color="primary">
                {p.weakest}
              </Text>
            </View>
          ) : null}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs }}>
          <Text
            variant={row.mastery.percent === null ? 'labelSm' : 'monoMd'}
            color={row.mastery.percent === null ? 'onSurfaceVariant' : 'primary'}
            testID={`${testID}-value`}
          >
            {row.value}
          </Text>
          <Icon name="chevron-right" size={18} color="onSurfaceVariant" />
        </View>
      </View>
      <ProgressBar
        value={(row.mastery.percent ?? 0) / 100}
        label={row.name}
        size="lg"
        testID={`${testID}-bar`}
      />
    </Pressable>
  );
}

/** Seven days of activity as bars (questions plus cards), each with its counts in text. */
function ActivitySection({
  days,
  streak,
}: {
  readonly days: readonly ActivityDay[];
  readonly streak: number;
}) {
  const theme = useTheme();
  const totals = days.map((d) => d.questions + d.flashcards);
  const most = Math.max(1, ...totals);
  const empty = totals.every((n) => n === 0);
  return (
    <Card testID="progress-activity">
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: theme.spacing.sm,
        }}
      >
        <Text variant="titleLg" color="primary" accessibilityRole="header">
          {p.activityTitle}
        </Text>
        {streak > 0 ? (
          <Badge label={p.streak(streak)} tone="warning" icon="streak" />
        ) : (
          <Text variant="labelSm" color="onSurfaceVariant" testID="progress-no-streak">
            {p.noStreak}
          </Text>
        )}
      </View>
      {empty ? (
        <SectionHint text={p.activityEmpty} testID="progress-activity-empty" />
      ) : (
        <>
          <Text variant="labelSm" color="onSurfaceVariant">
            {p.activityKey}
          </Text>
          <View
            accessible
            accessibilityRole="image"
            accessibilityLabel={activityLabel(days)}
            style={{ flexDirection: 'row', alignItems: 'flex-end', gap: theme.spacing.xs }}
            testID="progress-activity-days"
          >
            {days.map((day, i) => (
              <View
                key={day.date}
                style={{ flex: 1, alignItems: 'center', gap: theme.spacing.xs }}
                testID={`progress-day-${i}`}
              >
                <View
                  style={{
                    width: '100%',
                    maxWidth: 28,
                    height: Math.max(2, Math.round((totals[i]! / most) * CHART_HEIGHT)),
                    backgroundColor: totals[i] === 0 ? theme.colors.outline : theme.colors.primary,
                    borderTopLeftRadius: theme.radii.sm,
                    borderTopRightRadius: theme.radii.sm,
                  }}
                />
                <Text variant="monoSm" color="onSurface" testID={`progress-day-${i}-counts`}>
                  {p.activityCounts(day.questions, day.flashcards)}
                </Text>
                <Text variant="labelSm" color="onSurfaceVariant">
                  {dayLabel(day, i === days.length - 1)}
                </Text>
              </View>
            ))}
          </View>
        </>
      )}
    </Card>
  );
}

function FlashcardsSection({ totals }: { readonly totals: FlashcardTotals }) {
  const theme = useTheme();
  const none = totals.newCount + totals.learning + totals.mastered === 0;
  return (
    <Card testID="progress-flashcards">
      <Text variant="titleLg" color="primary" accessibilityRole="header">
        {p.flashcardsTitle}
      </Text>
      {none ? (
        <SectionHint text={p.flashcardsEmpty} testID="progress-flashcards-empty" />
      ) : (
        <View style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
          <Stat value={String(totals.newCount)} label={p.newCards} testID="progress-cards-new" />
          <Stat
            value={String(totals.learning)}
            label={p.learningCards}
            testID="progress-cards-learning"
          />
          <Stat
            value={String(totals.mastered)}
            label={p.masteredCards}
            testID="progress-cards-mastered"
          />
        </View>
      )}
    </Card>
  );
}

/** The Progress tab's content for a state. Pure apart from the theme. */
export function ProgressView({
  state,
  examDate,
  now,
  onRetry,
  onOpenDomain,
}: {
  readonly state: ProgressState;
  readonly examDate: string | null;
  readonly now: number;
  readonly onRetry: () => void;
  readonly onOpenDomain: (domainId: string) => void;
}) {
  const theme = useTheme();
  switch (state.kind) {
    case 'loading':
      return <LoadingState label={p.loading} testID="progress-loading" />;
    case 'no_exam':
      return (
        <EmptyState
          title={appStrings.intro.noExamTitle}
          message={appStrings.intro.noExamMessage}
          icon="progress"
          testID="progress-no-exam"
        />
      );
    case 'error':
      return (
        <ErrorState
          title={p.errorTitle}
          message={p.errorMessage}
          onRetry={onRetry}
          testID="progress-error"
        />
      );
    case 'ready':
      break;
  }
  const { exam, data } = state;
  const rows = domainRows(exam, data.domains);
  const anyMastery = rows.some((r) => r.mastery.percent !== null);
  return (
    <ScrollView
      contentContainerStyle={{
        paddingHorizontal: theme.spacing.pageMargin,
        paddingVertical: theme.spacing.lg,
        gap: theme.spacing.lg,
      }}
      testID="progress-content"
    >
      <ReadinessSection
        exam={exam}
        readiness={state.readiness}
        trend={data.trend}
        questionsDone={data.questionsAnswered}
        toExam={toExamText(examDate, now)}
        pace={paceTexts(data.pace)}
      />
      <Card testID="progress-mastery">
        <View style={{ gap: theme.spacing.xs }}>
          <Text variant="titleLg" color="primary" accessibilityRole="header">
            {p.masteryTitle}
          </Text>
          <Text variant="bodySm" color="onSurfaceVariant">
            {p.masteryNote}
          </Text>
        </View>
        {anyMastery ? null : <SectionHint text={p.masteryEmpty} testID="progress-mastery-empty" />}
        <View style={{ gap: theme.spacing.md }}>
          {rows.map((row) => (
            <DomainBar
              key={row.mastery.domainId}
              row={row}
              onPress={() => onOpenDomain(row.mastery.domainId)}
            />
          ))}
        </View>
      </Card>
      <ActivitySection days={data.activity} streak={data.streak} />
      <FlashcardsSection totals={data.flashcards} />
    </ScrollView>
  );
}

/**
 * Progress tab (PROMPT 017, design/progress): readiness with its trend, domain mastery (D56) with
 * subtopics a tap away, the last 7 days and the streak (D57), and the flashcard totals. Every
 * chart has a text alternative and every value is shown in words or numbers, never colour alone.
 */
export function ProgressScreen() {
  const theme = useTheme();
  const router = useRouter();
  const services = useServices();
  const { current } = useCurrentExam();
  const now = useNow(services.clock);
  const exam = current?.config ?? null;
  const [state, setState] = useState<ProgressState>({ kind: 'loading' });
  const reload = useCallback(() => setState(loadProgress(services, exam)), [services, exam]);
  useFocusReload(reload);
  const streak = state.kind === 'ready' ? state.data.streak : 0;
  return (
    <SafeAreaView
      edges={['top', 'right', 'left']}
      style={{ flex: 1, backgroundColor: theme.colors.surface }}
      testID="tab-progress"
    >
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
            <Text variant="labelSm" color="onSurfaceVariant" testID="progress-exam-line">
              {p.examLine(exam.name)}
            </Text>
          )}
          <Text variant="titleLg" color="primary" accessibilityRole="header">
            {p.title}
          </Text>
        </View>
        {streak > 0 ? (
          <View accessible accessibilityLabel={p.streakLabel(streak)} testID="progress-streak">
            <Badge label={p.streak(streak)} tone="warning" icon="streak" />
          </View>
        ) : null}
      </View>
      <ProgressView
        state={state}
        examDate={current?.examDate ?? null}
        now={now}
        onRetry={reload}
        onOpenDomain={(domainId) => router.push(`/progress/topics/${encodeURIComponent(domainId)}`)}
      />
    </SafeAreaView>
  );
}
