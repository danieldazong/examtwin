import { Stack, useLocalSearchParams } from 'expo-router';

import { ExamScreen } from '@/screens/exam/ExamScreen';

/**
 * The question screen and review grid for /exam/ID (PROMPT 012). The iOS back swipe is off: leaving
 * goes through "Leave the simulation?" (Android back is intercepted in the screen).
 */
export default function ExamRoute() {
  const { attemptId } = useLocalSearchParams<{ attemptId?: string }>();
  return (
    <>
      <Stack.Screen options={{ gestureEnabled: false }} />
      <ExamScreen key={attemptId ?? ''} attemptId={attemptId ?? ''} />
    </>
  );
}
