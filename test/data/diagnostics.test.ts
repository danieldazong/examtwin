import { describe, expect, it } from '@jest/globals';

import { loadActiveField } from '@/config/activeField';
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

function byId(results: readonly { id: string }[]) {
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
        '0001_outbox_dedupe, 0002_current_position, 0003_attempt_result, 0004_practice_answers, 0005_flashcards',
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
      ['round_trip', false, 'skipped'],
    ]);
    expect(JSON.stringify(results)).not.toContain('secret path');
  });
});
