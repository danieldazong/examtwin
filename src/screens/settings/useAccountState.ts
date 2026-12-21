import { useSyncExternalStore } from 'react';

import type { AccountService, AccountState } from '@/data/backend/accountService';

/** The account's current state; the screen is drawn again whenever it changes. */
export function useAccountState(account: AccountService): AccountState {
  return useSyncExternalStore(account.subscribe, account.getState);
}

/** Whether the profile could not be saved on the server; drawn again whenever that changes. */
export function useProfileSaveFailed(account: AccountService): boolean {
  return useSyncExternalStore(account.subscribe, account.profileSaveFailed);
}
