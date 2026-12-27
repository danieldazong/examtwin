import { describe, expect, it } from '@jest/globals';

import { loadActiveField } from '@/config/activeField';
import type { AppDatabase } from '@/data/db/database';
import { bundledMigrations } from '@/data/db/migrations';
import {
  DIAGNOSTIC_CHECK_IDS,
  EXPECTED_TABLES,
  runDiagnostics,
  type DiagnosticsDeps,
} from '@/data/diagnostics';

import { NOW } from './fixtures';
import { createTestDatabase, createTestDatabaseAt, rows, type TestDatabase } from './testDb';

function deps(test: TestDatabase, extra: Partial<DiagnosticsDeps> = {}): DiagnosticsDeps {
  return {
    loadField: () => loadActiveField(),
    openDatabase: () => Promise.resolve(test.db),
    migrations: bundledMigrations,
    expectedJournalMode: 'wal',
    clock: () => NOW,
    ...extra,
  };
}

function byId<T extends { id: string }>(results: readonly T[]): Partial<Record<string, T>> {
  return Object.fromEntries(results.map((r) => [r.id, r]));
}

describe('runDiagnostics (sql.js, real migrations)', () => {
  it('reports PASS for every check on a healthy database', async () => {
    const test = await createTestDatabase();
    const results = await runDiagnostics(deps(test));
    expect(results.map((r) => r.id)).toEqual([...DIAGNOSTIC_CHECK_IDS]);
    expect(results.filter((r) => !r.passed)).toEqual([]);
    const found = byId(results);
    expect(found.config).toMatchObject({ detail: 'pharmacy: ptce' });
    expect(found.migrations).toMatchObject({
      detail: bundledMigrations.journal.entries.map((e) => e.tag).join(', '),
    });
    expect(found.foreign_keys).toMatchObject({ detail: '1' });
    expect(found.tables).toMatchObject({ detail: String(EXPECTED_TABLES.length) });
    expect(found.round_trip).toMatchObject({ detail: 'ptce' });
    expect(found.json).toMatchObject({ passed: true, reason: 'ok' });
    expect(found.json?.detail).toMatch(/^SQLite \d+\.\d+\.\d+$/);
  });

  it('expects every schema table', () => {
    expect(EXPECTED_TABLES).toEqual([
      '__drizzle_migrations',
      'attempts',
      'content_versions',
      'exam_form_items',
      'exam_forms',
      'flashcard_reviews',
      'flashcards',
      'outbox',
      'personal_cards',
      'practice_answers',
      'questions',
      'sync_account',
      'sync_downloads',
      'sync_profile',
      'user_exams',
    ]);
  });

  it('reports FAIL with the name of a missing table', async () => {
    const test = await createTestDatabase();
    test.raw.run('DROP TABLE outbox');
    const found = byId(await runDiagnostics(deps(test)));
    expect(found.tables).toEqual({
      id: 'tables',
      passed: false,
      reason: 'tables_missing',
      detail: 'outbox',
    });
  });

  it('reports FAIL with the tags of migrations not applied', async () => {
    const test = await createTestDatabaseAt(1);
    const found = byId(await runDiagnostics(deps(test)));
    expect(found.migrations).toMatchObject({
      passed: false,
      reason: 'migrations_missing',
      detail:
        '0001_outbox_dedupe, 0002_current_position, 0003_attempt_result, 0004_practice_answers, 0005_flashcards, 0006_sync_revisions, 0007_failed_rounds, 0008_downloads, 0009_retention_and_deletion, 0010_owner_kind, 0011_owner_project, 0012_merge_mark',
    });
  });

  it('reports FAIL when foreign keys are off or the journal mode is not the expected one', async () => {
    const test = await createTestDatabase();
    test.raw.run('PRAGMA foreign_keys = OFF');
    test.raw.run('PRAGMA journal_mode = DELETE');
    const found = byId(await runDiagnostics(deps(test)));
    expect(found.foreign_keys).toMatchObject({
      passed: false,
      reason: 'unexpected_value',
      detail: '0',
    });
    expect(found.journal_mode).toMatchObject({
      passed: false,
      reason: 'unexpected_value',
      detail: 'delete',
    });
  });

  it('restores the previous current exam and every user_exams row exactly', async () => {
    const test = await createTestDatabase();
    test.raw.run(`INSERT INTO user_exams VALUES ('other', 1, '2027-01-02', 5, 6)`);
    test.raw.run(`INSERT INTO user_exams VALUES ('ptce', 0, '2027-03-04', 7, 8)`);
    const before = rows(test.raw, 'SELECT * FROM user_exams ORDER BY exam_id');
    const found = byId(await runDiagnostics(deps(test)));
    expect(found.round_trip).toMatchObject({ passed: true });
    expect(rows(test.raw, 'SELECT * FROM user_exams ORDER BY exam_id')).toEqual(before);
  });

  it('leaves no user_exams row behind when there was none', async () => {
    const test = await createTestDatabase();
    await runDiagnostics(deps(test));
    expect(rows(test.raw, 'SELECT COUNT(*) AS n FROM user_exams')).toEqual([{ n: 0 }]);
  });

  it('reports a failed write without leaving a change behind', async () => {
    const test = await createTestDatabase();
    const found = byId(await runDiagnostics(deps(test, { clock: () => -1 })));
    expect(found.round_trip).toMatchObject({ passed: false, reason: 'write_failed' });
    expect(rows(test.raw, 'SELECT COUNT(*) AS n FROM user_exams')).toEqual([{ n: 0 }]);
  });

  it('reports an invalid config and skips the round trip', async () => {
    const test = await createTestDatabase();
    const loadField = () => {
      throw new Error('bad config');
    };
    const found = byId(await runDiagnostics(deps(test, { loadField })));
    expect(found.config).toEqual({
      id: 'config',
      passed: false,
      reason: 'config_invalid',
      detail: null,
    });
    expect(found.round_trip).toMatchObject({ passed: false, reason: 'skipped' });
    expect(found.tables).toMatchObject({ passed: true });
  });

  it('reports a database that cannot be opened, skipping the database checks', async () => {
    const test = await createTestDatabase();
    const openDatabase = () => Promise.reject(new Error('disk I/O error: secret path'));
    const results = await runDiagnostics(deps(test, { openDatabase }));
    expect(results.map((r) => [r.id, r.passed, r.reason])).toEqual([
      ['config', true, 'ok'],
      ['database', false, 'open_failed'],
      ['migrations', false, 'skipped'],
      ['foreign_keys', false, 'skipped'],
      ['journal_mode', false, 'skipped'],
      ['tables', false, 'skipped'],
      ['json', false, 'skipped'],
      ['round_trip', false, 'skipped'],
    ]);
    expect(JSON.stringify(results)).not.toContain('secret path');
  });
});

/** The text of a Drizzle `sql` query: its string chunks joined (parameters left out). */
function queryText(query: unknown): string {
  const chunks = (query as { queryChunks?: readonly unknown[] }).queryChunks ?? [];
  return chunks
    .map((chunk) => {
      const value = (chunk as { value?: unknown }).value;
      return Array.isArray(value) ? value.join('') : '';
    })
    .join('');
}

/** The test database with one query kind replaced: as a phone whose SQLite lacks it would behave. */
function withQuery(
  test: TestDatabase,
  method: 'get' | 'all',
  match: string,
  answer: () => unknown,
): AppDatabase {
  return new Proxy(test.db, {
    get(target, key, receiver) {
      const original = Reflect.get(target, key, receiver) as unknown;
      if (key !== method || typeof original !== 'function') return original;
      return (query: unknown) =>
        queryText(query).includes(match)
          ? answer()
          : (original as (q: unknown) => unknown).call(target, query);
    },
  });
}

describe('the JSON check (PROMPT 018, step 2)', () => {
  it('passes with the SQLite version on a database with JSON support', async () => {
    const test = await createTestDatabase();
    const found = byId(await runDiagnostics(deps(test)));
    const version = rows(test.raw, 'SELECT sqlite_version() AS v')[0]?.v;
    expect(found.json).toEqual({
      id: 'json',
      passed: true,
      reason: 'ok',
      detail: `SQLite ${String(version)}`,
    });
  });

  it('fails, still showing the SQLite version, when json_each does not exist', async () => {
    const test = await createTestDatabase();
    const db = withQuery(test, 'all', 'json_each', () => {
      throw new Error('no such table: json_each');
    });
    const found = byId(
      await runDiagnostics(deps(test, { openDatabase: () => Promise.resolve(db) })),
    );
    expect(found.json).toMatchObject({ passed: false, reason: 'query_failed' });
    expect(found.json?.detail).toMatch(/^SQLite \d+\.\d+\.\d+$/);
    expect(found.tables).toMatchObject({ passed: true });
    expect(found.round_trip).toMatchObject({ passed: true });
  });

  it('fails with what it read when json_each returns the wrong values', async () => {
    const test = await createTestDatabase();
    const db = withQuery(test, 'all', 'json_each', () => [{ value: 1 }, { value: 3 }]);
    const found = byId(
      await runDiagnostics(deps(test, { openDatabase: () => Promise.resolve(db) })),
    );
    expect(found.json).toMatchObject({ passed: false, reason: 'unexpected_value' });
    expect(found.json?.detail).toMatch(/^1, 3 \(SQLite \d+\.\d+\.\d+\)$/);
  });

  it('fails without a version when even sqlite_version() cannot be read', async () => {
    const test = await createTestDatabase();
    const db = withQuery(test, 'all', 'sqlite_version', () => {
      throw new Error('query failed');
    });
    const found = byId(
      await runDiagnostics(deps(test, { openDatabase: () => Promise.resolve(db) })),
    );
    expect(found.json).toEqual({ id: 'json', passed: false, reason: 'query_failed', detail: null });
  });
});
