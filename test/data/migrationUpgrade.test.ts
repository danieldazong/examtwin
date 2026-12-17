import { describe, expect, it } from '@jest/globals';

import { bundledMigrations } from '@/data/db/migrations';
import { createAttemptRepository } from '@/data/repositories/attemptRepository';
import { selectAnswer, startSession, submit } from '@/engine';

import { fakeExamConfig } from '../fixtures/fakeExam.config';
import { sessionOf } from '../helpers/examBuilders';
import { contentRepo, fakeBank, NOW, sequentialUuids } from './fixtures';
import { applyMigrations, createTestDatabaseAt, rows } from './testDb';

const DATA_TABLES = [
  'attempts',
  'content_versions',
  'exam_form_items',
  'exam_forms',
  'questions',
  'user_exams',
];

/** The attempts columns of migration 0000 (0002 adds current_position). */
const OLD_ATTEMPT_COLUMNS =
  'id, exam_id, form_id, mode, status, started_at, ends_at, submitted_at, abandoned_at, ' +
  'score_pct, session_json, schema_version, updated_at';

const OLD_OUTBOX_COLUMNS =
  'id, entity, operation, payload_json, created_at, attempt_count, last_error, status';

type Raw = Parameters<typeof rows>[0];

function snapshot(raw: Raw): Record<string, Record<string, unknown>[]> {
  const result: Record<string, Record<string, unknown>[]> = {};
  for (const table of DATA_TABLES) {
    // Attempts: the columns an app on migration 0000 had (the upgrade adds current_position).
    const columns = table === 'attempts' ? OLD_ATTEMPT_COLUMNS : '*';
    result[table] = rows(raw, `SELECT ${columns} FROM ${table} ORDER BY 1, 2`);
  }
  result.outbox = rows(raw, `SELECT ${OLD_OUTBOX_COLUMNS} FROM outbox ORDER BY id`);
  return result;
}

function insertOutbox(raw: Raw, id: string, status: string, attemptCount: number) {
  raw.run(
    `INSERT INTO outbox (${OLD_OUTBOX_COLUMNS}) VALUES (?, 'attempt', 'snapshot', '{"v":1}', ?, ?, ?, ?)`,
    [id, NOW, attemptCount, attemptCount > 0 ? 'network_error' : null, status],
  );
}

/** A database as an app with only migration 0000 would have left it, holding real data. */
async function databaseOnVersion0000() {
  const test = await createTestDatabaseAt(1);
  const bank = fakeBank();
  expect(contentRepo(test.db).replaceExamContent('fake', bank, 3, 'free').ok).toBe(true);

  // Real attempt rows, made by today's repository on a current database, then copied into the old
  // one with only the columns migration 0000 created (today's insert names current_position too).
  const scratch = await createTestDatabaseAt(bundledMigrations.journal.entries.length);
  expect(contentRepo(scratch.db).replaceExamContent('fake', bank, 3, 'free').ok).toBe(true);
  const form = bank.forms[0]!;
  const questionsById = new Map(bank.questions.map((q) => [q.id, q] as const));
  const repo = createAttemptRepository({ db: scratch.db });
  const nextId = sequentialUuids();
  let session = sessionOf(
    startSession({ form, examConfig: fakeExamConfig, questionsById, now: NOW }),
  );
  session = sessionOf(selectAnswer(session, 1, 2, NOW + 1_000));
  expect(repo.saveSession(session, { id: nextId(), now: NOW + 1_000 }).ok).toBe(true);
  const done = sessionOf(submit(session, NOW + 2_000));
  expect(repo.saveSession(done, { id: nextId(), now: NOW + 2_000, scorePct: 125 }).ok).toBe(true);
  const placeholders = OLD_ATTEMPT_COLUMNS.split(', ')
    .map(() => '?')
    .join(', ');
  for (const row of rows(scratch.raw, `SELECT ${OLD_ATTEMPT_COLUMNS} FROM attempts`)) {
    test.raw.run(
      `INSERT INTO attempts (${OLD_ATTEMPT_COLUMNS}) VALUES (${placeholders})`,
      Object.values(row) as (string | number | null)[],
    );
  }

  test.raw.run(`INSERT INTO user_exams VALUES ('fake', 1, '2027-03-01', ?, ?)`, [NOW, NOW]);
  insertOutbox(test.raw, 'o1', 'pending', 0);
  insertOutbox(test.raw, 'o2', 'sent', 1);
  insertOutbox(test.raw, 'o3', 'failed', 10);
  return test;
}

describe('migrations 0001 and 0002 upgrade (existing data, sql.js, real migrations)', () => {
  it('starts from a database without the new outbox columns', async () => {
    const { raw } = await databaseOnVersion0000();
    const columns = rows(raw, `SELECT name FROM pragma_table_info('outbox')`).map((r) => r.name);
    expect(columns).not.toContain('dedupe_key');
    const attemptColumns = rows(raw, `SELECT name FROM pragma_table_info('attempts')`).map(
      (r) => r.name,
    );
    expect(attemptColumns).not.toContain('current_position');
    expect(rows(raw, 'SELECT COUNT(*) AS n FROM __drizzle_migrations')).toEqual([{ n: 1 }]);
  });

  it('keeps every existing row intact and adds the new columns as null', async () => {
    const { db, raw } = await databaseOnVersion0000();
    const before = snapshot(raw);
    expect(before.attempts).toHaveLength(2);
    expect(before.questions!.length).toBeGreaterThan(0);

    await applyMigrations(db, bundledMigrations);

    expect(snapshot(raw)).toEqual(before);
    expect(
      rows(raw, 'SELECT id, dedupe_key, next_attempt_at, sent_at FROM outbox ORDER BY id'),
    ).toEqual([
      { id: 'o1', dedupe_key: null, next_attempt_at: null, sent_at: null },
      { id: 'o2', dedupe_key: null, next_attempt_at: null, sent_at: null },
      { id: 'o3', dedupe_key: null, next_attempt_at: null, sent_at: null },
    ]);
    // 0002: every existing attempt has no recorded position (it reopens on question 1).
    expect(rows(raw, 'SELECT current_position FROM attempts')).toEqual([
      { current_position: null },
      { current_position: null },
    ]);
    expect(rows(raw, 'SELECT COUNT(*) AS n FROM __drizzle_migrations')).toEqual([
      { n: bundledMigrations.journal.entries.length },
    ]);
    expect(rows(raw, 'PRAGMA foreign_key_check')).toEqual([]);
    expect(rows(raw, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
  });

  it('enforces the pending dedupe rule after the upgrade', async () => {
    const { db, raw } = await databaseOnVersion0000();
    await applyMigrations(db, bundledMigrations);
    raw.run(`UPDATE outbox SET dedupe_key = 'attempt:x' WHERE id IN ('o2', 'o3')`);
    raw.run(`UPDATE outbox SET dedupe_key = 'attempt:x' WHERE id = 'o1'`);
    expect(() =>
      raw.run(
        `INSERT INTO outbox (id, entity, operation, payload_json, created_at, dedupe_key)
         VALUES ('o4', 'attempt', 'snapshot', '{}', 0, 'attempt:x')`,
      ),
    ).toThrow(/UNIQUE/);
  });

  it('keeps the old data readable through the repositories after the upgrade', async () => {
    const { db } = await databaseOnVersion0000();
    await applyMigrations(db, bundledMigrations);
    const repo = createAttemptRepository({ db });
    const listed = repo.listAttempts('fake', { limit: 10 });
    expect(listed.ok && listed.attempts.map((a) => a.status).sort()).toEqual([
      'in_progress',
      'submitted',
    ]);
    const content = contentRepo(db).getContentVersion('fake');
    expect(content.ok && content.version?.bankVersion).toBe(3);
  });
});
