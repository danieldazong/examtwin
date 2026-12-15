import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { useServices } from '@/bootstrap/ServicesContext';
import { Button, Card, Divider, IconButton, ListRow, Screen, Text } from '@/components';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import { ExamDateField } from './ExamDateField';
import { useCurrentExam } from './useCurrentExam';

const st = appStrings.settings;

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <Text variant="labelMd" color="onSurfaceVariant" accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

/** In-app confirmation for "Reset local data" (not a native alert). */
function ResetConfirmation({
  busy,
  failed,
  onConfirm,
  onCancel,
}: {
  readonly busy: boolean;
  readonly failed: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}) {
  return (
    <Card testID="reset-confirmation">
      <Text variant="titleLg" color="error" accessibilityRole="header">
        {st.resetTitle}
      </Text>
      <Text variant="bodyMd">{st.resetMessage}</Text>
      {failed ? (
        <Text variant="bodySm" color="error" accessibilityRole="alert">
          {st.resetFailed}
        </Text>
      ) : null}
      <Button
        label={st.resetConfirm}
        variant="secondary"
        icon="delete"
        onPress={onConfirm}
        loading={busy}
        fullWidth
        testID="reset-confirm"
      />
      <Button
        label={st.resetCancel}
        variant="outline"
        onPress={onCancel}
        disabled={busy}
        fullWidth
        testID="reset-cancel"
      />
    </Card>
  );
}

/**
 * Settings (S14), PROVISIONAL layout from existing components until it is designed: exam and exam
 * date, about (name, version, the exam's disclaimer) and, in development builds only, a developer
 * section. No account, reminders or legal links yet (later milestones).
 */
export function SettingsScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { userExams, clock, appInfo, resetLocalData } = useServices();
  const { current, refresh } = useCurrentExam();
  const [saveError, setSaveError] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetFailed, setResetFailed] = useState(false);
  const showDeveloper = __DEV__ && resetLocalData !== null;

  const changeDate = (isoDate: string | null) => {
    if (current === null) return;
    const result = userExams.setExamDate(current.config.id, isoDate, clock());
    setSaveError(!result.ok);
    refresh();
  };

  const reset = async () => {
    if (resetLocalData === null) return;
    setResetting(true);
    setResetFailed(false);
    try {
      await resetLocalData();
    } catch {
      setResetFailed(true);
      setResetting(false);
    }
  };

  return (
    <Screen scroll testID="settings">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
        <IconButton
          icon="back"
          label={st.back}
          onPress={() => router.back()}
          testID="settings-back"
        />
        <Text variant="headlineMd" color="primary" accessibilityRole="header">
          {st.title}
        </Text>
      </View>

      {confirming ? (
        <ResetConfirmation
          busy={resetting}
          failed={resetFailed}
          onConfirm={() => void reset()}
          onCancel={() => setConfirming(false)}
        />
      ) : (
        <>
          <Section title={st.examSection}>
            <Card>
              <ListRow
                title={st.currentExam}
                subtitle={current?.config.fullName}
                trailingValue={current?.config.name ?? st.noCurrentExam}
                onPress={() => router.push('/exam-picker?mode=change')}
                testID="settings-current-exam"
              />
              {current === null ? null : (
                <>
                  <Divider />
                  <ExamDateField
                    variant="row"
                    rowTitle={st.examDate}
                    emptyText={st.noExamDate}
                    value={current.examDate}
                    onChange={changeDate}
                    clock={clock}
                    testID="settings-date"
                  />
                </>
              )}
            </Card>
            {saveError ? (
              <Text variant="bodySm" color="error" accessibilityRole="alert">
                {st.saveFailed}
              </Text>
            ) : null}
          </Section>

          <Section title={st.aboutSection}>
            <Card>
              <ListRow title={st.appName} trailingValue={appInfo.name} testID="settings-app-name" />
              <Divider />
              <ListRow
                title={st.version}
                trailingValue={appInfo.version}
                testID="settings-version"
              />
            </Card>
            {current === null ? null : (
              <Card testID="settings-disclaimer">
                <Text variant="labelMd" color="onSurfaceVariant">
                  {st.disclaimerTitle}
                </Text>
                <Text variant="bodySm">{current.config.disclaimer}</Text>
              </Card>
            )}
          </Section>

          {showDeveloper ? (
            <Section title={st.developerSection}>
              <Card testID="settings-developer">
                <ListRow
                  title={st.diagnostics}
                  icon="info"
                  onPress={() => router.push('/dev/diagnostics')}
                  testID="settings-diagnostics"
                />
                <Divider />
                <ListRow
                  title={st.componentGallery}
                  icon="review-grid"
                  onPress={() => router.push('/dev/components')}
                  testID="settings-gallery"
                />
                <Divider />
                <ListRow
                  title={st.resetLocalData}
                  icon="delete"
                  onPress={() => setConfirming(true)}
                  testID="settings-reset"
                />
              </Card>
            </Section>
          ) : null}
        </>
      )}
    </Screen>
  );
}
