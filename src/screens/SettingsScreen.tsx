import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { useServices } from '@/bootstrap/ServicesContext';
import { Button, Card, Divider, IconButton, ListRow, Screen, Text } from '@/components';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import { DevContentError } from '@/data/devContent';

import { ExamDateField } from './ExamDateField';
import { BackupLine } from './settings/BackupLine';
import { DeleteAccount } from './settings/DeleteAccount';
import { SaveProgress } from './settings/SaveProgress';
import { SignIn } from './settings/SignIn';
import { SignOut } from './settings/SignOut';
import { useAccountState, useProfileSaveFailed } from './settings/useAccountState';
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

interface ConfirmationText {
  readonly title: string;
  readonly message: string;
  readonly confirm: string;
  readonly cancel: string;
}

/** In-app confirmation for a destructive developer action (not a native alert). */
function Confirmation({
  text,
  busy,
  failure,
  onConfirm,
  onCancel,
  testID,
}: {
  readonly text: ConfirmationText;
  readonly busy: boolean;
  readonly failure: string | null;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
  readonly testID: string;
}) {
  return (
    <Card testID={`${testID}-confirmation`}>
      <Text variant="titleLg" color="error" accessibilityRole="header">
        {text.title}
      </Text>
      <Text variant="bodyMd">{text.message}</Text>
      {failure === null ? null : (
        <Text variant="bodySm" color="error" accessibilityRole="alert">
          {failure}
        </Text>
      )}
      <Button
        label={text.confirm}
        variant="secondary"
        icon="delete"
        onPress={onConfirm}
        loading={busy}
        fullWidth
        testID={`${testID}-confirm`}
      />
      <Button
        label={text.cancel}
        variant="outline"
        onPress={onCancel}
        disabled={busy}
        fullWidth
        testID={`${testID}-cancel`}
      />
    </Card>
  );
}

const RESET_TEXT: ConfirmationText = {
  title: st.resetTitle,
  message: st.resetMessage,
  confirm: st.resetConfirm,
  cancel: st.resetCancel,
};

const START_FRESH_TEXT: ConfirmationText = {
  title: st.account.ended.title,
  message: st.account.ended.message,
  confirm: st.account.ended.confirm,
  cancel: st.account.ended.cancel,
};

const REMOVE_DEV_TEXT: ConfirmationText = {
  title: st.removeDevTitle,
  message: st.removeDevMessage,
  confirm: st.removeDevConfirm,
  cancel: st.removeDevCancel,
};

/** The message for a development content failure (never question text). */
function devContentFailure(error: unknown): string {
  if (error instanceof DevContentError) return st.devContentErrors[error.code];
  return st.devContentErrors.storage_error;
}

/**
 * Settings (S14), PROVISIONAL layout from existing components until it is designed: exam and exam
 * date, the account (PROMPT 020), about (name, version, the exam's disclaimer) and, in development
 * builds only, a developer section. No reminders or legal links yet (later milestones).
 */
export function SettingsScreen() {
  const theme = useTheme();
  const router = useRouter();
  const {
    userExams,
    clock,
    appInfo,
    resetLocalData,
    devContent,
    account,
    backup,
    accountSwitch,
    restartApp,
  } = useServices();
  const accountState = useAccountState(account);
  const profileSaveFailed = useProfileSaveFailed(account);
  const { current, refresh } = useCurrentExam();
  const [saveError, setSaveError] = useState(false);
  const [confirming, setConfirming] = useState<
    | 'reset'
    | 'remove-dev'
    | 'save-progress'
    | 'sign-in'
    | 'sign-out'
    | 'delete-account'
    | 'start-fresh'
    | null
  >(null);
  /** Signed in elsewhere or deleted: the screens below still show the old account, so leaving starts again. */
  const [accountChanged, setAccountChanged] = useState(false);
  const [devResult, setDevResult] = useState<{ ok: boolean; text: string } | null>(null);
  /** Kept while the account is being deleted, when there is no signed-in state to read it from. */
  const [deletingGuest, setDeletingGuest] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [startingFresh, setStartingFresh] = useState(false);
  const [startFreshFailed, setStartFreshFailed] = useState(false);
  const [resetFailed, setResetFailed] = useState(false);
  const showDeveloper = __DEV__ && resetLocalData !== null;

  const changeDate = (isoDate: string | null) => {
    if (current === null) return;
    const result = userExams.setExamDate(current.config.id, isoDate, clock());
    setSaveError(!result.ok);
    refresh();
  };

  const loadDevContent = () => {
    if (devContent === null) return;
    try {
      const loaded = devContent.load();
      setDevResult({
        ok: true,
        text: st.devContentLoaded(loaded.questionCount, loaded.formCount, loaded.flashcardCount),
      });
    } catch (error) {
      setDevResult({ ok: false, text: devContentFailure(error) });
    }
  };

  const removeDevContent = () => {
    if (devContent === null) return;
    try {
      const removed = devContent.remove();
      setDevResult({
        ok: true,
        text: st.devContentRemoved(removed.questionCount, removed.formCount, removed.attemptCount),
      });
    } catch (error) {
      setDevResult({ ok: false, text: devContentFailure(error) });
    }
    setConfirming(null);
  };

  /** D77: the user gives up the ended account's progress on this phone and goes on as a new guest. */
  const startFresh = async () => {
    setStartingFresh(true);
    setStartFreshFailed(false);
    if (await accountSwitch.startFresh()) {
      await restartApp();
      return;
    }
    setStartFreshFailed(true);
    setStartingFresh(false);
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
          onPress={() => (accountChanged ? void restartApp() : router.back())}
          testID="settings-back"
        />
        <Text variant="headlineMd" color="primary" accessibilityRole="header">
          {st.title}
        </Text>
      </View>

      {confirming === 'save-progress' ? (
        <SaveProgress account={account} clock={clock} onClose={() => setConfirming(null)} />
      ) : confirming === 'sign-in' ? (
        <SignIn
          account={account}
          accountSwitch={accountSwitch}
          clock={clock}
          onClose={() => setConfirming(null)}
          onSignedIn={() => setAccountChanged(true)}
          onDone={() => void restartApp()}
        />
      ) : confirming === 'sign-out' ? (
        <SignOut
          accountSwitch={accountSwitch}
          backup={backup}
          clock={clock}
          onClose={() => setConfirming(null)}
          onDone={() => void restartApp()}
        />
      ) : confirming === 'delete-account' ? (
        <DeleteAccount
          accountSwitch={accountSwitch}
          isGuest={deletingGuest}
          onClose={() => setConfirming(null)}
          onDeleted={() => setAccountChanged(true)}
          onDone={() => void restartApp()}
        />
      ) : confirming === 'start-fresh' ? (
        <Confirmation
          text={START_FRESH_TEXT}
          busy={startingFresh}
          failure={startFreshFailed ? st.account.ended.failed : null}
          onConfirm={() => void startFresh()}
          onCancel={() => setConfirming(null)}
          testID="start-fresh"
        />
      ) : confirming === 'reset' ? (
        <Confirmation
          text={RESET_TEXT}
          busy={resetting}
          failure={resetFailed ? st.resetFailed : null}
          onConfirm={() => void reset()}
          onCancel={() => setConfirming(null)}
          testID="reset"
        />
      ) : confirming === 'remove-dev' ? (
        <Confirmation
          text={REMOVE_DEV_TEXT}
          busy={false}
          failure={null}
          onConfirm={removeDevContent}
          onCancel={() => setConfirming(null)}
          testID="remove-dev"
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

          <Section title={st.account.section}>
            <Card testID="settings-account">
              <Text variant="bodyMd" testID="settings-account-state">
                {accountState.kind === 'email'
                  ? st.account.signedIn(accountState.maskedEmail)
                  : accountState.kind === 'off'
                    ? st.account.noBackend
                    : accountState.kind === 'session_ended'
                      ? st.account.ended.text
                      : accountState.kind === 'account_deleted'
                        ? st.account.deletedNotice
                        : st.account.guest}
              </Text>
              <BackupLine backup={backup} clock={clock} />
              {/* Without a backend in this build there is nowhere to save to. */}
              {accountState.kind === 'session_ended' ? (
                <>
                  <Button
                    label={st.account.ended.signIn}
                    onPress={() => setConfirming('sign-in')}
                    fullWidth
                    testID="settings-ended-sign-in"
                  />
                  <Button
                    label={st.account.ended.startFresh}
                    variant="outline"
                    onPress={() => {
                      setStartFreshFailed(false);
                      setConfirming('start-fresh');
                    }}
                    fullWidth
                    testID="settings-start-fresh"
                  />
                </>
              ) : null}
              {accountState.kind !== 'guest' && accountState.kind !== 'signed_out' ? null : (
                <>
                  <Button
                    label={st.account.save}
                    onPress={() => setConfirming('save-progress')}
                    fullWidth
                    testID="settings-save-progress"
                  />
                  <Button
                    label={st.account.signIn.title}
                    variant="text"
                    onPress={() => setConfirming('sign-in')}
                    fullWidth
                    testID="settings-sign-in"
                  />
                </>
              )}
              {/* Guests have no sign out: nobody could sign in to their account again. */}
              {accountState.kind === 'email' ? (
                <Button
                  label={st.account.signOut.link}
                  variant="outline"
                  onPress={() => setConfirming('sign-out')}
                  fullWidth
                  testID="settings-sign-out"
                />
              ) : null}
              {/* Before the first contact there is no account, and nothing on the server to delete. */}
              {accountState.kind === 'email' || accountState.kind === 'guest' ? (
                <Button
                  label={
                    accountState.kind === 'guest'
                      ? st.account.deletion.guest.link
                      : st.account.deletion.email.link
                  }
                  variant="text"
                  onPress={() => {
                    setDeletingGuest(accountState.kind === 'guest');
                    setConfirming('delete-account');
                  }}
                  fullWidth
                  testID="settings-delete-account"
                />
              ) : null}
            </Card>
            {profileSaveFailed ? (
              <Text
                variant="bodySm"
                color="error"
                accessibilityRole="alert"
                testID="settings-profile-error"
              >
                {st.account.profileSaveFailed}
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
                {/* One divider between rows, with or without the development content rows. */}
                {devContent === null ? null : (
                  <>
                    <ListRow
                      title={st.loadDevContent}
                      icon="download"
                      onPress={loadDevContent}
                      testID="settings-load-dev"
                    />
                    <Divider />
                    <ListRow
                      title={st.removeDevContent}
                      icon="delete"
                      onPress={() => setConfirming('remove-dev')}
                      testID="settings-remove-dev"
                    />
                    <Divider />
                  </>
                )}
                <ListRow
                  title={st.resetLocalData}
                  icon="delete"
                  onPress={() => setConfirming('reset')}
                  testID="settings-reset"
                />
              </Card>
              {devResult === null ? null : (
                <Text
                  variant="bodySm"
                  color={devResult.ok ? 'success' : 'error'}
                  accessibilityRole={devResult.ok ? 'text' : 'alert'}
                  accessibilityLiveRegion="polite"
                  testID="settings-dev-result"
                >
                  {devResult.text}
                </Text>
              )}
            </Section>
          ) : null}
        </>
      )}
    </Screen>
  );
}
