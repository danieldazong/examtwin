import { useLocalSearchParams } from 'expo-router';

import { ReportScreen } from '@/screens/report/ReportScreen';

/** "Report a problem" (PROMPT 024.2, D82), opened from the link under a question's explanation. */
export default function ReportRoute() {
  const { exam, question } = useLocalSearchParams<{ exam?: string; question?: string }>();
  return <ReportScreen examId={exam ?? ''} questionId={question ?? ''} />;
}
