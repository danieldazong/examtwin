import { drizzle } from 'drizzle-orm/expo-sqlite';
import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import { drizzle as drizzleSqlJs } from 'drizzle-orm/sql-js';
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';

import type { AppDatabase } from '@/data/db/database';
import { bundledMigrations } from '@/data/db/migrations';
import * as schema from '@/data/db/schema';

let sqlJs: Promise<SqlJsStatic> | null = null;

/** Loads sql.js (pure JavaScript and WebAssembly SQLite, no native build) once per test file. */
function loadSqlJs(): Promise<SqlJsStatic> {
  sqlJs ??= initSqlJs();
  return sqlJs;
}

/** The type the device migrator expects. Only used for the narrow cast below. */
type ExpoDatabase = ReturnType<typeof drizzle<typeof schema>>;

export interface TestDatabase {
  readonly db: AppDatabase;
  /** The raw sql.js database, for checks and for corrupting rows on purpose. */
  readonly raw: Database;
}

/**
 * A fresh in-memory database with foreign keys on and the real generated migrations applied
 * through the same migrate() function the phone uses (D19).
 */
export async function createTestDatabase(): Promise<TestDatabase> {
  const SQL = await loadSqlJs();
  const raw = new SQL.Database();
  raw.run('PRAGMA foreign_keys = ON;');
  const db = drizzleSqlJs(raw, { schema });
  // The expo migrator only calls db.dialect.migrate(...) on a synchronous Drizzle database, which
  // the sql.js database is; its declared parameter type names the expo class, hence the cast.
  await migrate(db as unknown as ExpoDatabase, bundledMigrations);
  return { db, raw };
}

/** Runs a read-only query on the raw database and returns rows as objects. */
export function rows(
  raw: Database,
  query: string,
  params: (string | number)[] = [],
): Record<string, unknown>[] {
  const statement = raw.prepare(query);
  try {
    statement.bind(params);
    const result: Record<string, unknown>[] = [];
    while (statement.step()) result.push(statement.getAsObject());
    return result;
  } finally {
    statement.free();
  }
}
