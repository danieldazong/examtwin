import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useServices } from '@/bootstrap/ServicesContext';
import type { Question } from '@/config/schemas/question';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  IconButton,
  LoadingState,
  OptionButton,
  Text,
  type BadgeTone,
  type IconName,
  type OptionState,
} from '@/components';
import type { AttemptResultItem } from '@/data/services/attemptResult';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import { AddToFlashcards } from '../flashcards/AddToFlashcards';
import { ReportLink } from '../report/ReportLink';
import { useResultsRedirect } from '../results/ResultsScreen';
import {
  domainName,
  loadResults,
  subtopicName,
  type ResultsServices,
  type ResultsState,
} from '../results/resultsData';
import {
  filterItems,
  itemLabel,
  REVIEW_FILTERS,
  reviewStatus,
  stemStart,
  type ReviewFilter,
  type ReviewStatus,
} from './reviewItems';

const s = appStrings.review;
const r = appStrings.results;

type ReviewState =
  | Exclude<ResultsState, { readonly kind: 'ready' }>
  | (ResultsState & { readonly kind: 'ready' } & {
      readonly questions: ReadonlyMap<string, Question>;
    });
type Ready = ReviewState & { readonly kind: 'ready' };

/** The stored result plus the questions' text. A missing or invalid question: content_missing. */
export function loadReview(services: ResultsServices, raw: unknown): ReviewState {
  const state = loadResults(services, raw);
  if (state.kind !== 'ready') return state;
  try {
    const loaded = services.content.getQuestionsByIds(state.result.items.map((i) => i.questionId));
    if (loaded.missing.length > 0 || loaded.invalid.length > 0) return { kind: 'content_missing' };
    return { ...state, questions: new Map(loaded.questions.map((q) => [q.id, q] as const)) };
  } catch {
    return { kind: 'error' };
  }
}

/** The explanation, or the fallback when there is none yet (3d). */
export function explanationText(question: Pick<Question, 'explanation'>): string {
  const text = question.explanation.trim();
  return text.length === 0 ? s.noExplanation : text;
}

const STATUS_LOOK: Record<ReviewStatus, { tone: BadgeTone; icon: IconName }> = {
  correct: { tone: 'success', icon: 'check' },
  incorrect: { tone: 'error', icon: 'cross' },
  unanswered: { tone: 'neutral', icon: 'unanswered' },
};

function StatusBadge({
  item,
  testID,
}: {
  readonly item: AttemptResultItem;
  readonly testID?: string;
}) {
  const status = reviewStatus(item);
  return (
    <Badge
      label={s.status[status]}
      tone={STATUS_LOOK[status].tone}
      icon={STATUS_LOOK[status].icon}
      testID={testID}
    />
  );
}

function FilterChip({
  filter,
  selected,
  onPress,
}: {
  readonly filter: ReviewFilter;
  readonly selected: boolean;
  readonly onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      testID={`review-filter-${filter}`}
      style={{
        minHeight: theme.layout.minTouchTarget,
        paddingHorizontal: theme.spacing.md,
        justifyContent: 'center',
        borderRadius: theme.radii.full,
        borderWidth: 1,
        borderColor: selected ? theme.colors.primary : theme.colors.outline,
        backgroundColor: selected ? theme.colors.primary : theme.colors.surfaceCard,
      }}
    >
      <Text variant="labelMd" color={selected ? 'onPrimary' : 'primary'}>
        {s.filters[filter]}
      </Text>
    </Pressable>
  );
}

function HeaderBar({
  backLabel,
  onBack,
  line,
  title,
  trailing,
}: {
  readonly backLabel: string;
  readonly onBack: () => void;
  readonly line: string | null;
  readonly title: string;
  readonly trailing?: ReactNode;
}) {
  const theme = useTheme();
  return (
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
      <IconButton icon="back" label={backLabel} onPress={onBack} testID="review-back" />
      <View style={{ flex: 1, flexShrink: 1 }}>
        {line === null ? null : (
          <Text variant="labelSm" color="onSurfaceVariant" testID="review-line">
            {line}
          </Text>
        )}
        <Text variant="titleMd" color="primary" accessibilityRole="header" testID="review-title">
          {title}
        </Text>
      </View>
      {trailing}
    </View>
  );
}

function ReviewList({
  state,
  filter,
  onFilter,
  onOpen,
}: {
  readonly state: Ready;
  readonly filter: ReviewFilter;
  readonly onFilter: (filter: ReviewFilter) => void;
  readonly onOpen: (position: number) => void;
}) {
  const theme = useTheme();
  const visible = filterItems(state.result.items, filter);
  return (
    <ScrollView
      contentContainerStyle={{
        paddingHorizontal: theme.spacing.pageMargin,
        paddingVertical: theme.spacing.lg,
        gap: theme.spacing.md,
      }}
      testID="review-list"
    >
      <View
        accessibilityLabel={s.filterLabel}
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm }}
      >
        {REVIEW_FILTERS.map((f) => (
          <FilterChip key={f} filter={f} selected={filter === f} onPress={() => onFilter(f)} />
        ))}
      </View>
      {visible.length === 0 ? (
        <Text variant="bodyMd" color="onSurfaceVariant" testID="review-empty">
          {s.emptyFilter}
        </Text>
      ) : null}
      {visible.map((item) => {
        const question = state.questions.get(item.questionId);
        return (
          <Card
            key={item.position}
            onPress={() => onOpen(item.position)}
            accessibilityLabel={itemLabel(item)}
            testID={`review-item-${item.position}`}
          >
            <View style={[styles.line, { gap: theme.spacing.sm }]}>
              <Text variant="titleMd" color="primary">
                {String(item.position)}
              </Text>
              <View style={[styles.line, { gap: theme.spacing.xs }]}>
                {item.flagged ? (
                  <Badge label={s.flagged} icon="flag-filled" tone="warning" />
                ) : null}
                <StatusBadge item={item} />
              </View>
            </View>
            <Text variant="bodyMd" color="onSurface" numberOfLines={2}>
              {question === undefined ? '' : stemStart(question.stem)}
            </Text>
          </Card>
        );
      })}
    </ScrollView>
  );
}

function optionLook(
  item: AttemptResultItem,
  index: number,
): { readonly state: OptionState; readonly caption?: string } {
  const selected = item.selectedIndex === index;
  if (index === item.correctIndex) {
    return { state: 'correct', caption: selected ? s.yourAnswerCorrect : s.correctAnswer };
  }
  if (selected) return { state: 'incorrect', caption: s.yourAnswer };
  return { state: 'default' };
}

function ReviewDetail({
  state,
  item,
  question,
}: {
  readonly state: Ready;
  readonly item: AttemptResultItem;
  readonly question: Question;
}) {
  const theme = useTheme();
  return (
    <ScrollView
      contentContainerStyle={{
        paddingHorizontal: theme.spacing.pageMargin,
        paddingVertical: theme.spacing.lg,
        gap: theme.spacing.lg,
      }}
      testID="review-detail"
    >
      <Text variant="labelMd" color="onSurfaceVariant" testID="review-topic">
        {s.topic(domainName(state.exam, item.domainId), subtopicName(state.exam, item.subtopicId))}
      </Text>
      <Card>
        <Text variant="bodyLg" color="onSurface" testID="review-stem">
          {question.stem}
        </Text>
      </Card>
      {item.selectedIndex === null ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
          <Icon name="unanswered" size={20} color="onSurfaceVariant" />
          <Text variant="bodyMd" color="onSurfaceVariant" testID="review-not-answered">
            {s.notAnswered}
          </Text>
        </View>
      ) : null}
      <View accessibilityRole="radiogroup" style={{ gap: theme.spacing.sm }}>
        {question.options.map((option, index) => {
          const look = optionLook(item, index);
          return (
            <OptionButton
              key={index}
              letter={String.fromCharCode(65 + index)}
              text={option}
              state={look.state}
              caption={look.caption}
              testID={`review-option-${index + 1}`}
            />
          );
        })}
      </View>
      <Card testID="review-explanation">
        <Text variant="titleLg" color="primary" accessibilityRole="header">
          {s.explanationTitle}
        </Text>
        <Text variant="bodyMd" color="onSurface" testID="review-explanation-text">
          {explanationText(question)}
        </Text>
      </Card>
      <AddToFlashcards examId={state.exam.id} questionId={question.id} testID="review-add-card" />
      <ReportLink examId={state.exam.id} questionId={question.id} testID="review-report" />
    </ScrollView>
  );
}

function DetailFooter({
  index,
  count,
  onPrevious,
  onNext,
}: {
  readonly index: number;
  readonly count: number;
  readonly onPrevious: () => void;
  readonly onNext: () => void;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.line,
        {
          gap: theme.spacing.sm,
          paddingHorizontal: theme.spacing.pageMargin,
          paddingVertical: theme.spacing.md,
          backgroundColor: theme.colors.surfaceCard,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: theme.colors.outline,
        },
      ]}
    >
      <Button
        label={s.previous}
        icon="chevron-left"
        variant="outline"
        size="sm"
        disabled={index <= 0}
        onPress={onPrevious}
        testID="review-previous"
      />
      <Text
        variant="labelLg"
        color="primary"
        tabular
        accessibilityLabel={s.positionLabel(index + 1, count)}
        testID="review-position"
      >
        {s.position(index + 1, count)}
      </Text>
      <Button
        label={s.next}
        trailingIcon="chevron-right"
        size="sm"
        disabled={index >= count - 1}
        onPress={onNext}
        testID="review-next"
      />
    </View>
  );
}

/** Answer review (PROMPT 013, design/answer_review): a filtered list, then one question. */
export function ReviewScreen({ rawAttemptId }: { readonly rawAttemptId: unknown }) {
  const theme = useTheme();
  const router = useRouter();
  const services = useServices();
  const [state, setState] = useState<ReviewState>({ kind: 'loading' });
  const reload = useCallback(
    () => setState(loadReview(services, rawAttemptId)),
    [services, rawAttemptId],
  );
  useFocusEffect(reload);
  useResultsRedirect(state);

  const [filter, setFilter] = useState<ReviewFilter>('all');
  const [open, setOpen] = useState<number | null>(null);
  const visible = useMemo(
    () => (state.kind === 'ready' ? filterItems(state.result.items, filter) : []),
    [state, filter],
  );
  const openIndex = open === null ? -1 : visible.findIndex((item) => item.position === open);
  const openItem = openIndex < 0 ? null : visible[openIndex]!;

  const backToResults = useCallback(() => {
    if (router.canGoBack()) router.back();
    else if (typeof rawAttemptId === 'string') router.replace(`/results/${rawAttemptId}`);
  }, [router, rawAttemptId]);
  const back = useCallback(() => {
    if (openItem !== null) setOpen(null);
    else backToResults();
  }, [openItem, backToResults]);

  // Android back: from a question to the list, from the list to the results.
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        back();
        return true;
      });
      return () => subscription.remove();
    }, [back]),
  );

  const ready = state.kind === 'ready' ? state : null;
  const question =
    ready !== null && openItem !== null ? ready.questions.get(openItem.questionId) : undefined;
  const line =
    ready === null || ready.number === null ? null : r.examLine(ready.exam.name, ready.number);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.surface }} testID="review">
      {ready !== null && openItem !== null && question !== undefined ? (
        <>
          <HeaderBar
            backLabel={s.backToList}
            onBack={back}
            line={line}
            title={s.questionOf(openItem.position, ready.result.items.length)}
            trailing={<StatusBadge item={openItem} testID="review-status" />}
          />
          <ReviewDetail state={ready} item={openItem} question={question} />
          <DetailFooter
            index={openIndex}
            count={visible.length}
            onPrevious={() => setOpen(visible[openIndex - 1]?.position ?? open)}
            onNext={() => setOpen(visible[openIndex + 1]?.position ?? open)}
          />
        </>
      ) : (
        <>
          <HeaderBar backLabel={s.back} onBack={back} line={line} title={s.title} />
          {state.kind === 'loading' ||
          state.kind === 'in_progress' ||
          state.kind === 'abandoned' ? (
            <LoadingState label={s.loading} testID="review-loading" />
          ) : null}
          {state.kind === 'not_found' || state.kind === 'content_missing' ? (
            <EmptyState
              title={state.kind === 'not_found' ? r.notFoundTitle : r.contentMissingTitle}
              message={state.kind === 'not_found' ? r.notFoundMessage : r.contentMissingMessage}
              icon="error"
              testID="review-missing"
            />
          ) : null}
          {state.kind === 'error' ? (
            <ErrorState
              title={s.errorTitle}
              message={s.errorMessage}
              onRetry={reload}
              testID="review-error"
            />
          ) : null}
          {ready === null ? null : (
            <ReviewList state={ready} filter={filter} onFilter={setFilter} onOpen={setOpen} />
          )}
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
