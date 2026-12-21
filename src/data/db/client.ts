import { drizzle } from 'drizzle-orm/expo-sqlite';
import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import { deleteDatabaseAsync, openDatabaseSync } from 'expo-sqlite';

import type { AppDatabase } from './database';
import { bundledMigrations } from './migrations';
import * as schema from './schema';

/** File name of the on-device database. */
export const DATABASE_NAME = 'examtwin.db';

/** An open database and the way to close it (needed before the file can be deleted). */
export interface DatabaseConnection {
  readonly db: AppDatabase;
  close(): Promise<void>;
}

/**
 * Opens the on-device database, turns on WAL mode and foreign keys, and applies any migrations not
 * yet applied. If a migration fails the connection is closed again before the error is thrown.
 * Only src/data may call this (D20).
 *
 * expo-sqlite gives every caller that opens the same file the SAME connection, so a statement left
 * unfinished by one stops the others from saving. `shared: false` opens a separate connection.
 */
export async function openAppDatabaseConnection(
  name: string = DATABASE_NAME,
  { shared = true }: { readonly shared?: boolean } = {},
): Promise<DatabaseConnection> {
  const expo = openDatabaseSync(name, { useNewConnection: !shared });
  const close = () => expo.closeAsync();
  try {
    expo.execSync('PRAGMA journal_mode = WAL;');
    expo.execSync('PRAGMA foreign_keys = ON;');
    const db = drizzle(expo, { schema });
    await migrate(db, bundledMigrations);
    return { db, close };
  } catch (error) {
    await close().catch(() => undefined);
    throw error;
  }
}

/** Opens the on-device database (see openAppDatabaseConnection) when it never needs closing. */
export async function openAppDatabase(name: string = DATABASE_NAME): Promise<AppDatabase> {
  return (await openAppDatabaseConnection(name)).db;
}

/** Deletes the database file. Every connection to it must be closed first. */
export function deleteAppDatabase(name: string = DATABASE_NAME): Promise<void> {
  return deleteDatabaseAsync(name);
}
