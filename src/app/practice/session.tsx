import { Stack, useLocalSearchParams } from 'expo-router';

import { PracticeSessionScreen } from '@/screens/practice/PracticeSessionScreen';

/**
 * /practice/session?kind=...&id=...&size=N&source=...: one practice set (PROMPT 015). The swipe
 * back gesture is off so leaving always goes through the confirmation (2e).
 */
export default function PracticeSessionRoute() {
  const params = useLocalSearchParams();
  return (
    <>
      <Stack.Screen options={{ gestureEnabled: false }} />
      <PracticeSessionScreen params={params} />
    </>
  );
}
