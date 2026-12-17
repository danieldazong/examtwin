import { describe, expect, it } from '@jest/globals';

import devForm from '@exams/ptce/dev/dev-form-1.json';
import devQuestions from '@exams/ptce/dev/dev-questions.json';
import { bundledMigrations } from '@/data/db/migrations';
import { createDevContentService } from '@/data/devContent';
import type { AccessPolicy } from '@/data/services/accessPolicy';
import { createExamSessionService } from '@/data/services/examSessionService';
import { createUserExamRepository } from '@/data/repositories/userExamRepository';

import { getExamConfig, NOW, sequentialUuids } from './fixtures';
import { applyMigrations, createTestDatabase, createTestDatabaseAt, rows } from './testDb';

/*
 * Migration data safety (PROMPT 012.2): a database as a phone on migration 0001 holds it, with real
 * data, is upgraded to the latest migration. Every row and value must still be there, and no table
 * may be dropped or recreated: each table must keep its storage page (rootpage), its schema text
 * (except the one added column) and its row ids. A self-check below proves these checks notice
 * a recreated table even when its data was copied back.
 */

type Raw = Parameters<typeof rows>[0];
const MINUTE = 60_000;
const VERSION_0001 = 2; // migrations 0000 and 0001
const REAL_BUNDLE = { ptce: { questions: devQuestions, forms: [devForm] } };
const allowAll: AccessPolicy = {
  canStartForm: () => ({ allowed: true }),
  canAccessSimulation: () => ({ allowed: true }),
};

function tables(raw: Raw): string[] {
  return rows(
    raw,
    `SELECT name FROM sqlite_master WHERE type = 'table'
       AND name NOT LIKE 'sqlite_%' AND name <> '__drizzle_migrations' ORDER BY name`,
  ).map((row) => String(row.name));
}

const columnsOf = (raw: Raw, table: string) =>
  rows(raw, `SELECT name FROM pragma_table_info('${table}') ORDER BY cid`).map((r) =>
    String(r.name),
  );

/** Every row of every table (with its rowid), as the given columns. */
function contents(raw: Raw, columnsByTable: Record<string, string[]>) {
  const result: Record<string, Record<string, unknown>[]> = {};
  for (const [table, columns] of Object.entries(columnsByTable)) {
    const list = ['rowid AS _rowid', ...columns.map((c) => `"${c}"`)].join(', ');
    result[table] = rows(raw, `SELECT ${list} FROM "${table}" ORDER BY rowid`);
  }
  return result;
}

/** Where and how each table is stored: a dropped or recreated table changes these. */
function structure(raw: Raw) {
  return Object.fromEntries(
    rows(
      raw,
      `SELECT name, rootpage, sql FROM sqlite_master WHERE type IN ('table', 'index')
         AND name NOT LIKE 'sqlite_%' ORDER BY name`,
    ).map((row) => [String(row.name), { rootpage: row.rootpage, sql: row.sql }]),
  );
}

/** A database on migration 0001 holding real data made by the real services. */
async function phoneOnVersion0001() {
  const old = await createTestDatabaseAt(VERSION_0001);
  expect(columnsOf(old.raw, 'attempts')).not.toContain('current_position');

  // Development content, loaded into the old database by the real loader (content tables are the
  // same in 0001 and today).
  const loaded = createDevContentService({
    db: old.db,
    clock: () => NOW,
    getExamConfig,
    isDev: true,
    bundle: REAL_BUNDLE,
  }).load();
  expect(loaded).toEqual({ questionCount: 90, formCount: 1 });

  // Attempts and their outbox entries, made by today's session service on a scratch database
  // (today's attempt insert names current_position), then copied with the 0001 columns.
  const scratch = await createTestDatabase();
  createDevContentService({
    db: scratch.db,
    clock: () => NOW,
    getExamConfig,
    isDev: true,
    bundle: REAL_BUNDLE,
  }).load();
  const clock = { now: NOW };
  const sessions = createExamSessionService({
    db: scratch.db,
    clock: () => clock.now,
    newId: sequentialUuids(),
    getExamConfig,
    accessPolicy: allowAll,
  });
  const first = sessions.startSimulation('ptce', 1);
  if (!first.ok) throw new Error(first.error.code);
  clock.now += MINUTE;
  expect(sessions.answer(first.attemptId, 1, 2).ok).toBe(true);
  expect(sessions.answer(first.attemptId, 2, 0).ok).toBe(true);
  expect(sessions.submit(first.attemptId).ok).toBe(true);

  clock.now += MINUTE;
  const second = sessions.startSimulation('ptce', 1);
  if (!second.ok) throw new Error(second.error.code);
  clock.now += MINUTE;
  expect(sessions.answer(second.attemptId, 1, 3).ok).toBe(true);
  expect(sessions.toggleFlag(second.attemptId, 1).ok).toBe(true);
  expect(sessions.toggleFlag(second.attemptId, 5).ok).toBe(true);
  expect(sessions.answer(second.attemptId, 7, 1).ok).toBe(true);

  expect(createUserExamRepository({ db: old.db }).setCurrentExam('ptce', NOW).ok).toBe(true);

  for (const table of ['attempts', 'outbox']) {
    const columns = columnsOf(old.raw, table);
    const list = columns.map((c) => `"${c}"`).join(', ');
    const marks = columns.map(() => '?').join(', ');
    for (const row of rows(scratch.raw, `SELECT ${list} FROM "${table}" ORDER BY rowid`)) {
      old.raw.run(
        `INSERT INTO "${table}" (${list}) VALUES (${marks})`,
        Object.values(row) as (string | number | null)[],
      );
    }
  }
  return { ...old, inProgressId: second.attemptId, submittedId: first.attemptId };
}

describe('migration data safety: 0001 to latest with real data (PROMPT 012.2)', () => {
  it('starts from real data: dev content, a submitted and an in-progress attempt, outbox', async () => {
    const { raw } = await phoneOnVersion0001();
    expect(rows(raw, 'SELECT status FROM attempts ORDER BY rowid')).toEqual([
      { status: 'submitted' },
      { status: 'in_progress' },
    ]);
    expect(Number(rows(raw, 'SELECT COUNT(*) AS n FROM outbox')[0]!.n)).toBeGreaterThanOrEqual(2);
    expect(Number(rows(raw, 'SELECT COUNT(*) AS n FROM questions')[0]!.n)).toBe(90);
    expect(rows(raw, 'SELECT COUNT(*) AS n FROM __drizzle_migrations')).toEqual([{ n: 2 }]);
  });

  it('keeps every row and value, and drops or recreates no table', async () => {
    const { db, raw } = await phoneOnVersion0001();
    const oldColumns = Object.fromEntries(tables(raw).map((t) => [t, columnsOf(raw, t)]));
    const before = contents(raw, oldColumns);
    const beforeStructure = structure(raw);

    await applyMigrations(db, bundledMigrations);

    // Same tables, same rows (rowids too), same values in every old column.
    expect(tables(raw)).toEqual(Object.keys(oldColumns));
    expect(contents(raw, oldColumns)).toEqual(before);

    // Not dropped or recreated: same storage page and schema text; one added column
    // (ALTER TABLE ... ADD COLUMN) is the only allowed change.
    const after = structure(raw);
    for (const [name, was] of Object.entries(beforeStructure)) {
      expect({ name, rootpage: after[name]?.rootpage }).toEqual({ name, rootpage: was.rootpage });
      const sql = String(after[name]?.sql);
      const old = String(was.sql);
      if (name === 'attempts') {
        // SQLite writes ", `current_position` integer" right after the last column definition.
        expect(sql).not.toBe(old);
        expect(sql.replace(/, [`"]?current_position[`"]? integer(?=,)/, '')).toBe(old);
      } else {
        expect({ name, sql }).toEqual({ name, sql: old });
      }
    }

    // The new column is null for the old attempts (the screen opens them on question 1).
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

  it('reopens the old in-progress attempt with its answers and flags after the upgrade', async () => {
    const { db, inProgressId, submittedId } = await phoneOnVersion0001();
    await applyMigrations(db, bundledMigrations);
    const sessions = createExamSessionService({
      db,
      clock: () => NOW + 4 * MINUTE,
      newId: sequentialUuids(),
      getExamConfig,
      accessPolicy: allowAll,
    });
    const opened = sessions.openSimulation(inProgressId);
    if (!opened.ok) throw new Error(opened.error.code);
    expect(opened.currentPosition).toBe(1);
    expect(opened.session.answers[0]).toMatchObject({ selectedIndex: 3, flagged: true });
    expect(opened.session.answers[4]).toMatchObject({ selectedIndex: null, flagged: true });
    expect(opened.session.answers[6]).toMatchObject({ selectedIndex: 1, flagged: false });
    const result = sessions.getResult(submittedId);
    expect(result.ok).toBe(true);
  });

  it('self-check: these checks notice a recreated table, even with its data copied back', async () => {
    const { raw } = await phoneOnVersion0001();
    const oldColumns = Object.fromEntries(tables(raw).map((t) => [t, columnsOf(raw, t)]));
    const before = contents(raw, oldColumns);
    const beforeStructure = structure(raw);
    // What a careless migration might do: rebuild the table and copy the rows over.
    const createSql = String(beforeStructure.user_exams!.sql);
    raw.run('PRAGMA foreign_keys = OFF;');
    raw.run('CREATE TABLE user_exams_copy AS SELECT * FROM user_exams;');
    raw.run('DROP TABLE user_exams;');
    raw.run('CREATE TABLE other_padding (x integer);');
    raw.run(createSql);
    raw.run('INSERT INTO user_exams SELECT * FROM user_exams_copy;');
    raw.run('DROP TABLE user_exams_copy;');
    raw.run('DROP TABLE other_padding;');
    raw.run('PRAGMA foreign_keys = ON;');
    // The values survived, so a value-only check would pass...
    expect(rows(raw, 'SELECT * FROM user_exams')).toEqual(
      before.user_exams!.map(({ _rowid, ...row }) => {
        void _rowid;
        return row;
      }),
    );
    // ...but the storage page shows the table was recreated.
    expect(structure(raw).user_exams!.rootpage).not.toBe(beforeStructure.user_exams!.rootpage);
  });
});
