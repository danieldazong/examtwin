import { loadActiveField } from '@/config/activeField';
import { systemClock } from '@/lib/clock';

import { openAppDatabase } from './db/client';
import type { AppDatabase } from './db/database';
import { bundledMigrations } from './db/migrations';
import { runDiagnostics, type DiagnosticResult } from './diagnostics';

let database: Promise<AppDatabase> | null = null;

/** Opens the on-device database once; a failed open is retried on the next call. */
function getDatabase(): Promise<AppDatabase> {
  database ??= openAppDatabase().catch((error: unknown) => {
    database = null;
    throw error;
  });
  return database;
}

/**
 * Runs the diagnostics against the real on-device database (developer builds only). This is the
 * small function the diagnostics screen calls; it never touches Drizzle or expo-sqlite itself.
 */
export function runDeviceDiagnostics(): Promise<readonly DiagnosticResult[]> {
  return runDiagnostics({
    loadField: () => loadActiveField(),
    openDatabase: getDatabase,
    migrations: bundledMigrations,
    expectedJournalMode: 'wal',
    clock: systemClock,
  });
}
