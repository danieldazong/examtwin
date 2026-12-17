import { useLocalSearchParams } from 'expo-router';

import { SubtopicsScreen } from '@/screens/results/SubtopicsScreen';

/** /subtopics/ID?domain=DOMAIN: the subtopic breakdown of a result, opened from a domain. */
export default function SubtopicsRoute() {
  const { attemptId, domain } = useLocalSearchParams<{ attemptId?: string; domain?: string }>();
  return (
    <SubtopicsScreen
      key={attemptId ?? ''}
      rawAttemptId={attemptId}
      domainId={typeof domain === 'string' ? domain : null}
    />
  );
}
