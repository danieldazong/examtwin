import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { AccessibilityInfo, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useServices } from '@/bootstrap/ServicesContext';
import type { Services } from '@/bootstrap/services';
import type { ExamConfig } from '@/config/schemas/examConfig';
import { Button, Card, EmptyState, ErrorState, IconButton, LoadingState, Text } from '@/components';
import type { PersonalStudyCard } from '@/data/services/flashcardService';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import { ExamDialog } from '../exam/ExamDialog';
import { useCurrentExam } from '../useCurrentExam';
import { useFocusReload } from '../useFocusReload';

const f = appStrings.flashcards;

export type MyCardsState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'no_exam' }
  | { readonly kind: 'error' }
  | { readonly kind: 'ready'; readonly cards: readonly PersonalStudyCard[] };

/** Reads the My cards list of the current exam. Never throws. */
export function loadMyCards(
  services: Pick<Services, 'flashcards'>,
  exam: ExamConfig | null,
): MyCardsState {
  if (exam === null) return { kind: 'no_exam' };
  try {
    const result = services.flashcards.personalCards(exam.id);
    return result.ok ? { kind: 'ready', cards: result.cards } : { kind: 'error' };
  } catch {
    return { kind: 'error' };
  }
}

/** Removes one personal card. Never throws; false when it could not be removed. */
export function removeMyCard(
  services: Pick<Services, 'flashcards'>,
  exam: ExamConfig,
  cardId: string,
): boolean {
  try {
    return services.flashcards.removePersonalCard(exam.id, cardId).ok;
  } catch {
    return false;
  }
}

function CardRow({
  card,
  index,
  onRemove,
}: {
  readonly card: PersonalStudyCard;
  readonly index: number;
  readonly onRemove: () => void;
}) {
  const theme = useTheme();
  return (
    <Card testID={`my-cards-item-${index}`}>
      <View style={{ gap: theme.spacing.sm }}>
        <Text variant="bodyMd" color="onSurface" testID={`my-cards-item-${index}-front`}>
          {card.front}
        </Text>
        <View style={{ alignItems: 'flex-start' }}>
          <Button
            label={f.removeCard}
            icon="delete"
            variant="text"
            size="sm"
            accessibilityHint={f.removeCardHint(card.front)}
            onPress={onRemove}
            testID={`my-cards-item-${index}-remove`}
          />
        </View>
      </View>
    </Card>
  );
}

/**
 * My cards list (PROMPT 017, 1b): each personal card's front with Remove, which asks first.
 * Opened from the My cards deck on the Flashcards tab. Not in /design (listed as a difference).
 */
export function MyCardsScreen() {
  const theme = useTheme();
  const router = useRouter();
  const services = useServices();
  const { current } = useCurrentExam();
  const exam = current?.config ?? null;
  const [state, setState] = useState<MyCardsState>({ kind: 'loading' });
  const [pending, setPending] = useState<PersonalStudyCard | null>(null);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(() => setState(loadMyCards(services, exam)), [services, exam]);
  useFocusReload(reload);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/flashcards'));
  const confirmRemove = () => {
    const card = pending;
    setPending(null);
    if (card === null || exam === null) return;
    if (!removeMyCard(services, exam, card.id)) {
      setFailed(true);
      return;
    }
    setFailed(false);
    AccessibilityInfo.announceForAccessibility(f.removed);
    reload();
  };

  let body: React.ReactNode;
  switch (state.kind) {
    case 'loading':
      body = <LoadingState label={f.listLoading} testID="my-cards-loading" />;
      break;
    case 'no_exam':
      body = (
        <EmptyState
          title={appStrings.intro.noExamTitle}
          message={appStrings.intro.noExamMessage}
          icon="flashcards"
          testID="my-cards-no-exam"
        />
      );
      break;
    case 'error':
      body = (
        <ErrorState
          title={f.errorTitle}
          message={f.errorMessage}
          onRetry={reload}
          testID="my-cards-error"
        />
      );
      break;
    case 'ready':
      body =
        state.cards.length === 0 ? (
          <EmptyState
            title={f.myCards}
            message={f.myCardsEmpty}
            icon="card-add"
            testID="my-cards-empty"
          />
        ) : (
          <>
            {/* Above the list, so it shows wherever the list is scrolled to (PROMPT 020.1). */}
            {failed ? (
              <View
                style={{
                  paddingHorizontal: theme.spacing.pageMargin,
                  paddingTop: theme.spacing.md,
                }}
              >
                <Text
                  variant="bodyMd"
                  color="error"
                  accessibilityRole="alert"
                  testID="my-cards-error-message"
                >
                  {f.addError}
                </Text>
              </View>
            ) : null}
            <ScrollView
              contentContainerStyle={{
                paddingHorizontal: theme.spacing.pageMargin,
                paddingVertical: theme.spacing.lg,
                gap: theme.spacing.md,
              }}
              testID="my-cards-list"
            >
              <Text variant="labelMd" color="onSurfaceVariant" tabular testID="my-cards-count">
                {f.listCount(state.cards.length)}
              </Text>
              {state.cards.map((card, index) => (
                <CardRow
                  key={card.id}
                  card={card}
                  index={index}
                  onRemove={() => setPending(card)}
                />
              ))}
            </ScrollView>
          </>
        );
      break;
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.surface }} testID="my-cards">
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.spacing.sm,
          paddingHorizontal: theme.spacing.pageMargin,
          paddingVertical: theme.spacing.md,
          backgroundColor: theme.colors.surfaceCard,
        }}
      >
        <IconButton icon="back" label={f.back} onPress={back} testID="my-cards-back" />
        <Text variant="titleMd" color="primary" accessibilityRole="header">
          {f.myCards}
        </Text>
      </View>
      {body}
      <ExamDialog
        visible={pending !== null}
        title={f.removeTitle}
        message={f.removeMessage}
        onDismiss={() => setPending(null)}
        buttons={[
          {
            id: 'cancel',
            label: f.removeCancel,
            variant: 'outline',
            onPress: () => setPending(null),
          },
          { id: 'remove', label: f.removeConfirm, variant: 'destructive', onPress: confirmRemove },
        ]}
        testID="my-cards-remove-dialog"
      />
    </SafeAreaView>
  );
}
