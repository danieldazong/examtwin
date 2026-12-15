import { loadActiveField } from '@/config/activeField';
import { systemClock, type Clock } from '@/lib/clock';

import { openAppDatabaseConnection, type DatabaseConnection } from './db/client';
import { bundledMigrations } from './db/migrations';
import { runDiagnostics, type DiagnosticResult } from './diagnostics';

/**
 * Runs the diagnostics against the real on-device database (developer builds only). It opens its
 * own connection for the run and closes it afterwards, so "Reset local data" can always delete the
 * file. This is the small function the app's services expose; it never touches Drizzle itself.
 */
export async function runDeviceDiagnostics(
  clock: Clock = systemClock,
): Promise<readonly DiagnosticResult[]> {
  const opened: DatabaseConnection[] = [];
  try {
    return await runDiagnostics({
      loadField: () => loadActiveField(),
      openDatabase: async () => {
        const connection = await openAppDatabaseConnection();
        opened.push(connection);
        return connection.db;
      },
      migrations: bundledMigrations,
      expectedJournalMode: 'wal',
      clock,
    });
  } finally {
    await Promise.all(opened.map((connection) => connection.close().catch(() => undefined)));
  }
}
