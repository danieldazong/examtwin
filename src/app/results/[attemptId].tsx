import { useLocalSearchParams } from 'expo-router';

import { ResultsScreen } from '@/screens/results/ResultsScreen';

/**
 * /results/ID: the results of a submitted simulation (PROMPT 013). "?unsaved=1" when the last
 * changes could not be saved before the simulation ended (PROMPT 020.1).
 */
export default function ResultsRoute() {
  const { attemptId, unsaved } = useLocalSearchParams<{ attemptId?: string; unsaved?: string }>();
  return <ResultsScreen key={attemptId ?? ''} rawAttemptId={attemptId} unsaved={unsaved === '1'} />;
}
