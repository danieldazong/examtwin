import { useLocalSearchParams } from 'expo-router';

import { ExamPlaceholderScreen } from '@/screens/ExamPlaceholderScreen';

/** The exam screen for /exam/ID: a placeholder until the question screen (PROMPT 012). */
export default function ExamRoute() {
  const { attemptId } = useLocalSearchParams<{ attemptId?: string }>();
  return <ExamPlaceholderScreen rawAttemptId={attemptId} />;
}
