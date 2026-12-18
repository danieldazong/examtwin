import { useLocalSearchParams } from 'expo-router';

import { PracticeTopicScreen } from '@/screens/practice/PracticeTopicScreen';

/** /practice/topic/DOMAIN?size=N: one domain of the Practice tab and its subtopics (PROMPT 015). */
export default function PracticeTopicRoute() {
  const { domainId, size } = useLocalSearchParams<{ domainId?: string; size?: string }>();
  return <PracticeTopicScreen key={domainId ?? ''} rawDomainId={domainId} rawSize={size} />;
}
