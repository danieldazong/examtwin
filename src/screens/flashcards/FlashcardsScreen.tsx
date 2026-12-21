import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useServices } from '@/bootstrap/ServicesContext';
import { Button, Card, EmptyState, ErrorState, Icon, LoadingState, Text } from '@/components';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import { countdownText } from '../HomeScreen';
import { PracticeHeader } from '../practice/PracticeScreen';
import { useCurrentExam } from '../useCurrentExam';
import { useFocusReload } from '../useFocusReload';
import { useNow } from '../useNow';
import {
  loadFlashcardsHome,
  studyHref,
  type DeckRow,
  type FlashcardsHomeState,
} from './flashcardsData';

const f = appStrings.flashcards;

/** One deck: its name, card counts and due count in text (never colour alone), and Study. */
function DeckCard({
  row,
  onStudy,
  onSeePlans,
  onSeeCards,
}: {
  readonly row: DeckRow;
  readonly onStudy: () => void;
  readonly onSeePlans: () => void;
  /** My cards only: opens the list with Remove (PROMPT 017, 1b). */
  readonly onSeeCards?: () => void;
}) {
  const theme = useTheme();
  const { summary } = row;
  const { counts } = summary;
  const testID = `flashcards-deck-${row.key}`;
  const mine = row.deck.kind === 'my-cards';
  const countsText = f.counts(counts.newCount, counts.learning, counts.mastered);
  const dueText = f.due(counts.due);
  const total = f.cardTotal(summary.available);
  return (
    <Card testID={testID}>
      <View
        accessible
        accessibilityLabel={f.deckLabel(row.name, total, countsText, dueText)}
        style={{ gap: theme.spacing.xs }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
          <Icon name={mine ? 'card-added' : 'flashcards'} size={22} color="primary" />
          <Text variant="titleMd" color="primary" style={{ flexShrink: 1 }}>
            {row.name}
          </Text>
          <Text variant="labelMd" color="onSurfaceVariant" tabular testID={`${testID}-total`}>
            {total}
          </Text>
        </View>
        {mine && summary.available === 0 ? (
          <Text variant="bodySm" color="onSurfaceVariant" testID={`${testID}-empty`}>
            {f.myCardsEmpty}
          </Text>
        ) : (
          <>
            <Text variant="bodySm" color="onSurfaceVariant" tabular testID={`${testID}-counts`}>
              {countsText}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs }}>
              <Icon name="clock" size={16} color="primary" />
              <Text variant="labelMd" color="primary" tabular testID={`${testID}-due`}>
                {dueText}
              </Text>
            </View>
          </>
        )}
      </View>
      {mine && summary.available === 0 ? null : (
        <Button
          label={row.studyable === 0 ? f.nothingToStudy : f.study}
          accessibilityHint={row.studyable === 0 ? undefined : f.studyLabel(row.name)}
          variant="secondary"
          size="sm"
          fullWidth
          disabled={row.studyable === 0}
          onPress={onStudy}
          testID={`${testID}-study`}
        />
      )}
      {mine && summary.available > 0 && onSeeCards !== undefined ? (
        <Button
          label={f.seeCards}
          accessibilityHint={f.seeCardsHint}
          variant="outline"
          size="sm"
          fullWidth
          onPress={onSeeCards}
          testID={`${testID}-list`}
        />
      ) : null}
      {summary.locked === 0 ? null : (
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
            <Icon name="lock" size={18} color="primary" />
            <Text variant="bodySm" color="onSurface" tabular testID={`${testID}-locked`}>
              {f.locked(summary.locked)}
            </Text>
          </View>
          <Button
            label={f.seePlans}
            variant="outline"
            size="sm"
            onPress={onSeePlans}
            testID={`${testID}-see-plans`}
          />
        </View>
      )}
    </Card>
  );
}

export function FlashcardsHomeView({
  state,
  onRetry,
  onStudy,
  onSeePlans,
  onSeeCards,
}: {
  readonly state: FlashcardsHomeState;
  readonly onRetry: () => void;
  readonly onStudy: (row: DeckRow) => void;
  readonly onSeePlans: () => void;
  readonly onSeeCards: () => void;
}) {
  const theme = useTheme();
  switch (state.kind) {
    case 'loading':
      return <LoadingState label={f.loading} testID="flashcards-loading" />;
    case 'no_exam':
      return (
        <EmptyState
          title={appStrings.intro.noExamTitle}
          message={appStrings.intro.noExamMessage}
          icon="flashcards"
          testID="flashcards-no-exam"
        />
      );
    case 'error':
      return (
        <ErrorState
          title={f.errorTitle}
          message={f.errorMessage}
          onRetry={onRetry}
          testID="flashcards-error"
        />
      );
    case 'ready':
      break;
  }
  if (state.contentCards === 0 && state.myCards.summary.available === 0) {
    return (
      <EmptyState
        title={f.noCardsTitle}
        message={f.noCardsMessage}
        icon="flashcards"
        testID="flashcards-empty"
      />
    );
  }
  return (
    <ScrollView
      contentContainerStyle={{
        paddingHorizontal: theme.spacing.pageMargin,
        paddingVertical: theme.spacing.lg,
        gap: theme.spacing.md,
      }}
      testID="flashcards-decks"
    >
      <Text variant="titleLg" color="primary" accessibilityRole="header">
        {f.decksTitle}
      </Text>
      {[...state.decks, state.myCards].map((row) => (
        <DeckCard
          key={row.key}
          row={row}
          onStudy={() => onStudy(row)}
          onSeePlans={onSeePlans}
          {...(row.deck.kind === 'my-cards' ? { onSeeCards } : {})}
        />
      ))}
    </ScrollView>
  );
}

/**
 * Flashcards tab (PROMPT 016, 4a): one deck per domain and My cards, each with new, learning,
 * mastered and due-today counts. Locked cards (D53) are counted with See plans.
 */
export function FlashcardsScreen() {
  const theme = useTheme();
  const router = useRouter();
  const services = useServices();
  const { current } = useCurrentExam();
  const now = useNow(services.clock);
  const exam = current?.config ?? null;
  const [state, setState] = useState<FlashcardsHomeState>({ kind: 'loading' });
  const reload = useCallback(() => setState(loadFlashcardsHome(services, exam)), [services, exam]);
  useFocusReload(reload);
  return (
    <SafeAreaView
      edges={['top', 'right', 'left']}
      style={{ flex: 1, backgroundColor: theme.colors.surface }}
      testID="tab-flashcards"
    >
      <PracticeHeader
        examLine={exam === null ? null : f.examLine(exam.name)}
        title={f.title}
        countdown={countdownText(current?.examDate ?? null, now)}
      />
      <FlashcardsHomeView
        state={state}
        onRetry={reload}
        onStudy={(row) => router.push(studyHref(row.deck))}
        onSeePlans={() => router.push('/paywall')}
        onSeeCards={() => router.push('/flashcards/my-cards')}
      />
    </SafeAreaView>
  );
}
