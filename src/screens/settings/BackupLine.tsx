import { useEffect, useState, useSyncExternalStore } from 'react';

import { Button, Text } from '@/components';
import type { BackupStatus, SyncService } from '@/data/sync/syncService';
import type { Clock } from '@/lib/clock';
import {
  daysBetween,
  localIsoDate,
  localTimeText,
  shortLocalDate,
  type DeviceClockFormat,
} from '@/lib/dates';
import { deviceClockFormat } from '@/lib/deviceClockFormat';
import { appStrings } from '@/strings';

const st = appStrings.settings.account.backup;

/** "Just now" lasts one minute; the line is worked out again twice as often. */
const JUST_NOW_MS = 60_000;
const REFRESH_MS = 30_000;

/** The approved wording for a status, or null when there is nothing to say. */
export function backupText(
  status: BackupStatus,
  now: number,
  format: DeviceClockFormat,
): string | null {
  switch (status.kind) {
    case 'none':
      return null;
    case 'waiting':
      return st.waiting(status.count);
    case 'paused':
      return st.paused;
    case 'failed':
      return st.failed(status.count);
    case 'backed_up': {
      // A phone clock that was set back counts as just now, not as a time still to come.
      if (now - status.at < JUST_NOW_MS) return st.justNow;
      const time = localTimeText(status.at, format);
      const daysAgo = daysBetween(localIsoDate(status.at), localIsoDate(now));
      if (daysAgo === 0) return st.today(time);
      if (daysAgo === 1) return st.yesterday(time);
      return st.onDay(shortLocalDate(status.at, now, format.locale), time);
    }
  }
}

/** One line under the account status: how the backup stands (PROMPT 021), with "Try again" (D69). */
export function BackupLine({
  backup,
  clock,
  withRetry = true,
}: {
  readonly backup: SyncService;
  readonly clock: Clock;
  /** False where another button already sends everything (Sign out). */
  readonly withRetry?: boolean;
}) {
  const status = useSyncExternalStore(backup.subscribe, backup.getStatus);
  const [, refresh] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => refresh((n) => n + 1), REFRESH_MS);
    return () => clearInterval(timer);
  }, []);

  const text = backupText(status, clock(), deviceClockFormat());
  return text === null ? null : (
    <>
      <Text variant="bodySm" color="onSurfaceVariant" testID="settings-backup">
        {text}
      </Text>
      {status.kind === 'failed' && withRetry ? (
        <Button
          label={st.tryAgain}
          variant="secondary"
          onPress={() => backup.retryFailed()}
          fullWidth
          testID="settings-backup-retry"
        />
      ) : null}
    </>
  );
}
