import { drizzle } from 'drizzle-orm/expo-sqlite';
import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import { openDatabaseSync } from 'expo-sqlite';

import type { AppDatabase } from './database';
import { bundledMigrations } from './migrations';
import * as schema from './schema';

/** File name of the on-device database. */
export const DATABASE_NAME = 'examtwin.db';

/**
 * Opens the on-device database, turns on WAL mode and foreign keys, and applies any migrations not
 * yet applied. Only src/data may call this (D20).
 */
export async function openAppDatabase(name: string = DATABASE_NAME): Promise<AppDatabase> {
  const expo = openDatabaseSync(name);
  expo.execSync('PRAGMA journal_mode = WAL;');
  expo.execSync('PRAGMA foreign_keys = ON;');
  const db = drizzle(expo, { schema });
  await migrate(db, bundledMigrations);
  return db;
}
