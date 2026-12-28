import { describe, expect, it } from '@jest/globals';

import devFlashcards from '@exams/ptce/dev/dev-flashcards.json';
import devForm from '@exams/ptce/dev/dev-form-1.json';
import devQuestions from '@exams/ptce/dev/dev-questions.json';
import { bundledMigrations } from '@/data/db/migrations';
import { createDevContentService } from '@/data/devContent';
import type { AccessPolicy } from '@/data/services/accessPolicy';
import { createExamSessionService } from '@/data/services/examSessionService';
import { createFlashcardService } from '@/data/services/flashcardService';
import { createPracticeService } from '@/data/services/practiceService';
import { createOutboxRepository } from '@/data/repositories/outboxRepository';
import { createUserExamRepository } from '@/data/repositories/userExamRepository';

import { getExamConfig, NOW, sequentialUuids } from './fixtures';
import { applyMigrations, createTestDatabase, createTestDatabaseAt, rows } from './testDb';

/*
 * Migration data safety (PROMPT 012.2): a database as a phone on migration 0001 holds it, with real
 * data, is upgraded to the latest migration. Every row and value must still be there, and no table
 * may be dropped or recreated: each table must keep its storage page (rootpage), its schema text
 * (except the added columns) and its row ids. A self-check below proves these checks notice
 * a recreated table even when its data was copied back.
 *
 * PROMPT 013 adds migration 0003 (attempts.result_json) and the same checks from migration 0002.
 * PROMPT 015 adds migration 0004 (a new table, practice_answers) and the same checks from 0003.
 * PROMPT 016 adds migration 0005 (new tables flashcards, flashcard_reviews and personal_cards) and
 * the same checks from 0004.
 * PROMPT 021 adds migration 0006 (attempts.revision, outbox.revision and the new table sync_profile)
 * and the same checks from 0005.
 * PROMPT 022 adds migration 0008 (the new tables sync_account and sync_downloads) and the same checks
 * from 0007.
 * PROMPT 023 adds migration 0009 (two columns of sync_account) and the same checks from 0008.
 */

type Raw = Parameters<typeof rows>[0];
const MINUTE = 60_000;
const VERSION_0001 = 2; // migrations 0000 and 0001
const VERSION_0002 = 3; // migrations 0000 to 0002
const VERSION_0003 = 4; // migrations 0000 to 0003
const VERSION_0004 = 5; // migrations 0000 to 0004
const VERSION_0005 = 6; // migrations 0000 to 0005
/** Tables added by migrations after 0003. Every other table must be exactly as it was. */
const ADDED_TABLES = [
  'flashcard_reviews',
  'flashcards',
  'personal_cards',
  'practice_answers',
  'sync_account',
  'sync_downloads',
  'sync_profile',
];
/** Tables added by migration 0008 (PROMPT 022). */
const DOWNLOAD_TABLES = ['sync_account', 'sync_downloads'];
/** Tables and indexes added by migration 0005 (PROMPT 016). */
const FLASHCARD_OBJECTS = [
  'flashcard_reviews',
  'flashcard_reviews_card_idx',
  'flashcard_reviews_exam_reviewed_idx',
  'flashcards',
  'flashcards_exam_domain_position_idx',
  'personal_cards',
  'personal_cards_exam_question_unique',
];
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

/** Columns added to attempts by migrations after 0001, as SQLite writes them into its schema. */
const ADDED_ATTEMPT_COLUMNS = [
  /, [`"]?current_position[`"]? integer(?=,)/,
  /, [`"]?result_json[`"]? text(?=,)/,
];

const VERSION_0006 = 7; // migrations 0000 to 0006
const VERSION_0007 = 8; // migrations 0000 to 0007
const VERSION_0008 = 9; // migrations 0000 to 0008
const VERSION_0010 = 11; // migrations 0000 to 0010
const VERSION_0011 = 12; // migrations 0000 to 0011
/** The columns migration 0012 adds to sync_account (PROMPT 024.1, D81), as SQLite writes them. */
const ADDED_MERGE =
  /, [`"]?merge_into[`"]? text, [`"]?merge_cards[`"]? text, [`"]?profile_from_account[`"]? integer(?=,|\))/;
/** The columns migration 0007 adds to outbox (PROMPT 021.1), as SQLite writes them. */
const ADDED_ROUNDS =
  /, [`"]?failed_rounds[`"]? integer DEFAULT 0 NOT NULL, [`"]?failed_version[`"]? text(?=,)/;

/** The column migration 0006 adds to attempts and outbox (PROMPT 021), as SQLite writes it. */
const ADDED_REVISION = /, [`"]?revision[`"]? integer DEFAULT 1 NOT NULL(?=,)/g;

/** A table's or index's schema text without that column. It must be there once, and nowhere else. */
function withoutRevision(name: string, sql: unknown): string {
  const added = String(sql);
  // Migration 0007 changes the outbox table and nothing else.
  expect({ name, rounds: ADDED_ROUNDS.test(added) }).toEqual({ name, rounds: name === 'outbox' });
  const text = added.replace(ADDED_ROUNDS, '');
  const found = text.match(ADDED_REVISION)?.length ?? 0;
  expect({ name, revisionColumns: found }).toEqual({
    name,
    revisionColumns: name === 'attempts' || name === 'outbox' ? 1 : 0,
  });
  return text.replace(ADDED_REVISION, '');
}

/** The attempts schema text without the columns added after 0001. */
function withoutAddedColumns(sql: string): string {
  return ADDED_ATTEMPT_COLUMNS.reduce((text, pattern) => text.replace(pattern, ''), sql);
}

/** A database on migration 0001 holding real data made by the real services. */
function phoneOnVersion0001() {
  return phoneOnVersion(VERSION_0001);
}

/** A database on the given migration count holding real data made by the real services. */
async function phoneOnVersion(version: number) {
  const old = await createTestDatabaseAt(version);
  if (version < VERSION_0003) expect(columnsOf(old.raw, 'attempts')).not.toContain('result_json');
  if (version < VERSION_0004) expect(tables(old.raw)).not.toContain('practice_answers');
  if (version < VERSION_0005) expect(tables(old.raw)).not.toContain('flashcards');
  if (version === VERSION_0001) {
    expect(columnsOf(old.raw, 'attempts')).not.toContain('current_position');
  }

  // Development content, loaded into the old database by the real loader (content tables are the
  // same in 0001 and today).
  const loaded = createDevContentService({
    db: old.db,
    clock: () => NOW,
    getExamConfig,
    isDev: true,
    bundle: REAL_BUNDLE,
  }).load();
  expect(loaded).toEqual({ questionCount: devQuestions.length, formCount: 1, flashcardCount: 0 });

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
    // 90 drafts and 2 retired drafts (PROMPT 026).
    expect(Number(rows(raw, 'SELECT COUNT(*) AS n FROM questions')[0]!.n)).toBe(92);
    expect(rows(raw, 'SELECT COUNT(*) AS n FROM __drizzle_migrations')).toEqual([{ n: 2 }]);
  });

  it('keeps every row and value, and drops or recreates no table', async () => {
    const { db, raw } = await phoneOnVersion0001();
    const oldColumns = Object.fromEntries(tables(raw).map((t) => [t, columnsOf(raw, t)]));
    const before = contents(raw, oldColumns);
    const beforeStructure = structure(raw);

    await applyMigrations(db, bundledMigrations);

    // Same tables plus the added ones, same rows (rowids too), same values in every old column.
    expect(tables(raw)).toEqual([...Object.keys(oldColumns), ...ADDED_TABLES].sort());
    expect(contents(raw, oldColumns)).toEqual(before);

    // Not dropped or recreated: same storage page and schema text; one added column
    // (ALTER TABLE ... ADD COLUMN) is the only allowed change.
    const after = structure(raw);
    for (const [name, was] of Object.entries(beforeStructure)) {
      expect({ name, rootpage: after[name]?.rootpage }).toEqual({ name, rootpage: was.rootpage });
      const sql = withoutRevision(name, after[name]?.sql);
      const old = String(was.sql);
      if (name === 'attempts') {
        // SQLite writes ", `current_position` integer" (0002) and ", `result_json` text" (0003)
        // right after the last column definition.
        expect(sql).not.toBe(old);
        expect(withoutAddedColumns(sql)).toBe(old);
      } else {
        expect({ name, sql }).toEqual({ name, sql: old });
      }
    }

    // The new column is null for the old attempts (the screen opens them on question 1).
    expect(rows(raw, 'SELECT current_position, result_json FROM attempts')).toEqual([
      { current_position: null, result_json: null },
      { current_position: null, result_json: null },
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
    // PROMPT 013: the old submitted attempt gets its stored result on its first read.
    const stored = sessions.getAttemptResult(submittedId);
    if (!stored.ok) throw new Error(stored.error.code);
    expect(stored.result).toMatchObject({ answered: 2, unanswered: 88, timeRanOut: false });
  });

  it('self-check: the added-column filter removes only the added columns', () => {
    const base =
      'CREATE TABLE `attempts` (\n\t`a` integer,\n\t`b` text NOT NULL, `current_position` integer, `result_json` text,\n\tCONSTRAINT x)';
    expect(withoutAddedColumns(base)).toBe(
      'CREATE TABLE `attempts` (\n\t`a` integer,\n\t`b` text NOT NULL,\n\tCONSTRAINT x)',
    );
    // A dropped old column is still noticed: the text then differs from the old schema.
    expect(withoutAddedColumns(base.replace('\t`a` integer,\n', ''))).not.toBe(
      withoutAddedColumns(base),
    );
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

describe('migration data safety: 0002 to latest with real data (PROMPT 013)', () => {
  it('keeps every row and value, drops or recreates no table, and adds result_json as null', async () => {
    const { db, raw } = await phoneOnVersion(VERSION_0002);
    expect(columnsOf(raw, 'attempts')).toContain('current_position');
    raw.run('UPDATE attempts SET current_position = 7 WHERE status = ?', ['in_progress']);
    const oldColumns = Object.fromEntries(tables(raw).map((t) => [t, columnsOf(raw, t)]));
    const before = contents(raw, oldColumns);
    const beforeStructure = structure(raw);

    await applyMigrations(db, bundledMigrations);

    expect(tables(raw)).toEqual([...Object.keys(oldColumns), ...ADDED_TABLES].sort());
    expect(contents(raw, oldColumns)).toEqual(before);
    const after = structure(raw);
    for (const [name, was] of Object.entries(beforeStructure)) {
      expect({ name, rootpage: after[name]?.rootpage }).toEqual({ name, rootpage: was.rootpage });
      const sql = withoutRevision(name, after[name]?.sql);
      if (name === 'attempts') {
        expect(sql).not.toBe(String(was.sql));
        expect(sql.replace(ADDED_ATTEMPT_COLUMNS[1]!, '')).toBe(String(was.sql));
      } else {
        expect({ name, sql }).toEqual({ name, sql: String(was.sql) });
      }
    }
    expect(rows(raw, 'SELECT status, current_position, result_json FROM attempts')).toEqual([
      { status: 'submitted', current_position: null, result_json: null },
      { status: 'in_progress', current_position: 7, result_json: null },
    ]);
    expect(rows(raw, 'PRAGMA foreign_key_check')).toEqual([]);
    expect(rows(raw, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
  });

  it("computes the old attempt's result once, stores it, and changes nothing else", async () => {
    const { db, raw, inProgressId, submittedId } = await phoneOnVersion(VERSION_0002);
    await applyMigrations(db, bundledMigrations);
    const sessions = createExamSessionService({
      db,
      clock: () => NOW + 4 * MINUTE,
      newId: sequentialUuids(),
      getExamConfig,
      accessPolicy: allowAll,
    });
    const columns = columnsOf(raw, 'attempts').filter((c) => c !== 'result_json');
    const list = columns.map((c) => `"${c}"`).join(', ');
    const before = rows(raw, `SELECT ${list} FROM attempts ORDER BY rowid`);
    const outboxBefore = rows(raw, 'SELECT * FROM outbox ORDER BY rowid');

    const first = sessions.getAttemptResult(submittedId);
    if (!first.ok) throw new Error(first.error.code);
    const stored = rows(raw, 'SELECT result_json FROM attempts WHERE id = ?', [submittedId]);
    expect(JSON.parse(String(stored[0]!.result_json))).toEqual(first.result);
    expect(first.result.scoreTenths).toBe(first.attempt.scorePct);

    // Every other column and the outbox are unchanged; the in-progress attempt has no result.
    expect(rows(raw, `SELECT ${list} FROM attempts ORDER BY rowid`)).toEqual(before);
    expect(rows(raw, 'SELECT * FROM outbox ORDER BY rowid')).toEqual(outboxBefore);
    expect(rows(raw, 'SELECT result_json FROM attempts WHERE id = ?', [inProgressId])).toEqual([
      { result_json: null },
    ]);
    // A second read returns the stored result as it is.
    expect(sessions.getAttemptResult(submittedId)).toEqual(first);
  });
});

describe('migration data safety: 0003 to latest with real data (PROMPT 015)', () => {
  it('adds practice_answers empty, and keeps every old row, value, table and index as it was', async () => {
    const { db, raw } = await phoneOnVersion(VERSION_0003);
    expect(rows(raw, 'SELECT status, result_json IS NOT NULL AS has_result FROM attempts')).toEqual(
      [
        { status: 'submitted', has_result: 1 },
        { status: 'in_progress', has_result: 0 },
      ],
    );
    const oldColumns = Object.fromEntries(tables(raw).map((t) => [t, columnsOf(raw, t)]));
    const before = contents(raw, oldColumns);
    const beforeStructure = structure(raw);

    await applyMigrations(db, bundledMigrations);

    expect(tables(raw)).toEqual([...Object.keys(oldColumns), ...ADDED_TABLES].sort());
    expect(contents(raw, oldColumns)).toEqual(before);
    const after = structure(raw);
    // Additive only: no old table or index changed, but for the revision column of 0006.
    for (const [name, was] of Object.entries(beforeStructure)) {
      const sql = withoutRevision(name, after[name]?.sql);
      expect({ name, ...after[name], sql }).toEqual({ name, ...was });
    }
    expect(
      Object.keys(after)
        .filter((name) => !(name in beforeStructure))
        .sort(),
    ).toEqual(
      [
        'practice_answers',
        'practice_answers_exam_answered_idx',
        'practice_answers_question_idx',
        ...FLASHCARD_OBJECTS,
        ...DOWNLOAD_TABLES,
        'sync_profile',
      ].sort(),
    );
    expect(columnsOf(raw, 'practice_answers')).toEqual([
      'id',
      'exam_id',
      'question_id',
      'selected_index',
      'is_correct',
      'answered_at',
      'source',
    ]);
    expect(rows(raw, 'SELECT COUNT(*) AS n FROM practice_answers')).toEqual([{ n: 0 }]);
    expect(rows(raw, 'PRAGMA foreign_key_check')).toEqual([]);
    expect(rows(raw, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
  });

  it('after the upgrade, practice writes answers and counts the old simulation in its stats', async () => {
    const { db, raw, submittedId } = await phoneOnVersion(VERSION_0003);
    await applyMigrations(db, bundledMigrations);
    const now = NOW + 10 * MINUTE;
    const sessions = createExamSessionService({
      db,
      clock: () => now,
      newId: sequentialUuids(),
      getExamConfig,
      accessPolicy: allowAll,
    });
    const practice = createPracticeService({
      db,
      clock: () => now,
      newId: sequentialUuids(),
      getExamConfig,
      accessPolicy: allowAll,
      sessions,
    });
    const stored = sessions.getAttemptResult(submittedId);
    if (!stored.ok) throw new Error(stored.error.code);
    const answered = stored.result.items.filter((item) => item.selectedIndex !== null);
    expect(answered).toHaveLength(2);
    const stats = practice.questionStats('ptce');
    if (!stats.ok) throw new Error(stats.error.code);
    for (const item of answered) {
      expect(stats.stats.get(item.questionId)).toMatchObject({
        seen: 1,
        lastCorrect: item.isCorrect,
      });
    }
    // The old in-progress attempt is still open, so practice keeps its questions out (PROMPT 016:
    // the refusal names that reason, 'in_simulation'; it was 'not_found').
    expect(practice.buildSet('ptce', { kind: 'mixed' }, { size: 5, seed: 1 })).toMatchObject({
      ok: false,
      error: { code: 'in_simulation' },
    });
    expect(rows(raw, 'SELECT COUNT(*) AS n FROM practice_answers')).toEqual([{ n: 0 }]);
  });
});

describe('migration data safety: 0004 to latest with real data (PROMPT 016)', () => {
  it('adds the flashcard tables empty, and keeps every old row, value, table and index', async () => {
    const { db, raw } = await phoneOnVersion(VERSION_0004);
    expect(tables(raw)).toContain('practice_answers');
    // A practice answer on the old phone, so practice_answers has a row to keep.
    raw.run(
      `INSERT INTO practice_answers (id, exam_id, question_id, selected_index, is_correct, answered_at, source)
       VALUES ('00000000-0000-4000-8000-0000000000aa', 'ptce', 'PTCE-MED-D001', 1, 0, ${NOW}, 'practice')`,
    );
    const oldColumns = Object.fromEntries(tables(raw).map((t) => [t, columnsOf(raw, t)]));
    const before = contents(raw, oldColumns);
    const beforeStructure = structure(raw);

    await applyMigrations(db, bundledMigrations);

    expect(tables(raw)).toEqual(
      [
        ...Object.keys(oldColumns),
        'flashcard_reviews',
        'flashcards',
        'personal_cards',
        ...DOWNLOAD_TABLES,
        'sync_profile',
      ].sort(),
    );
    expect(contents(raw, oldColumns)).toEqual(before);
    const after = structure(raw);
    for (const [name, was] of Object.entries(beforeStructure)) {
      const sql = withoutRevision(name, after[name]?.sql);
      expect({ name, ...after[name], sql }).toEqual({ name, ...was });
    }
    expect(
      Object.keys(after)
        .filter((name) => !(name in beforeStructure))
        .sort(),
    ).toEqual([...FLASHCARD_OBJECTS, ...DOWNLOAD_TABLES, 'sync_profile']);
    expect(columnsOf(raw, 'flashcards')).toEqual([
      'id',
      'exam_id',
      'domain',
      'subtopic',
      'front',
      'back',
      'hint',
      'status',
      'position',
    ]);
    expect(columnsOf(raw, 'flashcard_reviews')).toEqual([
      'id',
      'exam_id',
      'card_id',
      'rating',
      'reviewed_at',
      'source',
    ]);
    expect(columnsOf(raw, 'personal_cards')).toEqual([
      'id',
      'exam_id',
      'question_id',
      'created_at',
    ]);
    for (const table of ['flashcards', 'flashcard_reviews', 'personal_cards']) {
      expect(rows(raw, `SELECT COUNT(*) AS n FROM ${table}`)).toEqual([{ n: 0 }]);
    }
    expect(rows(raw, 'PRAGMA foreign_key_check')).toEqual([]);
    expect(rows(raw, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
  });

  it('after the upgrade, dev flashcards load and a review and a personal card are saved', async () => {
    const { db, raw } = await phoneOnVersion(VERSION_0004);
    await applyMigrations(db, bundledMigrations);
    const now = NOW + 10 * MINUTE;
    let n = 500;
    const newId = () => `00000000-0000-4000-8000-${String((n += 1)).padStart(12, '0')}`;
    const loaded = createDevContentService({
      db,
      clock: () => now,
      getExamConfig,
      isDev: true,
      bundle: { ptce: { ...REAL_BUNDLE.ptce, flashcards: devFlashcards } },
    }).load();
    expect(loaded.flashcardCount).toBe(89); // the HIPAA card was removed (PROMPT 026)
    const sessions = createExamSessionService({
      db,
      clock: () => now,
      newId,
      getExamConfig,
      accessPolicy: allowAll,
    });
    const practice = createPracticeService({
      db,
      clock: () => now,
      newId,
      getExamConfig,
      accessPolicy: allowAll,
      sessions,
    });
    const flashcards = createFlashcardService({
      db,
      clock: () => now,
      newId,
      getExamConfig,
      accessPolicy: allowAll,
      practice,
    });
    const session = flashcards.buildSession('ptce', { kind: 'domain', domainId: 'medications' });
    if (!session.ok) throw new Error(session.error.code);
    expect(session.cards).toHaveLength(20);
    expect(
      flashcards.rate(
        'ptce',
        { kind: 'domain', domainId: 'medications' },
        session.cards[0]!.id,
        'good',
      ).ok,
    ).toBe(true);
    expect(rows(raw, 'SELECT COUNT(*) AS n FROM flashcard_reviews')).toEqual([{ n: 1 }]);
    // The old in-progress simulation holds every dev question, so none can be added yet (D46).
    expect(flashcards.addPersonalCard('ptce', 'PTCE-MED-D001')).toMatchObject({
      ok: false,
      error: { code: 'not_eligible' },
    });
  });
});

describe('migration data safety: 0005 to latest with real data (PROMPT 021)', () => {
  /** A phone as PROMPT 020.1 left it: exam and date chosen, one event sent, one still waiting. */
  async function phoneOn0005() {
    const old = await phoneOnVersion(VERSION_0005);
    old.raw.run('DELETE FROM user_exams');
    old.raw.run(`INSERT INTO user_exams VALUES ('ptce', 1, '2027-03-15', ${NOW}, ${NOW})`);
    old.raw.run(`UPDATE outbox SET status = 'sent', sent_at = ${NOW} WHERE rowid = 1`);
    return old;
  }

  it('adds only the two revision columns and sync_profile, and keeps every row and value', async () => {
    const { db, raw } = await phoneOn0005();
    const oldColumns = Object.fromEntries(tables(raw).map((t) => [t, columnsOf(raw, t)]));
    expect(oldColumns.attempts).not.toContain('revision');
    expect(oldColumns.outbox).not.toContain('revision');
    const before = contents(raw, oldColumns);
    const beforeStructure = structure(raw);
    expect(before.outbox!.length).toBeGreaterThanOrEqual(2);

    await applyMigrations(db, bundledMigrations);

    expect(tables(raw)).toEqual(
      [...Object.keys(oldColumns), ...DOWNLOAD_TABLES, 'sync_profile'].sort(),
    );
    expect(contents(raw, oldColumns)).toEqual(before);
    const after = structure(raw);
    for (const [name, was] of Object.entries(beforeStructure)) {
      const sql = withoutRevision(name, after[name]?.sql);
      expect({ name, ...after[name], sql }).toEqual({ name, ...was });
    }
    expect(Object.keys(after).filter((name) => !(name in beforeStructure))).toEqual([
      ...DOWNLOAD_TABLES,
      'sync_profile',
    ]);
    const later: Record<string, string[]> = { outbox: ['failed_rounds', 'failed_version'] };
    for (const table of ['attempts', 'outbox']) {
      expect(columnsOf(raw, table)).toEqual([
        ...oldColumns[table]!,
        'revision',
        ...(later[table] ?? []),
      ]);
      expect(rows(raw, `SELECT DISTINCT revision FROM ${table}`)).toEqual([{ revision: 1 }]);
    }
    expect(rows(raw, 'SELECT COUNT(*) AS n FROM sync_profile')).toEqual([{ n: 0 }]);
    expect(rows(raw, 'PRAGMA foreign_key_check')).toEqual([]);
    expect(rows(raw, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
  });

  it('after the upgrade, the waiting event can still change and be marked as sent', async () => {
    const { db, raw, inProgressId } = await phoneOn0005();
    await applyMigrations(db, bundledMigrations);
    const sessions = createExamSessionService({
      db,
      clock: () => NOW + 4 * MINUTE,
      newId: sequentialUuids(),
      getExamConfig,
      accessPolicy: allowAll,
    });
    expect(sessions.answer(inProgressId, 2, 1).ok).toBe(true);
    const waiting = `SELECT revision FROM outbox WHERE dedupe_key = 'attempt:${inProgressId}' AND status = 'pending'`;
    expect(rows(raw, waiting)).toEqual([{ revision: 2 }]);
    // The first change of the exam choice after the upgrade is revision 2 (D61).
    const userExams = createUserExamRepository({
      db,
      newId: () => '00000000-0000-4000-8000-0000000000ff',
    });
    expect(userExams.setExamDate('ptce', '2027-04-01', NOW)).toEqual({ ok: true });
    expect(rows(raw, 'SELECT * FROM sync_profile')).toEqual([{ id: 1, revision: 2 }]);
  });
});

describe('migration data safety: 0006 to latest with real data (PROMPT 021.1)', () => {
  it('adds only the two outbox columns, keeps every row, and a failed change gets its first round', async () => {
    const { db, raw } = await phoneOnVersion(VERSION_0006);
    raw.run("UPDATE outbox SET status = 'failed', last_error = 'code_23514' WHERE rowid = 1");
    const oldColumns = Object.fromEntries(tables(raw).map((t) => [t, columnsOf(raw, t)]));
    expect(oldColumns.outbox).not.toContain('failed_rounds');
    const before = contents(raw, oldColumns);
    const beforeStructure = structure(raw);
    expect(before.outbox!.length).toBeGreaterThanOrEqual(2);

    await applyMigrations(db, bundledMigrations);

    expect(contents(raw, oldColumns)).toEqual(before);
    const after = structure(raw);
    expect(Object.keys(after)).toEqual(
      [...Object.keys(beforeStructure), ...DOWNLOAD_TABLES].sort(),
    );
    for (const [name, was] of Object.entries(beforeStructure)) {
      const sql =
        name === 'outbox' ? String(after[name]?.sql).replace(ADDED_ROUNDS, '') : after[name]?.sql;
      expect({ name, ...after[name], sql }).toEqual({ name, ...was });
    }
    expect(columnsOf(raw, 'outbox')).toEqual([
      ...oldColumns.outbox!,
      'failed_rounds',
      'failed_version',
    ]);
    expect(rows(raw, 'SELECT DISTINCT failed_rounds, failed_version FROM outbox')).toEqual([
      { failed_rounds: 0, failed_version: null },
    ]);
    expect(rows(raw, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
    const outbox = createOutboxRepository({ db });
    expect(outbox.reviveFailed('due', NOW, '1.0.0')).toEqual({ ok: true, revived: 1 });
  });
});

describe('migration data safety: 0007 to latest with real data (PROMPT 022)', () => {
  it('adds only the two download tables, empty, and changes no old table, row or value', async () => {
    const { db, raw } = await phoneOnVersion(VERSION_0007);
    raw.run(`INSERT INTO sync_profile (id, revision) VALUES (1, 4)`);
    raw.run(`UPDATE outbox SET status = 'sent', sent_at = ${NOW} WHERE rowid = 1`);
    const oldColumns = Object.fromEntries(tables(raw).map((t) => [t, columnsOf(raw, t)]));
    const before = contents(raw, oldColumns);
    const beforeStructure = structure(raw);
    expect(before.outbox!.length).toBeGreaterThanOrEqual(2);

    await applyMigrations(db, bundledMigrations);

    expect(contents(raw, oldColumns)).toEqual(before);
    const after = structure(raw);
    for (const [name, was] of Object.entries(beforeStructure)) {
      expect({ name, ...after[name] }).toEqual({ name, ...was });
    }
    expect(Object.keys(after).filter((name) => !(name in beforeStructure))).toEqual(
      DOWNLOAD_TABLES,
    );
    expect(columnsOf(raw, 'sync_account')).toEqual([
      'id',
      'user_id',
      'last_full_at',
      'last_incremental_at',
      'skipped_version',
      // Migration 0009 (PROMPT 023).
      'outbox_cleaned_at',
      'deletion_requested_at',
      'owner_is_guest',
      // Migration 0011 (PROMPT 023.2, D78).
      'project',
      // Migration 0012 (PROMPT 024.1, D81).
      'merge_into',
      'merge_cards',
      'profile_from_account',
    ]);
    expect(columnsOf(raw, 'sync_downloads')).toEqual(['table_name', 'cursor', 'rows', 'skipped']);
    for (const table of DOWNLOAD_TABLES) {
      expect(rows(raw, `SELECT COUNT(*) AS n FROM ${table}`)).toEqual([{ n: 0 }]);
    }
    expect(rows(raw, 'PRAGMA foreign_key_check')).toEqual([]);
    expect(rows(raw, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
  });

  it('holds one account at most', async () => {
    const { raw } = await createTestDatabase();
    const add = (id: number) => () =>
      raw.run(`INSERT INTO sync_account (id, user_id) VALUES (${id}, 'a')`);
    expect(add(1)).not.toThrow();
    expect(add(2)).toThrow();
  });
});

describe('migration data safety: 0008 to latest with real data (PROMPT 023 and 023.1)', () => {
  it('adds only empty columns to sync_account (0009: two, 0010: one, 0011: one, 0012: three), and changes nothing else', async () => {
    const { db, raw } = await phoneOnVersion(VERSION_0008);
    raw.run(
      `INSERT INTO sync_account (id, user_id, last_full_at, last_incremental_at, skipped_version)
       VALUES (1, '11111111-1111-4111-8111-111111111111', ${NOW}, ${NOW + MINUTE}, '1.0.0')`,
    );
    raw.run(
      `INSERT INTO sync_downloads (table_name, cursor, rows, skipped)
       VALUES ('attempts', '2026-12-21T10:00:00.123456+00:00', 3, 1)`,
    );
    const oldColumns = Object.fromEntries(tables(raw).map((t) => [t, columnsOf(raw, t)]));
    const before = contents(raw, oldColumns);
    const beforeStructure = structure(raw);

    await applyMigrations(db, bundledMigrations);

    expect(contents(raw, oldColumns)).toEqual(before);
    const after = structure(raw);
    expect(Object.keys(after)).toEqual(Object.keys(beforeStructure));
    const added =
      /, [`"]?outbox_cleaned_at[`"]? integer, [`"]?deletion_requested_at[`"]? integer, [`"]?owner_is_guest[`"]? integer, [`"]?project[`"]? text, [`"]?merge_into[`"]? text, [`"]?merge_cards[`"]? text, [`"]?profile_from_account[`"]? integer(?=,|\))/;
    for (const [name, was] of Object.entries(beforeStructure)) {
      const text = String(after[name]?.sql);
      const sql = name === 'sync_account' ? text.replace(added, '') : after[name]?.sql;
      expect({ name, ...after[name], sql }).toEqual({ name, ...was });
    }
    expect(
      rows(
        raw,
        'SELECT user_id, outbox_cleaned_at, deletion_requested_at, owner_is_guest, project, merge_into, merge_cards, profile_from_account FROM sync_account',
      ),
    ).toEqual([
      {
        user_id: '11111111-1111-4111-8111-111111111111',
        outbox_cleaned_at: null,
        deletion_requested_at: null,
        // Unknown until the sync sees the account again; unknown never counts as a guest (D77).
        owner_is_guest: null,
        // Unknown until the configured project answers for this user; unknown never clears (D78).
        project: null,
        // No guest progress is being added to an account (D81).
        merge_into: null,
        merge_cards: null,
        profile_from_account: null,
      },
    ]);
    expect(rows(raw, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
  });
});

describe('migration data safety: 0010 to latest with real data (PROMPT 023.2)', () => {
  it('adds only an empty project column to sync_account (D78), and changes nothing else', async () => {
    const { db, raw } = await phoneOnVersion(VERSION_0010);
    expect(columnsOf(raw, 'sync_account')).not.toContain('project');
    raw.run(
      `INSERT INTO sync_account (id, user_id, last_full_at, deletion_requested_at, owner_is_guest)
       VALUES (1, '11111111-1111-4111-8111-111111111111', ${NOW}, ${NOW + MINUTE}, 0)`,
    );
    const oldColumns = Object.fromEntries(tables(raw).map((t) => [t, columnsOf(raw, t)]));
    const before = contents(raw, oldColumns);
    const beforeStructure = structure(raw);

    await applyMigrations(db, bundledMigrations);

    expect(contents(raw, oldColumns)).toEqual(before);
    const after = structure(raw);
    expect(Object.keys(after)).toEqual(Object.keys(beforeStructure));
    const added = /, [`"]?project[`"]? text(?=,|\))/;
    for (const [name, was] of Object.entries(beforeStructure)) {
      const text = String(after[name]?.sql).replace(ADDED_MERGE, '');
      const sql = name === 'sync_account' ? text.replace(added, '') : after[name]?.sql;
      expect({ name, ...after[name], sql }).toEqual({ name, ...was });
    }
    expect(rows(raw, 'SELECT user_id, project FROM sync_account')).toEqual([
      { user_id: '11111111-1111-4111-8111-111111111111', project: null },
    ]);
    expect(rows(raw, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
  });
});

describe('migration data safety: 0011 to latest with real data (PROMPT 024.1)', () => {
  it('adds only the three empty merge columns to sync_account (D81), and changes nothing else', async () => {
    const { db, raw } = await phoneOnVersion(VERSION_0011);
    expect(columnsOf(raw, 'sync_account')).not.toContain('merge_into');
    raw.run(
      `INSERT INTO sync_account (id, user_id, last_full_at, owner_is_guest, project)
       VALUES (1, '11111111-1111-4111-8111-111111111111', ${NOW}, 1, 'backend.test')`,
    );
    const oldColumns = Object.fromEntries(tables(raw).map((t) => [t, columnsOf(raw, t)]));
    const before = contents(raw, oldColumns);
    const beforeStructure = structure(raw);

    await applyMigrations(db, bundledMigrations);

    expect(contents(raw, oldColumns)).toEqual(before);
    const after = structure(raw);
    expect(Object.keys(after)).toEqual(Object.keys(beforeStructure));
    for (const [name, was] of Object.entries(beforeStructure)) {
      const text = String(after[name]?.sql);
      const sql = name === 'sync_account' ? text.replace(ADDED_MERGE, '') : after[name]?.sql;
      expect({ name, ...after[name], sql }).toEqual({ name, ...was });
    }
    expect(
      rows(
        raw,
        'SELECT user_id, owner_is_guest, merge_into, merge_cards, profile_from_account FROM sync_account',
      ),
    ).toEqual([
      {
        user_id: '11111111-1111-4111-8111-111111111111',
        owner_is_guest: 1,
        merge_into: null,
        merge_cards: null,
        profile_from_account: null,
      },
    ]);
    expect(rows(raw, 'PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
  });
});
