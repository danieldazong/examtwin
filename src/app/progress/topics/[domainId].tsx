import { useLocalSearchParams } from 'expo-router';

import { ProgressTopicsScreen } from '@/screens/progress/ProgressTopicsScreen';

/** /progress/topics/DOMAIN: the mastery of one domain's provisional topics (PROMPT 017, 2c). */
export default function ProgressTopicsRoute() {
  const { domainId } = useLocalSearchParams<{ domainId?: string }>();
  return <ProgressTopicsScreen key={domainId ?? ''} rawDomainId={domainId} />;
}
