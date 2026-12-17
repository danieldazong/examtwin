import { useLocalSearchParams } from 'expo-router';

import { ResultsScreen } from '@/screens/results/ResultsScreen';

/** /results/ID: the results of a submitted simulation (PROMPT 013). */
export default function ResultsRoute() {
  const { attemptId } = useLocalSearchParams<{ attemptId?: string }>();
  return <ResultsScreen key={attemptId ?? ''} rawAttemptId={attemptId} />;
}
