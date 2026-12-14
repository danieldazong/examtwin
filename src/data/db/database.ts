import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';

import type * as schema from './schema';

export type Schema = typeof schema;

/**
 * The database every repository takes as a parameter: Drizzle's synchronous SQLite base type, so
 * the same code runs on expo-sqlite (phone) and sql.js (Jest). The run-result type differs between
 * the two drivers and is never read, so it is left unknown.
 */
export type AppDatabase = BaseSQLiteDatabase<'sync', unknown, Schema>;
