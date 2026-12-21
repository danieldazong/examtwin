import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useServices } from '@/bootstrap/ServicesContext';
import type { Services } from '@/bootstrap/services';
import type { ExamConfig } from '@/config/schemas/examConfig';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  IconButton,
  ProgressBar,
  Text,
} from '@/components';
import type { DeckRef, StudyCard } from '@/data/services/flashcardService';
import type { FlashcardRating } from '@/engine';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import { ExamDialog } from '../exam/ExamDialog';
import { useCurrentExam } from '../useCurrentExam';
import { useReduceMotion } from '../useReduceMotion';
import { deckName, parseDeckParams } from './flashcardsData';

const f = appStrings.flashcards;

export type Tally = Readonly<Record<FlashcardRating, number>>;
const NO_RATINGS: Tally = { again: 0, good: 0, easy: 0 };

export type StudyState =
  | { readonly kind: 'invalid' }
  | { readonly kind: 'empty' }
  | { readonly kind: 'error' }
  | {
      readonly kind: 'card';
      readonly cards: readonly StudyCard[];
      readonly index: number;
      readonly revealed: boolean;
      readonly tally: Tally;
      readonly rateFailed: boolean;
      /** My cards: the last Remove failed (1c). */
      readonly removeFailed?: boolean;
    }
  | { readonly kind: 'summary'; readonly tally: Tally };

/** Builds a session (4b): up to 20 cards, due first, then new. Never throws. */
export function startStudy(
  services: Pick<Services, 'flashcards'>,
  exam: ExamConfig | null,
  deck: DeckRef | null,
): StudyState {
  if (exam === null || deck === null) return { kind: 'invalid' };
  try {
    const built = services.flashcards.buildSession(exam.id, deck);
    if (!built.ok)
      return built.error.code === 'not_found' ? { kind: 'invalid' } : { kind: 'error' };
    return built.cards.length === 0
      ? { kind: 'empty' }
      : {
          kind: 'card',
          cards: built.cards,
          index: 0,
          revealed: false,
          tally: NO_RATINGS,
          rateFailed: false,
        };
  } catch {
    return { kind: 'error' };
  }
}

/**
 * The session after the current card was removed from My cards (PROMPT 017, 1c): the next card
 * shows, front up; removing the last card ends the session with its summary.
 */
export function withoutCurrent(state: Extract<StudyState, { kind: 'card' }>): StudyState {
  const cards = state.cards.filter((_, i) => i !== state.index);
  if (state.index >= cards.length) return { kind: 'summary', tally: state.tally };
  return { ...state, cards, revealed: false, rateFailed: false, removeFailed: false };
}

/** What the back of a card says, for display and for the screen-reader announcement. */
export function backText(card: StudyCard): {
  readonly main: string;
  readonly detail: string | null;
} {
  if (card.kind === 'deck') return { main: card.back, detail: null };
  const explanation = card.explanation.trim();
  return { main: card.answer, detail: explanation.length === 0 ? f.noExplanation : explanation };
}

const FLIP_MS = 160;

/**
 * The card (design/flashcards): deck chip, front or back, and "Tap to flip". Revealing turns the
 * card over with a short flip, or with no animation when Reduce Motion is on (4c). Screen readers
 * hear the answer when it is revealed.
 */
function FlipCard({
  card,
  deck,
  revealed,
  onToggle,
}: {
  readonly card: StudyCard;
  readonly deck: string;
  readonly revealed: boolean;
  readonly onToggle: () => void;
}) {
  const theme = useTheme();
  const reduceMotion = useReduceMotion();
  const [turn] = useState(() => new Animated.Value(1));
  const shown = useRef({ id: card.id, revealed });

  useEffect(() => {
    const was = shown.current;
    shown.current = { id: card.id, revealed };
    if (was.id !== card.id || was.revealed === revealed) return; // a new card is not flipped
    if (revealed) AccessibilityInfo.announceForAccessibility(f.revealed(backText(card).main));
    if (reduceMotion) {
      turn.setValue(1);
      return;
    }
    turn.setValue(0);
    Animated.timing(turn, { toValue: 1, duration: FLIP_MS, useNativeDriver: true }).start();
  }, [card, revealed, reduceMotion, turn]);

  const back = backText(card);
  const long = card.kind === 'personal';
  const mainVariant = long ? 'titleLg' : 'displayLgMobile';
  return (
    <Animated.View style={{ transform: [{ scaleX: turn }] }} testID="flashcards-card">
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityLabel={
          revealed
            ? f.cardBackLabel(back.detail === null ? back.main : `${back.main}. ${back.detail}`)
            : f.cardFrontLabel(card.front)
        }
        accessibilityState={{ expanded: revealed }}
        testID="flashcards-flip"
        style={{
          minHeight: 320,
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: theme.spacing.xl,
          padding: theme.spacing.xl,
          backgroundColor: theme.colors.surfaceCard,
          borderColor: theme.colors.outline,
          borderWidth: 1,
          borderRadius: theme.radii.xl,
        }}
      >
        <View
          style={{
            backgroundColor: theme.colors.primaryContainer,
            borderRadius: theme.radii.full,
            paddingHorizontal: theme.spacing.md,
            paddingVertical: theme.spacing.xs,
          }}
        >
          <Text variant="labelSm" color="onPrimaryContainer" testID="flashcards-chip">
            {revealed ? f.answerChip(deck) : deck}
          </Text>
        </View>
        {revealed ? (
          <View style={{ alignItems: 'center', gap: theme.spacing.sm }} testID="flashcards-back">
            <Text
              variant={mainVariant}
              color="primary"
              style={{ textAlign: 'center' }}
              testID="flashcards-back-text"
            >
              {back.main}
            </Text>
            {back.detail === null ? null : (
              <Text
                variant="bodyMd"
                color="onSurfaceVariant"
                style={{ textAlign: 'center' }}
                testID="flashcards-back-detail"
              >
                {back.detail}
              </Text>
            )}
          </View>
        ) : (
          <Text
            variant={mainVariant}
            color="primary"
            style={{ textAlign: 'center' }}
            testID="flashcards-front"
          >
            {card.front}
          </Text>
        )}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs }}>
          <Icon name="touch" size={18} color="primary" />
          <Text variant="labelMd" color="onSurfaceVariant">
            {revealed ? f.tapToFlipBack : f.tapToFlip}
          </Text>
        </View>
      </Pressable>
    </Animated.View>
  );
}

const RATINGS: readonly {
  readonly rating: FlashcardRating;
  readonly label: string;
  readonly icon: 'retry' | 'check' | 'done-all';
  readonly variant: 'outline' | 'primary' | 'secondary';
}[] = [
  { rating: 'again', label: f.again, icon: 'retry', variant: 'outline' },
  { rating: 'good', label: f.good, icon: 'check', variant: 'primary' },
  { rating: 'easy', label: f.easy, icon: 'done-all', variant: 'secondary' },
];

function SummaryView({ tally, onDone }: { readonly tally: Tally; readonly onDone: () => void }) {
  const theme = useTheme();
  const studied = tally.again + tally.good + tally.easy;
  return (
    <ScrollView
      contentContainerStyle={{
        paddingHorizontal: theme.spacing.pageMargin,
        paddingVertical: theme.spacing.lg,
        gap: theme.spacing.lg,
      }}
      testID="flashcards-summary"
    >
      <Card>
        <Text variant="labelMd" color="onSurfaceVariant">
          {f.summaryTitle}
        </Text>
        <Text variant="headlineMd" color="primary" tabular testID="flashcards-summary-studied">
          {f.summaryStudied(studied)}
        </Text>
        {RATINGS.map(({ rating, label, icon }) => (
          <View
            key={rating}
            style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}
          >
            <Icon name={icon} size={20} color="primary" />
            <Text
              variant="bodyMd"
              color="onSurface"
              tabular
              testID={`flashcards-summary-${rating}`}
            >
              {f.summaryRating(label, tally[rating])}
            </Text>
          </View>
        ))}
      </Card>
      <Button label={f.done} fullWidth onPress={onDone} testID="flashcards-done" />
    </ScrollView>
  );
}

/**
 * A flashcard study session (PROMPT 016, step 4): up to 20 cards, Show answer (or a tap), then
 * Again, Good or Easy, with progress; then a summary. Each rating is saved at once. Leaving
 * mid-session asks first and the session is not resumed (D47). The screen may sleep (no
 * keep-awake).
 */
export function StudyScreen({ params }: { readonly params: Record<string, unknown> }) {
  const theme = useTheme();
  const router = useRouter();
  const services = useServices();
  const { current } = useCurrentExam();
  const exam = current?.config ?? null;
  const [deck] = useState(() => parseDeckParams(exam, params));
  const [state, setState] = useState<StudyState>(() => startStudy(services, exam, deck));
  const [leaving, setLeaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const name = exam === null || deck === null ? f.title : deckName(exam, deck);

  const exit = useCallback(
    () => (router.canGoBack() ? router.back() : router.replace('/flashcards')),
    [router],
  );
  const studying = state.kind === 'card';
  const close = useCallback(() => (studying ? setLeaving(true) : exit()), [studying, exit]);

  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        close();
        return true;
      });
      return () => subscription.remove();
    }, [close]),
  );

  const rate = (rating: FlashcardRating) => {
    if (state.kind !== 'card' || !state.revealed || exam === null || deck === null) return;
    const card = state.cards[state.index]!;
    let result;
    try {
      result = services.flashcards.rate(exam.id, deck, card.id, rating);
    } catch {
      setState({ ...state, rateFailed: true });
      return;
    }
    if (!result.ok) {
      setState({ ...state, rateFailed: true });
      return;
    }
    const tally = { ...state.tally, [rating]: state.tally[rating] + 1 };
    const last = state.index === state.cards.length - 1;
    setState(
      last
        ? { kind: 'summary', tally }
        : { ...state, index: state.index + 1, revealed: false, tally, rateFailed: false },
    );
  };

  const removeCurrent = () => {
    setRemoving(false);
    if (state.kind !== 'card' || exam === null) return;
    const card = state.cards[state.index]!;
    let removed = false;
    try {
      removed = services.flashcards.removePersonalCard(exam.id, card.id).ok;
    } catch {
      removed = false;
    }
    if (!removed) {
      setState({ ...state, removeFailed: true });
      return;
    }
    AccessibilityInfo.announceForAccessibility(f.removed);
    setState(withoutCurrent(state));
  };

  let body: React.ReactNode = null;
  switch (state.kind) {
    case 'invalid':
    case 'empty':
      body = (
        <EmptyState
          title={f.emptyTitle}
          message={f.emptyMessage}
          icon="flashcards"
          actionLabel={f.done}
          onAction={exit}
          testID="flashcards-study-empty"
        />
      );
      break;
    case 'error':
      body = (
        <ErrorState
          title={f.errorTitle}
          message={f.errorMessage}
          onRetry={() => setState(startStudy(services, exam, deck))}
          testID="flashcards-study-error"
        />
      );
      break;
    case 'summary':
      body = <SummaryView tally={state.tally} onDone={exit} />;
      break;
    case 'card': {
      const card = state.cards[state.index]!;
      const toggle = () => setState({ ...state, revealed: !state.revealed });
      body = (
        <>
          <ScrollView
            contentContainerStyle={{
              flexGrow: 1,
              justifyContent: 'center',
              paddingHorizontal: theme.spacing.pageMargin,
              paddingVertical: theme.spacing.xl,
              gap: theme.spacing.lg,
            }}
            testID="flashcards-study"
          >
            <FlipCard card={card} deck={name} revealed={state.revealed} onToggle={toggle} />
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
            {/* Next to the buttons, so a long card cannot hide it (PROMPT 020.1). */}
            {state.rateFailed ? (
              <Text
                variant="bodyMd"
                color="error"
                accessibilityRole="alert"
                testID="flashcards-rate-error"
              >
                {f.rateError}
              </Text>
            ) : null}
            {state.removeFailed === true ? (
              <Text
                variant="bodyMd"
                color="error"
                accessibilityRole="alert"
                testID="flashcards-remove-error"
              >
                {f.addError}
              </Text>
            ) : null}
            {state.revealed ? (
              <View
                accessibilityRole="toolbar"
                accessibilityLabel={f.ratingsLabel}
                style={{ flexDirection: 'row', gap: theme.spacing.sm }}
              >
                {RATINGS.map(({ rating, label, icon, variant }) => (
                  <View key={rating} style={{ flex: 1 }}>
                    <Button
                      label={label}
                      icon={icon}
                      variant={variant}
                      fullWidth
                      onPress={() => rate(rating)}
                      testID={`flashcards-rate-${rating}`}
                    />
                  </View>
                ))}
              </View>
            ) : (
              <Button
                label={f.showAnswer}
                fullWidth
                onPress={toggle}
                testID="flashcards-show-answer"
              />
            )}
          </View>
        </>
      );
      break;
    }
  }

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: theme.colors.surface }}
      testID="flashcards-session"
    >
      <View
        style={{
          gap: theme.spacing.sm,
          paddingHorizontal: theme.spacing.pageMargin,
          paddingVertical: theme.spacing.md,
          backgroundColor: theme.colors.surfaceCard,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: theme.colors.outline,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
          <IconButton icon="close" label={f.close} onPress={close} testID="flashcards-close" />
          <Text
            variant="titleMd"
            color="primary"
            accessibilityRole="header"
            style={{ flexShrink: 1 }}
            testID="flashcards-deck-title"
          >
            {state.kind === 'summary' ? f.summaryTitle : name}
          </Text>
          {state.kind === 'card' && deck?.kind === 'my-cards' ? (
            <View style={{ marginLeft: 'auto' }}>
              <Button
                label={f.removeCurrent}
                icon="delete"
                variant="text"
                size="sm"
                accessibilityHint={f.removeCurrentHint}
                onPress={() => setRemoving(true)}
                testID="flashcards-remove"
              />
            </View>
          ) : null}
        </View>
        {state.kind === 'card' ? (
          <>
            <ProgressBar
              value={(state.index + 1) / state.cards.length}
              label={f.progressLabel(state.index + 1, state.cards.length)}
              tone="accent"
              valueLabel={f.progress(state.index + 1, state.cards.length)}
              size="sm"
              testID="flashcards-progress"
            />
            <Text variant="labelSm" color="onSurfaceVariant" tabular testID="flashcards-tally">
              {f.tally(state.tally.again, state.tally.good, state.tally.easy)}
            </Text>
          </>
        ) : null}
      </View>
      {body}
      <ExamDialog
        visible={leaving}
        title={f.leaveTitle}
        message={f.leaveMessage}
        onDismiss={() => setLeaving(false)}
        buttons={[
          {
            id: 'stay',
            label: f.keepStudying,
            variant: 'primary',
            onPress: () => setLeaving(false),
          },
          {
            id: 'leave',
            label: f.leave,
            variant: 'outline',
            onPress: () => {
              setLeaving(false);
              exit();
            },
          },
        ]}
        testID="flashcards-leave-dialog"
      />
      <ExamDialog
        visible={removing}
        title={f.removeTitle}
        message={f.removeMessage}
        onDismiss={() => setRemoving(false)}
        buttons={[
          {
            id: 'cancel',
            label: f.removeCancel,
            variant: 'outline',
            onPress: () => setRemoving(false),
          },
          { id: 'remove', label: f.removeConfirm, variant: 'destructive', onPress: removeCurrent },
        ]}
        testID="flashcards-remove-dialog"
      />
    </SafeAreaView>
  );
}
