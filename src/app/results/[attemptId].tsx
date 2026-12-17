import { useLocalSearchParams } from 'expo-router';

import { ResultsPlaceholderScreen } from '@/screens/ResultsPlaceholderScreen';

/** /results/ID: a placeholder until the results screen (PROMPT 013). */
export default function ResultsRoute() {
  const { attemptId } = useLocalSearchParams<{ attemptId?: string }>();
  return <ResultsPlaceholderScreen rawAttemptId={attemptId} />;
}
