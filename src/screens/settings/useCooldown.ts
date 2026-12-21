import { useEffect, useState } from 'react';

import type { AccountService } from '@/data/backend/accountService';
import type { Clock } from '@/lib/clock';

/** Whole seconds until another code may be asked for, counting down; 0 when it may be now. */
export function useCooldown(account: AccountService, clock: Clock): number {
  const left = () => {
    const at = account.resendAllowedAt();
    return at === null ? 0 : Math.ceil((at - clock()) / 1000);
  };
  const [, tick] = useState(0);
  const seconds = left();
  useEffect(() => {
    if (seconds === 0) return undefined;
    const timer = setTimeout(() => tick((n) => n + 1), 1000);
    return () => clearTimeout(timer);
  });
  return seconds;
}
