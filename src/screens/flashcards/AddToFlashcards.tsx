import { useState } from 'react';
import { AccessibilityInfo, View } from 'react-native';

import { useServices } from '@/bootstrap/ServicesContext';
import type { Services } from '@/bootstrap/services';
import { Button, Icon, Text } from '@/components';
import type { PersonalCardStatus } from '@/data/services/flashcardService';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

const f = appStrings.flashcards;

type Message = 'added' | 'already' | 'removed' | 'error' | null;

interface ViewState {
  readonly status: PersonalCardStatus;
  readonly message: Message;
}

/** The question's My cards status; anything unreadable hides the control. Never throws. */
function readStatus(
  services: Pick<Services, 'flashcards'>,
  examId: string,
  questionId: string,
): ViewState {
  try {
    const read = services.flashcards.personalCardStatus(examId, questionId);
    if (!read.ok) return { status: { kind: 'unavailable' }, message: null };
    return { status: read.status, message: read.status.kind === 'added' ? 'already' : null };
  } catch {
    return { status: { kind: 'unavailable' }, message: null };
  }
}

const MESSAGE_TEXT: Record<Exclude<Message, null>, string> = {
  added: f.added,
  already: f.already,
  removed: f.removed,
  error: f.addError,
};

/**
 * "Add to flashcards" (PROMPT 016, D54) in answer review and practice feedback: makes a personal
 * card from the question (front: the stem; back: the correct answer and the explanation). When the
 * question is already a card it says "Already in My cards" and offers Remove. Shows nothing when
 * the question cannot become a card now (for example while it is in the simulation in progress).
 */
export function AddToFlashcards({
  examId,
  questionId,
  testID,
}: {
  readonly examId: string;
  readonly questionId: string;
  readonly testID: string;
}) {
  const theme = useTheme();
  const services = useServices();
  const [shownFor, setShownFor] = useState(questionId);
  const [state, setState] = useState<ViewState>(() => readStatus(services, examId, questionId));
  if (shownFor !== questionId) {
    // Another question is shown (Next/Previous): read its status.
    setShownFor(questionId);
    setState(readStatus(services, examId, questionId));
  }

  const say = (message: Exclude<Message, null>) =>
    AccessibilityInfo.announceForAccessibility(MESSAGE_TEXT[message]);

  const add = () => {
    try {
      const result = services.flashcards.addPersonalCard(examId, questionId);
      if (result.ok) {
        setState({ status: { kind: 'added', cardId: result.card.id }, message: 'added' });
        say('added');
        return;
      }
      if (result.error.code === 'already_added') {
        setState({ ...readStatus(services, examId, questionId), message: 'already' });
        say('already');
        return;
      }
    } catch {
      // Falls through to the error message.
    }
    setState({ ...state, message: 'error' });
  };

  const remove = () => {
    if (state.status.kind !== 'added') return;
    try {
      const result = services.flashcards.removePersonalCard(examId, state.status.cardId);
      if (result.ok || result.error.code === 'not_found') {
        setState({ status: { kind: 'available' }, message: 'removed' });
        say('removed');
        return;
      }
    } catch {
      // Falls through to the error message.
    }
    setState({ ...state, message: 'error' });
  };

  if (state.status.kind === 'unavailable') return null;
  const message =
    state.message === null ? null : (
      <Text
        variant="bodySm"
        color={state.message === 'error' ? 'error' : 'onSurface'}
        accessibilityLiveRegion="polite"
        testID={`${testID}-message`}
      >
        {MESSAGE_TEXT[state.message]}
      </Text>
    );

  if (state.status.kind === 'available') {
    return (
      <View style={{ gap: theme.spacing.xs }} testID={testID}>
        <Button
          label={f.add}
          icon="card-add"
          variant="outline"
          fullWidth
          onPress={add}
          testID={`${testID}-add`}
        />
        {message}
      </View>
    );
  }
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: theme.spacing.sm,
      }}
      testID={testID}
    >
      <View
        style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs, flexShrink: 1 }}
      >
        <Icon name="card-added" size={20} color="primary" />
        {message}
      </View>
      <Button
        label={f.remove}
        variant="text"
        size="sm"
        onPress={remove}
        testID={`${testID}-remove`}
      />
    </View>
  );
}
