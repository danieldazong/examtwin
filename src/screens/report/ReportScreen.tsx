import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useServices } from '@/bootstrap/ServicesContext';
import type { Services } from '@/bootstrap/services';
import { Button, Card, Icon, IconButton, Text } from '@/components';
import {
  REPORT_COMMENT_MAX,
  REPORT_REASONS,
  REPORTS_PER_DAY,
  type ReportReason,
} from '@/data/services/reportService';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

const r = appStrings.report;

export type SendOutcome = 'sent' | 'limit' | 'error';

/** Saves the report to be sent. Never throws. */
export function sendReport(
  services: Pick<Services, 'reports'>,
  examId: string,
  questionId: string,
  reason: ReportReason,
  comment: string,
): SendOutcome {
  try {
    const result = services.reports.send(examId, questionId, reason, comment);
    if (result.ok) return 'sent';
    return result.error.code === 'limit_reached' ? 'limit' : 'error';
  } catch {
    return 'error';
  }
}

/** True when this phone has sent the most reports allowed in 24 hours. Never throws. */
function limitReached(services: Pick<Services, 'reports'>): boolean {
  try {
    return services.reports.limitReached();
  } catch {
    return false;
  }
}

/** One reason: a radio button with its label. */
function ReasonRow({
  label,
  checked,
  onPress,
  testID,
}: {
  readonly label: string;
  readonly checked: boolean;
  readonly onPress: () => void;
  readonly testID: string;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        {
          minHeight: theme.layout.minTouchTarget,
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.spacing.md,
          paddingVertical: theme.spacing.sm,
        },
        pressed ? { opacity: 0.7 } : null,
      ]}
    >
      <Icon name={checked ? 'radio-checked' : 'unanswered'} size={24} color="primary" />
      <Text variant="bodyLg" color="onSurface" style={{ flexShrink: 1 }}>
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * "Report a problem" (PROMPT 024.2, D82): a reason, an optional comment, Send. Not in /design, which
 * has only the link: approved as a full screen (decision b). Opened from the link with the exam and
 * question as parameters.
 */
export function ReportScreen({
  examId,
  questionId,
}: {
  readonly examId: string;
  readonly questionId: string;
}) {
  const theme = useTheme();
  const router = useRouter();
  const services = useServices();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [comment, setComment] = useState('');
  const [problem, setProblem] = useState<'limit' | 'error' | null>(() =>
    limitReached(services) ? 'limit' : null,
  );

  const leave = () => (router.canGoBack() ? router.back() : router.replace('/home'));
  const send = () => {
    if (reason === null) return;
    const outcome = sendReport(services, examId, questionId, reason, comment);
    if (outcome === 'sent') leave();
    else setProblem(outcome);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.surface }} testID="report">
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.spacing.sm,
          paddingHorizontal: theme.spacing.pageMargin,
          paddingVertical: theme.spacing.md,
          backgroundColor: theme.colors.surfaceCard,
        }}
      >
        <IconButton icon="back" label={r.back} onPress={leave} testID="report-back" />
        <Text variant="titleMd" color="primary" accessibilityRole="header">
          {r.title}
        </Text>
      </View>
      <ScrollView
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{
          padding: theme.spacing.pageMargin,
          gap: theme.spacing.lg,
        }}
        testID="report-scroll"
      >
        <Card>
          <Text variant="titleMd" color="onSurface" testID="report-question">
            {r.question}
          </Text>
          <View accessibilityRole="radiogroup" accessibilityLabel={r.question}>
            {REPORT_REASONS.map((value) => (
              <ReasonRow
                key={value}
                label={r.reasons[value]}
                checked={reason === value}
                onPress={() => setReason(value)}
                testID={`report-reason-${value}`}
              />
            ))}
          </View>
        </Card>
        <View style={{ gap: theme.spacing.xs }}>
          <Text variant="labelMd" color="onSurfaceVariant">
            {r.commentLabel}
          </Text>
          <TextInput
            multiline
            accessibilityLabel={r.commentLabel}
            accessibilityHint={r.commentHint(REPORT_COMMENT_MAX)}
            maxLength={REPORT_COMMENT_MAX}
            maxFontSizeMultiplier={theme.layout.maxFontSizeMultiplier}
            onChangeText={setComment}
            textAlignVertical="top"
            value={comment}
            style={[
              theme.typography.bodyLg,
              {
                minHeight: theme.layout.minTouchTarget * 3,
                paddingHorizontal: theme.spacing.md,
                paddingVertical: theme.spacing.sm,
                borderWidth: 1,
                borderRadius: theme.radii.sm,
                borderColor: theme.colors.onSurfaceVariant,
                backgroundColor: theme.colors.surfaceCard,
                color: theme.colors.onSurface,
              },
            ]}
            testID="report-comment"
          />
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              gap: theme.spacing.sm,
            }}
          >
            <Text variant="bodySm" color="onSurfaceVariant" style={{ flexShrink: 1 }}>
              {r.privacy}
            </Text>
            <Text
              variant="bodySm"
              color="onSurfaceVariant"
              tabular
              importantForAccessibility="no-hide-descendants"
              accessibilityElementsHidden
              testID="report-counter"
            >
              {r.counter(comment.length, REPORT_COMMENT_MAX)}
            </Text>
          </View>
        </View>
        {problem === null ? null : (
          <Text
            variant="bodyMd"
            color="error"
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            testID={`report-${problem}`}
          >
            {problem === 'limit' ? r.limit(REPORTS_PER_DAY) : r.error}
          </Text>
        )}
        <View style={{ gap: theme.spacing.sm }}>
          <Button
            label={r.send}
            variant="primary"
            fullWidth
            disabled={reason === null || problem === 'limit'}
            onPress={send}
            testID="report-send"
          />
          <Button
            label={r.cancel}
            variant="outline"
            fullWidth
            onPress={leave}
            testID="report-cancel"
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
