import type { DiagnosticCheckId, DiagnosticReason } from '@/data/diagnostics';

/** Text for developer-only screens. Never shown in a production build. */
export const devStrings = {
  diagnosticsLink: 'Diagnostics',
  diagnosticsTitle: 'Diagnostics',
  diagnosticsIntro: 'Developer checks for the local database. Hidden in production builds.',
  running: 'Running checks…',
  couldNotRun: 'The checks could not run.',
  pass: 'PASS',
  fail: 'FAIL',
  allPassed: 'All checks passed.',
  someFailed: (count: number) => (count === 1 ? '1 check failed.' : `${count} checks failed.`),
  runAgain: 'Run again',
  checks: {
    config: 'Active field and exams loaded',
    database: 'Database opened',
    migrations: 'Migrations applied',
    foreign_keys: 'PRAGMA foreign_keys = 1',
    journal_mode: 'PRAGMA journal_mode = wal',
    tables: 'Expected tables present',
    round_trip: 'Write and read round trip',
  } satisfies Record<DiagnosticCheckId, string>,
  reasons: {
    ok: 'OK',
    config_invalid: 'The field or exam config is missing or invalid. See the Metro console.',
    no_exams: 'The active field lists no exams.',
    open_failed: 'The database could not be opened or migrated.',
    skipped: 'Not run because an earlier check failed.',
    query_failed: 'The database query failed.',
    migrations_missing: 'These migrations are not applied:',
    unexpected_value: 'Unexpected value:',
    tables_missing: 'These tables are missing:',
    write_failed: 'Saving the current exam failed for:',
    read_mismatch: 'Reading the current exam back did not match:',
    restore_failed: 'The previous exam setting could not be restored for:',
  } satisfies Record<DiagnosticReason, string>,
} as const;
