import { Stack, useLocalSearchParams } from 'expo-router';

import { StudyScreen } from '@/screens/flashcards/StudyScreen';

/**
 * /flashcards/study?domain=<id> or ?deck=my-cards: one flashcard study session (PROMPT 016). The
 * swipe back gesture is off so leaving always goes through the confirmation (4d).
 */
export default function FlashcardStudyRoute() {
  const params = useLocalSearchParams();
  return (
    <>
      <Stack.Screen options={{ gestureEnabled: false }} />
      <StudyScreen params={params} />
    </>
  );
}
