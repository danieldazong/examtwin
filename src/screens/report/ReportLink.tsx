import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { AccessibilityInfo, View } from 'react-native';

import { useServices } from '@/bootstrap/ServicesContext';
import type { Services } from '@/bootstrap/services';
import { Button, Icon, Text } from '@/components';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

const r = appStrings.report;

/** True when this question may be reported here. Anything unreadable hides the link. Never throws. */
function reportable(services: Pick<Services, 'reports'>, examId: string, questionId: string) {
  try {
    return services.reports.canReport(examId, questionId);
  } catch {
    return false;
  }
}

/** When this question was last reported, or null. Never throws. */
function lastReport(services: Pick<Services, 'reports'>, examId: string, questionId: string) {
  try {
    return services.reports.reportedAt(examId, questionId);
  } catch {
    return null;
  }
}

/** True when changes wait and the last try found no connection. Never throws. */
function offline(services: Pick<Services, 'backup'>): boolean {
  try {
    return services.backup.getStatus().kind === 'paused';
  } catch {
    return false;
  }
}

interface Shown {
  readonly questionId: string;
  /** When the link was shown for this question: a report made since is this one's. */
  readonly since: number;
  readonly thanked: boolean;
}

/**
 * design/answer_review's "Report a problem" link (PROMPT 024.2, D82), under the explanation in answer
 * review, in practice and on the Question of the Day once answered; never in a simulation. It opens the
 * report form. Back here, it says "Issue flagged — thank you" until the user leaves the question.
 */
export function ReportLink({
  examId,
  questionId,
  testID,
}: {
  readonly examId: string;
  readonly questionId: string;
  readonly testID: string;
}) {
  const theme = useTheme();
  const router = useRouter();
  const services = useServices();
  const [shown, setShown] = useState<Shown>(() => ({
    questionId,
    since: services.clock(),
    thanked: false,
  }));
  const [waitsForConnection, setWaitsForConnection] = useState(false);
  if (shown.questionId !== questionId) {
    // Another question is shown (Next/Previous): its link starts again.
    setShown({ questionId, since: services.clock(), thanked: false });
  }

  useFocusEffect(
    useCallback(() => {
      const at = lastReport(services, examId, questionId);
      if (at === null || at < shown.since || shown.thanked) return;
      setShown({ ...shown, thanked: true });
      setWaitsForConnection(offline(services));
      AccessibilityInfo.announceForAccessibility(r.thanks);
    }, [services, examId, questionId, shown]),
  );

  if (!reportable(services, examId, questionId)) return null;

  if (shown.thanked) {
    return (
      <View
        style={{ alignItems: 'center', gap: theme.spacing.xs }}
        accessibilityLiveRegion="polite"
        testID={testID}
      >
        <View
          accessible
          style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs }}
        >
          <Icon name="flag-filled" size={18} color="primary" />
          <Text variant="labelLg" color="primary" align="center" testID={`${testID}-thanks`}>
            {r.thanks}
          </Text>
        </View>
        {waitsForConnection ? (
          <Text
            variant="bodySm"
            color="onSurfaceVariant"
            align="center"
            testID={`${testID}-offline`}
          >
            {r.offline}
          </Text>
        ) : null}
      </View>
    );
  }
  return (
    <View style={{ alignItems: 'center' }} testID={testID}>
      <Button
        label={r.link}
        icon="flag"
        variant="text"
        size="sm"
        accessibilityHint={r.linkHint}
        onPress={() =>
          router.push({ pathname: '/report', params: { exam: examId, question: questionId } })
        }
        testID={`${testID}-open`}
      />
    </View>
  );
}
