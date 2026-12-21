import { useState, useSyncExternalStore } from 'react';
import { View } from 'react-native';

import { Button, Card, Text } from '@/components';
import type { AccountSwitch } from '@/data/sync/accountSwitch';
import type { SyncService } from '@/data/sync/syncService';
import type { Clock } from '@/lib/clock';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import { BackupLine } from './BackupLine';

const st = appStrings.settings.account;
const s = st.signOut;

/**
 * "Sign out" (PROMPT 022, 5a). It says what is not backed up yet and offers to send it first; the text
 * follows the backup while this is open.
 */
export function SignOut({
  accountSwitch,
  backup,
  clock,
  onClose,
  onDone,
}: {
  readonly accountSwitch: AccountSwitch;
  readonly backup: SyncService;
  readonly clock: Clock;
  readonly onClose: () => void;
  /** Called once signed out: the app starts again as a new guest. */
  readonly onDone: () => void;
}) {
  const theme = useTheme();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // Drawn again whenever the backup changes, so the count below is the current one.
  useSyncExternalStore(backup.subscribe, backup.getStatus);
  const { waiting, simulationInProgress } = accountSwitch.atStake();

  const signOut = async () => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    if (await accountSwitch.signOut()) {
      onDone();
      return;
    }
    setBusy(false);
    setFailed(true);
  };

  return (
    <Card testID="sign-out">
      <Text variant="titleLg" color="error" accessibilityRole="header">
        {s.title}
      </Text>
      <Text variant="bodyMd" accessibilityLiveRegion="polite" testID="sign-out-text">
        {waiting > 0 ? s.waiting(waiting) : s.backedUp}
      </Text>
      {simulationInProgress ? (
        <Text variant="bodyMd" testID="sign-out-simulation">
          {s.simulationInProgress}
        </Text>
      ) : null}
      {waiting > 0 ? <BackupLine backup={backup} clock={clock} withRetry={false} /> : null}
      {failed ? (
        <Text variant="bodySm" color="error" accessibilityRole="alert">
          {s.failed}
        </Text>
      ) : null}
      <View style={{ gap: theme.spacing.sm }}>
        {waiting > 0 ? (
          <Button
            label={s.backUpNow}
            onPress={() => backup.retryFailed()}
            disabled={busy}
            fullWidth
            testID="sign-out-back-up"
          />
        ) : null}
        <Button
          label={waiting > 0 ? s.anyway : s.confirm}
          variant="secondary"
          icon="delete"
          onPress={() => void signOut()}
          loading={busy}
          fullWidth
          testID="sign-out-confirm"
        />
        <Button
          label={st.cancel}
          variant="outline"
          onPress={onClose}
          disabled={busy}
          fullWidth
          testID="sign-out-cancel"
        />
      </View>
    </Card>
  );
}
