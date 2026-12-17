import { useLocalSearchParams } from 'expo-router';

import { ReviewScreen } from '@/screens/review/ReviewScreen';

/** /review/ID: the read-only answer review of a submitted simulation (PROMPT 013). */
export default function ReviewRoute() {
  const { attemptId } = useLocalSearchParams<{ attemptId?: string }>();
  return <ReviewScreen key={attemptId ?? ''} rawAttemptId={attemptId} />;
}
