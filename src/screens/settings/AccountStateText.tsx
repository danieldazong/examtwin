import { useSyncExternalStore } from 'react';

import { Text } from '@/components';
import type { AccountState } from '@/data/backend/accountService';
import type { BackupStatus, SyncService } from '@/data/sync/syncService';
import { appStrings } from '@/strings';

const st = appStrings.settings.account;

/**
 * "Your progress is backed up" is said only when the app knows it: a send succeeded and nothing is
 * waiting or failed (PROMPT 025, 025.1). While changes wait, are paused or failed, the backup line
 * below says so. With nothing to say yet (nothing sent since this phone signed in, or the database
 * could not be read) nothing is claimed.
 */
export function isBackedUp(status: BackupStatus): boolean {
  return status.kind === 'backed_up';
}

/** The account's first line in Settings > Account. */
export function accountText(state: AccountState, status: BackupStatus): string {
  switch (state.kind) {
    case 'email':
      return isBackedUp(status)
        ? st.signedIn(state.maskedEmail)
        : st.signedInOnly(state.maskedEmail);
    case 'off':
      return st.noBackend;
    case 'session_ended':
      return st.ended.text;
    case 'account_deleted':
      return st.deletedNotice;
    case 'guest':
    case 'signed_out':
      return st.guest;
  }
}

export function AccountStateText({
  state,
  backup,
}: {
  readonly state: AccountState;
  readonly backup: SyncService;
}) {
  const status = useSyncExternalStore(backup.subscribe, backup.getStatus);
  return (
    <Text variant="bodyMd" testID="settings-account-state">
      {accountText(state, status)}
    </Text>
  );
}
