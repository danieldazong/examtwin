import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useServices } from '@/bootstrap/ServicesContext';
import { Button, Card, EmptyState, ErrorState, Icon, LoadingState, Text } from '@/components';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import { countdownText } from '../HomeScreen';
import { useCurrentExam } from '../useCurrentExam';
import { useFocusReload } from '../useFocusReload';
import { useNow } from '../useNow';
import { InSimulationCard } from './InSimulationCard';
import { LimitCard } from './LimitCard';
import {
  blockingSimulation,
  DEFAULT_SET_SIZE,
  loadPracticeHome,
  PRACTICE_SET_SIZES,
  sessionHref,
  type DomainRow,
  type PracticeHomeState,
  type PracticeSetSize,
} from './practiceData';

const p = appStrings.practice;
const r = appStrings.results;

/** Accuracy as shown in the domain rows: tenths of a percent (D16), or a dash. */
export function accuracyText(tenths: number | null): string | null {
  return tenths === null ? null : r.percent(tenths);
}

/** design/practice header: the exam line, "Topic Practice" and the countdown pill. */
export function PracticeHeader({
  examLine,
  title,
  countdown,
  left,
}: {
  readonly examLine: string | null;
  readonly title: string;
  readonly countdown: string | null;
  readonly left?: React.ReactNode;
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
      <View
        style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, flexShrink: 1 }}
      >
        {left}
        <View style={{ flexShrink: 1 }}>
          {examLine === null ? null : (
            <Text variant="labelSm" color="onSurfaceVariant" testID="practice-exam-line">
              {examLine}
            </Text>
          )}
          <Text variant="titleLg" color="primary" accessibilityRole="header">
            {title}
          </Text>
        </View>
      </View>
      {countdown === null ? null : (
        <View
          accessible
          accessibilityLabel={countdown}
          testID="practice-countdown"
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: theme.spacing.xs,
            backgroundColor: theme.colors.primaryContainer,
            borderRadius: theme.radii.full,
            paddingHorizontal: theme.spacing.md,
            paddingVertical: theme.spacing.xs,
            flexShrink: 0,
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

function SizeChips({
  value,
  onChange,
}: {
  readonly value: PracticeSetSize;
  readonly onChange: (size: PracticeSetSize) => void;
}) {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={p.sizeGroup}
      style={{ flexDirection: 'row', gap: theme.spacing.sm }}
    >
      {PRACTICE_SET_SIZES.map((size) => {
        const selected = size === value;
        return (
          <Pressable
            key={size}
            accessibilityRole="radio"
            accessibilityLabel={p.sizeLabel(size)}
            accessibilityState={{ checked: selected }}
            onPress={() => onChange(size)}
            testID={`practice-size-${size}`}
            style={{
              flex: 1,
              minHeight: theme.layout.minTouchTarget,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: theme.radii.sm,
              borderWidth: 1,
              borderColor: selected ? theme.colors.primary : theme.colors.outline,
              backgroundColor: selected ? theme.colors.primary : theme.colors.surface,
            }}
          >
            <Text variant="labelMd" color={selected ? 'onPrimary' : 'onSurface'} tabular>
              {p.size(size)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function DomainRowButton({
  row,
  focus,
  onPress,
}: {
  readonly row: DomainRow;
  readonly focus: boolean;
  readonly onPress: () => void;
}) {
  const theme = useTheme();
  const line = p.domainLine(r.percent(row.shareTenths), row.questionCount);
  const accuracy = accuracyText(row.accuracyTenths);
  const text = focus ? 'onAccentContainer' : 'onSurface';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={p.domainLabel(row.name, line, accuracy, focus)}
      onPress={onPress}
      testID={`practice-domain-${row.id}`}
      style={({ pressed }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: theme.spacing.md,
          padding: theme.spacing.lg,
          borderRadius: theme.radii.md,
          borderWidth: 1,
          borderColor: focus || pressed ? theme.colors.accent : theme.colors.outline,
          backgroundColor: focus ? theme.colors.accentContainer : theme.colors.surfaceCard,
        },
        theme.elevation.card,
      ]}
    >
      <View style={{ flexShrink: 1, gap: theme.spacing.xs }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: theme.spacing.xs,
          }}
        >
          <Text variant="titleMd" color={text}>
            {row.name}
          </Text>
          {focus ? (
            <View
              testID={`practice-domain-${row.id}-focus`}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: theme.spacing.xs,
                paddingHorizontal: theme.spacing.sm,
                paddingVertical: theme.spacing.xs,
                borderRadius: theme.radii.full,
                backgroundColor: theme.colors.surfaceCard,
              }}
            >
              <Icon name="warning" size={14} color="streak" />
              <Text variant="labelSm" color="primary">
                {p.focus}
              </Text>
            </View>
          ) : null}
        </View>
        <Text variant="bodySm" color={focus ? 'onAccentContainer' : 'onSurfaceVariant'} tabular>
          {line}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
        <Text
          variant="monoMd"
          color={focus ? 'onAccentContainer' : 'primary'}
          tabular
          testID={`practice-domain-${row.id}-accuracy`}
        >
          {accuracy ?? p.noAccuracy}
        </Text>
        <Icon
          name="chevron-right"
          size={24}
          color={focus ? 'onAccentContainer' : 'onSurfaceVariant'}
        />
      </View>
    </Pressable>
  );
}

/** The Practice tab's content for a given state. Pure. */
export function PracticeHomeView({
  state,
  now,
  size,
  onSize,
  onRetry,
  onStartMixed,
  onOpenDomain,
  onSeePlans,
  onOpenSimulation,
}: {
  readonly state: PracticeHomeState;
  readonly now: number;
  readonly size: PracticeSetSize;
  readonly onSize: (size: PracticeSetSize) => void;
  readonly onRetry: () => void;
  readonly onStartMixed: () => void;
  readonly onOpenDomain: (domainId: string) => void;
  readonly onSeePlans: () => void;
  /** Opens the simulation in progress (PROMPT 016, step 1). */
  readonly onOpenSimulation: (attemptId: string) => void;
}) {
  const theme = useTheme();
  switch (state.kind) {
    case 'loading':
      return <LoadingState label={p.loading} testID="practice-loading" />;
    case 'no_exam':
      return (
        <EmptyState
          title={appStrings.intro.noExamTitle}
          message={appStrings.intro.noExamMessage}
          icon="practice"
          testID="practice-no-exam"
        />
      );
    case 'error':
      return (
        <ErrorState
          title={p.errorTitle}
          message={p.errorMessage}
          onRetry={onRetry}
          testID="practice-error"
        />
      );
    case 'ready':
      break;
  }
  if (state.questionCount === 0) {
    return (
      <EmptyState
        title={p.noQuestionsTitle}
        message={p.noQuestionsMessage}
        icon="practice"
        testID="practice-empty"
      />
    );
  }
  const { usage } = state;
  const atLimit = usage.remaining === 0 && usage.limit !== null;
  const blocking = blockingSimulation(state.activeSimulation, state.questionCount, state.openCount);
  return (
    <ScrollView
      contentContainerStyle={{
        paddingHorizontal: theme.spacing.pageMargin,
        paddingVertical: theme.spacing.lg,
        gap: theme.spacing.lg,
      }}
      testID="practice-content"
    >
      {blocking !== null ? (
        <InSimulationCard
          simulation={blocking}
          onOpen={onOpenSimulation}
          testID="practice-in-simulation"
        />
      ) : atLimit && usage.limit !== null ? (
        <LimitCard
          limit={usage.limit}
          resetsAt={usage.resetsAt}
          now={now}
          onSeePlans={onSeePlans}
          testID="practice-limit"
        />
      ) : (
        <Card testID="practice-quick-drill">
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: theme.spacing.sm,
            }}
          >
            <Text variant="titleMd" color="primary" accessibilityRole="header">
              {p.quickDrill}
            </Text>
            <Text variant="bodySm" color="onSurfaceVariant">
              {p.quickDrillNote}
            </Text>
          </View>
          <SizeChips value={size} onChange={onSize} />
          {usage.limit === null || usage.remaining === null ? null : (
            <Text variant="bodySm" color="onSurfaceVariant" tabular testID="practice-free-left">
              {p.freeLeft(usage.remaining, usage.limit)}
            </Text>
          )}
          <Button
            label={p.startMixed}
            icon="play"
            fullWidth
            onPress={onStartMixed}
            testID="practice-start-mixed"
          />
        </Card>
      )}
      <View style={{ gap: theme.spacing.sm }}>
        {/* The two labels wrap instead of overlapping on a narrow screen with large text (PROMPT 026.1). */}
        <View
          testID="practice-domains-heading"
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            columnGap: theme.spacing.md,
            rowGap: theme.spacing.xs,
          }}
        >
          <Text
            variant="titleMd"
            color="primary"
            accessibilityRole="header"
            style={{ flexShrink: 1 }}
            testID="practice-domains-title"
          >
            {p.domainsTitle}
          </Text>
          <Text
            variant="labelSm"
            color="onSurfaceVariant"
            style={{ flexShrink: 1 }}
            testID="practice-accuracy-title"
          >
            {p.accuracyTitle}
          </Text>
        </View>
        {state.domains.map((row) => (
          <DomainRowButton
            key={row.id}
            row={row}
            focus={row.id === state.focusDomainId}
            onPress={() => onOpenDomain(row.id)}
          />
        ))}
      </View>
    </ScrollView>
  );
}

/** The Practice tab (PROMPT 015, design/practice). */
export function PracticeScreen() {
  const theme = useTheme();
  const router = useRouter();
  const services = useServices();
  const { current } = useCurrentExam();
  const now = useNow(services.clock);
  const exam = current?.config ?? null;
  const [state, setState] = useState<PracticeHomeState>({ kind: 'loading' });
  const [size, setSize] = useState<PracticeSetSize>(DEFAULT_SET_SIZE);
  const reload = useCallback(() => setState(loadPracticeHome(services, exam)), [services, exam]);
  useFocusReload(reload);
  return (
    <SafeAreaView
      edges={['top', 'right', 'left']}
      style={{ flex: 1, backgroundColor: theme.colors.surface }}
      testID="tab-practice"
    >
      <PracticeHeader
        examLine={exam === null ? null : p.examLine(exam.name)}
        title={p.title}
        countdown={countdownText(current?.examDate ?? null, now)}
      />
      <PracticeHomeView
        state={state}
        now={now}
        size={size}
        onSize={setSize}
        onRetry={reload}
        onStartMixed={() =>
          router.push(sessionHref({ scope: { kind: 'mixed' }, size, source: 'practice' }))
        }
        onOpenDomain={(domainId) =>
          router.push(`/practice/topic/${encodeURIComponent(domainId)}?size=${size}`)
        }
        onSeePlans={() => router.push('/paywall')}
        onOpenSimulation={(attemptId) => router.push(`/exam/${attemptId}`)}
      />
    </SafeAreaView>
  );
}
