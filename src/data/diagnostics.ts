import { getTableName, is, sql } from 'drizzle-orm';
import { SQLiteTable } from 'drizzle-orm/sqlite-core';

import type { LoadedFieldConfig } from '@/config/activeField';
import { log } from '@/lib/log';

import { databaseErrorText } from './databaseErrorText';
import type { AppDatabase } from './db/database';
import type { BundledMigrations } from './db/migrations';
import * as schema from './db/schema';
import { userExams } from './db/schema';
import { createUserExamRepository } from './repositories/userExamRepository';
import type { Clock } from './repositories/shared';

/*
 * Developer-only checks that prove the local database works on a real phone (PROMPT 008). They
 * read ids, table names, migration tags and PRAGMA values only: never question text.
 *
 * Read rows with db.all(...), never with db.get(sql`...`): get leaves its statement unfinished, and an
 * unfinished "PRAGMA journal_mode" blocks every later save on the connection (PROMPT 020.1, ESLint).
 */

export const DIAGNOSTIC_CHECK_IDS = [
  'config',
  'database',
  'migrations',
  'foreign_keys',
  'journal_mode',
  'tables',
  'json',
  'round_trip',
] as const;

export type DiagnosticCheckId = (typeof DIAGNOSTIC_CHECK_IDS)[number];

export type DiagnosticReason =
  | 'ok'
  | 'config_invalid'
  | 'no_exams'
  | 'open_failed'
  | 'skipped'
  | 'query_failed'
  | 'migrations_missing'
  | 'unexpected_value'
  | 'tables_missing'
  | 'write_failed'
  | 'read_mismatch'
  | 'restore_failed';

export interface DiagnosticResult {
  readonly id: DiagnosticCheckId;
  readonly passed: boolean;
  /** Machine code; the screen turns it into text from src/strings. */
  readonly reason: DiagnosticReason;
  /** Short data for the reader: ids, tags, table names or a PRAGMA value. Never prose. */
  readonly detail: string | null;
  /** What the database said, masked and cut short. Only in development builds. */
  readonly error?: string;
}

/** A result on its way out, with the caught error it came from. */
interface CheckOutcome extends DiagnosticResult {
  readonly cause?: unknown;
}

export interface DiagnosticsDeps {
  /** Loads and validates the active field and its exams (throws on invalid config). */
  readonly loadField: () => LoadedFieldConfig;
  /** Opens the database with migrations applied. */
  readonly openDatabase: () => Promise<AppDatabase>;
  /** The migrations the app ships, to compare with what the database has applied. */
  readonly migrations: BundledMigrations;
  /** "wal" on the phone. In-memory test databases cannot use WAL and report "memory". */
  readonly expectedJournalMode: string;
  readonly clock: Clock;
  /** True in development builds: failed checks also carry, and log, the database's own message. */
  readonly showErrors?: boolean;
}

/** Every table the schema defines, plus Drizzle's migration log. */
export const EXPECTED_TABLES: readonly string[] = [
  '__drizzle_migrations',
  ...Object.values(schema as Record<string, unknown>)
    .filter((value): value is SQLiteTable => is(value, SQLiteTable))
    .map((table) => getTableName(table)),
].sort();

function result(
  id: DiagnosticCheckId,
  passed: boolean,
  reason: DiagnosticReason,
  detail: string | null = null,
): DiagnosticResult {
  return { id, passed, reason, detail };
}

/** A failed check and the error that made it fail. */
function failedBy(
  cause: unknown,
  id: DiagnosticCheckId,
  reason: DiagnosticReason,
  detail: string | null = null,
): CheckOutcome {
  return { ...result(id, false, reason, detail), cause };
}

function checkConfig(deps: DiagnosticsDeps): { result: DiagnosticResult; examId: string | null } {
  try {
    const loaded = deps.loadField();
    const first = loaded.exams[0];
    if (first === undefined) {
      return { result: result('config', false, 'no_exams', loaded.field.id), examId: null };
    }
    const detail = `${loaded.field.id}: ${loaded.exams.map((exam) => exam.id).join(', ')}`;
    return { result: result('config', true, 'ok', detail), examId: first.id };
  } catch {
    // The error lists config problems; they are for the console, not this screen.
    return { result: result('config', false, 'config_invalid'), examId: null };
  }
}

function checkMigrations(db: AppDatabase, migrations: BundledMigrations): CheckOutcome {
  try {
    // The expo migrator records each migration's journal time ("when") as created_at.
    const applied = new Set(
      db
        .all<{ created_at: unknown }>(sql`SELECT created_at FROM __drizzle_migrations`)
        .map((row) => Number(row.created_at)),
    );
    const entries = migrations.journal.entries;
    const missing = entries.filter((entry) => !applied.has(entry.when)).map((entry) => entry.tag);
    if (missing.length > 0)
      return result('migrations', false, 'migrations_missing', missing.join(', '));
    return result('migrations', true, 'ok', entries.map((entry) => entry.tag).join(', '));
  } catch (error) {
    return failedBy(error, 'migrations', 'query_failed');
  }
}

function checkPragma(
  db: AppDatabase,
  id: 'foreign_keys' | 'journal_mode',
  expected: string,
): CheckOutcome {
  try {
    const [row] =
      id === 'foreign_keys'
        ? db.all<Record<string, unknown>>(sql`PRAGMA foreign_keys`)
        : db.all<Record<string, unknown>>(sql`PRAGMA journal_mode`);
    const value = String(row?.[id] ?? '').toLowerCase();
    return value === expected.toLowerCase()
      ? result(id, true, 'ok', value)
      : result(id, false, 'unexpected_value', value);
  } catch (error) {
    return failedBy(error, id, 'query_failed');
  }
}

function checkTables(db: AppDatabase): CheckOutcome {
  try {
    const present = new Set(
      db
        .all<{ name: unknown }>(sql`SELECT name FROM sqlite_master WHERE type = 'table'`)
        .map((row) => String(row.name)),
    );
    const missing = EXPECTED_TABLES.filter((table) => !present.has(table));
    return missing.length === 0
      ? result('tables', true, 'ok', `${EXPECTED_TABLES.length}`)
      : result('tables', false, 'tables_missing', missing.join(', '));
  } catch (error) {
    return failedBy(error, 'tables', 'query_failed');
  }
}

/** The JSON array the JSON check expands; its values, in order, are the expected result. */
const JSON_CHECK_VALUES = [1, 2, 3] as const;

/**
 * PROMPT 018 (step 2): Progress reads unscored positions with SQLite's JSON functions
 * (`json_each`, PROMPT 017). This runs a small `json_each` query on the phone's own SQLite and
 * reports the SQLite version, so a phone without JSON support shows FAIL here first.
 */
function checkJson(db: AppDatabase): CheckOutcome {
  let version: string;
  try {
    const [row] = db.all<{ version: unknown }>(sql`SELECT sqlite_version() AS version`);
    version = `SQLite ${String(row?.version ?? '')}`;
  } catch (error) {
    return failedBy(error, 'json', 'query_failed');
  }
  try {
    const values = db
      .all<{ value: unknown }>(
        sql`SELECT value FROM json_each(${JSON.stringify(JSON_CHECK_VALUES)}) ORDER BY key`,
      )
      .map((row) => Number(row.value));
    return sameRows(values, JSON_CHECK_VALUES)
      ? result('json', true, 'ok', version)
      : result('json', false, 'unexpected_value', `${values.join(', ')} (${version})`);
  } catch (error) {
    return failedBy(error, 'json', 'query_failed', version);
  }
}

function sameRows(a: readonly unknown[], b: readonly unknown[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The same database, telling `onError` about transactions that fail: repositories hide the error. */
function watchTransactions(db: AppDatabase, onError: (error: unknown) => void): AppDatabase {
  const watched = Object.create(db) as AppDatabase;
  watched.transaction = (work, config) => {
    try {
      return db.transaction(work, config);
    } catch (error) {
      onError(error);
      throw error;
    }
  };
  return watched;
}

/**
 * Writes the active exam as the current exam through the repository, reads it back, then puts the
 * user_exams table back exactly as it was (rows, current flag and times).
 */
function checkRoundTrip(db: AppDatabase, examId: string, now: number): CheckOutcome {
  let writeError: unknown = null;
  const repo = createUserExamRepository({
    db: watchTransactions(db, (error) => {
      writeError = error;
    }),
  });
  let before: (typeof userExams.$inferSelect)[];
  try {
    before = db.select().from(userExams).orderBy(userExams.examId).all();
  } catch (error) {
    return failedBy(error, 'round_trip', 'query_failed');
  }
  const wrote = repo.setCurrentExam(examId, now);
  const read = wrote.ok ? repo.getCurrentExam() : null;
  let outcome: CheckOutcome;
  if (!wrote.ok) outcome = failedBy(writeError, 'round_trip', 'write_failed', examId);
  else if (read === null || !read.ok || read.exam?.examId !== examId) {
    outcome = result('round_trip', false, 'read_mismatch', examId);
  } else outcome = result('round_trip', true, 'ok', examId);

  try {
    db.transaction((tx) => {
      tx.delete(userExams).run();
      if (before.length > 0) tx.insert(userExams).values(before).run();
    });
    const after = db.select().from(userExams).orderBy(userExams.examId).all();
    if (!sameRows(after, before)) return result('round_trip', false, 'restore_failed', examId);
  } catch (error) {
    return failedBy(error, 'round_trip', 'restore_failed', examId);
  }
  return outcome;
}

const DATABASE_CHECKS: readonly DiagnosticCheckId[] = [
  'migrations',
  'foreign_keys',
  'journal_mode',
  'tables',
  'json',
  'round_trip',
];

/** Drops the caught errors; in development builds their text stays, and goes to the log. */
function finish(outcomes: readonly CheckOutcome[], showErrors: boolean): DiagnosticResult[] {
  return outcomes.map(({ cause, ...rest }) => {
    if (cause === undefined || !showErrors) return rest;
    const error = databaseErrorText(cause);
    log.warn(`[diagnostics] ${rest.id} (${rest.reason}): ${error}`);
    return { ...rest, error };
  });
}

/** Runs every check in order. Never throws: a check that cannot run is reported as FAIL. */
export async function runDiagnostics(deps: DiagnosticsDeps): Promise<readonly DiagnosticResult[]> {
  return finish(await runChecks(deps), deps.showErrors === true);
}

async function runChecks(deps: DiagnosticsDeps): Promise<readonly CheckOutcome[]> {
  const config = checkConfig(deps);
  let db: AppDatabase;
  try {
    db = await deps.openDatabase();
  } catch (error) {
    return [
      config.result,
      failedBy(error, 'database', 'open_failed'),
      ...DATABASE_CHECKS.map((id) => result(id, false, 'skipped')),
    ];
  }
  return [
    config.result,
    result('database', true, 'ok'),
    checkMigrations(db, deps.migrations),
    checkPragma(db, 'foreign_keys', '1'),
    checkPragma(db, 'journal_mode', deps.expectedJournalMode),
    checkTables(db),
    checkJson(db),
    config.examId === null
      ? result('round_trip', false, 'skipped')
      : checkRoundTrip(db, config.examId, deps.clock()),
  ];
}
