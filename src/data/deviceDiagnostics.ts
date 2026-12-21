import { loadActiveField } from '@/config/activeField';
import { systemClock, type Clock } from '@/lib/clock';

import { DATABASE_NAME, openAppDatabaseConnection, type DatabaseConnection } from './db/client';
import { bundledMigrations } from './db/migrations';
import { runDiagnostics, type DiagnosticResult } from './diagnostics';

/**
 * Runs the diagnostics against the real on-device database (developer builds only). It opens its
 * own connection, never the app's, so nothing a check does can stop the app from saving (PROMPT
 * 020.1). The connection is closed after every run, so none is open once the screen is done and
 * "Reset local data" can always delete the file. This is the small function the app's services
 * expose; it never touches Drizzle itself.
 */
export async function runDeviceDiagnostics(
  clock: Clock = systemClock,
  isDev: boolean = __DEV__,
): Promise<readonly DiagnosticResult[]> {
  const opened: DatabaseConnection[] = [];
  try {
    return await runDiagnostics({
      loadField: () => loadActiveField(),
      openDatabase: async () => {
        const connection = await openAppDatabaseConnection(DATABASE_NAME, { shared: false });
        opened.push(connection);
        return connection.db;
      },
      migrations: bundledMigrations,
      expectedJournalMode: 'wal',
      clock,
      showErrors: isDev,
    });
  } finally {
    await Promise.all(opened.map((connection) => connection.close().catch(() => undefined)));
  }
}
