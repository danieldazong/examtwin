import { useSyncExternalStore } from 'react';

import type { AccountService, AccountState } from '@/data/backend/accountService';

/** The account's current state; the screen is drawn again whenever it changes. */
export function useAccountState(account: AccountService): AccountState {
  return useSyncExternalStore(account.subscribe, account.getState);
}
