import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { Button, Card, Text } from '@/components';
import type { AccountSwitch } from '@/data/sync/accountSwitch';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import { AccountField } from './AccountField';

const st = appStrings.settings.account;
const s = st.deletion;

/** not_requested: the server has nothing. requested: it has the request but could not finish. */
type Step = 'confirm' | 'not_requested' | 'requested' | 'deleted';

/**
 * "Delete account", or "Delete my data" for a guest (PROMPT 023, D74). It says what is deleted and what is
 * not, and asks the user to type a word. If an earlier try is not finished, it opens at "Try again".
 */
export function DeleteAccount({
  accountSwitch,
  isGuest,
  onClose,
  onDeleted,
  onDone,
}: {
  readonly accountSwitch: AccountSwitch;
  readonly isGuest: boolean;
  /** Called when it is cancelled or left unfinished. */
  readonly onClose: () => void;
  /** Called once the account and this phone's progress are gone. */
  readonly onDeleted: () => void;
  /** Called at the end: the app starts again as a new guest. */
  readonly onDone: () => void;
}) {
  const theme = useTheme();
  const words = isGuest ? s.guest : s.email;
  const [step, setStep] = useState<Step>(() =>
    accountSwitch.deletionRequested() ? 'requested' : 'confirm',
  );
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const confirmed = typed === s.word;
  const run = async () => {
    if (busy) return;
    setBusy(true);
    const outcome = await accountSwitch.deleteAccount();
    if (!open.current) {
      // The user left the screen meanwhile. If the progress is gone, the app starts again.
      if (outcome === 'deleted') onDone();
      return;
    }
    if (outcome === 'deleted') onDeleted();
    setBusy(false);
    setStep(outcome);
  };

  if (step === 'deleted') {
    return (
      <Card testID="delete-account-done">
        <Text variant="titleLg" color="primary" accessibilityRole="header">
          {words.doneTitle}
        </Text>
        <Text variant="bodyMd" accessibilityLiveRegion="polite">
          {s.done}
        </Text>
        <Button label={s.continue} onPress={onDone} fullWidth testID="delete-account-continue" />
      </Card>
    );
  }

  if (step === 'requested') {
    return (
      <Card testID="delete-account-unfinished">
        <Text variant="titleLg" color="error" accessibilityRole="header">
          {words.title}
        </Text>
        <Text variant="bodyMd" accessibilityRole="alert" testID="delete-account-unfinished-text">
          {s.unfinished}
        </Text>
        <View style={{ gap: theme.spacing.sm }}>
          <Button
            label={s.again}
            onPress={() => void run()}
            loading={busy}
            fullWidth
            testID="delete-account-again"
          />
          <Button
            label={s.close}
            variant="outline"
            onPress={onClose}
            disabled={busy}
            fullWidth
            testID="delete-account-close"
          />
        </View>
      </Card>
    );
  }

  return (
    <Card testID="delete-account">
      <Text variant="titleLg" color="error" accessibilityRole="header">
        {words.title}
      </Text>
      <View style={{ gap: theme.spacing.xs }} testID="delete-account-what">
        <Text variant="labelMd" color="onSurfaceVariant">
          {s.whatGoes}
        </Text>
        {[words.account, s.online, s.phone].map((line) => (
          <Text key={line} variant="bodyMd">
            {`• ${line}`}
          </Text>
        ))}
        <Text variant="bodyMd">{s.forever}</Text>
      </View>
      <View style={{ gap: theme.spacing.xs }}>
        <Text variant="labelMd" color="onSurfaceVariant">
          {s.whatStays}
        </Text>
        <Text variant="bodyMd" testID="delete-account-subscription">
          {s.subscription}
        </Text>
      </View>
      <AccountField
        label={s.typeWord}
        value={typed}
        onChangeText={setTyped}
        onSubmit={() => {
          if (confirmed) void run();
        }}
        disabled={busy}
        error={null}
        autoCapitalize="characters"
        testID="delete-account-word"
      />
      {step === 'not_requested' ? (
        <Text
          variant="bodySm"
          color="error"
          accessibilityRole="alert"
          testID="delete-account-not-requested"
        >
          {s.notRequested}
        </Text>
      ) : null}
      <View style={{ gap: theme.spacing.sm }}>
        <Button
          label={words.link}
          variant="secondary"
          icon="delete"
          onPress={() => void run()}
          disabled={!confirmed}
          loading={busy}
          fullWidth
          testID="delete-account-confirm"
        />
        <Button
          label={st.cancel}
          variant="outline"
          onPress={onClose}
          disabled={busy}
          fullWidth
          testID="delete-account-cancel"
        />
      </View>
    </Card>
  );
}
