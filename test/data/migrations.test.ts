import { describe, expect, it } from '@jest/globals';
import { migrate } from 'drizzle-orm/expo-sqlite/migrator';

import { bundledMigrations } from '@/data/db/migrations';

import { createTestDatabase, rows } from './testDb';

const TABLES = [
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
];

function names(raw: Parameters<typeof rows>[0], type: 'table' | 'index'): string[] {
  return rows(
    raw,
    `SELECT name FROM sqlite_master WHERE type = ? AND name NOT LIKE 'sqlite_%' ORDER BY name`,
    [type],
  ).map((row) => String(row.name));
}

/** Column lists of the unique indexes on a table (including unique constraints). */
function uniqueColumnSets(raw: Parameters<typeof rows>[0], table: string): string[] {
  return rows(raw, `SELECT name, "unique" AS u FROM pragma_index_list(?)`, [table])
    .filter((index) => index.u === 1)
    .map((index) =>
      rows(raw, 'SELECT name FROM pragma_index_info(?) ORDER BY seqno', [String(index.name)])
        .map((column) => String(column.name))
        .join(','),
    )
    .sort();
}

describe('local database migrations (sql.js, real generated migrations)', () => {
  it('apply cleanly and are recorded once', async () => {
    const { raw } = await createTestDatabase();
    expect(names(raw, 'table')).toEqual(['__drizzle_migrations', ...TABLES]);
    expect(rows(raw, 'SELECT COUNT(*) AS n FROM __drizzle_migrations')).toEqual([
      { n: bundledMigrations.journal.entries.length },
    ]);
  });

  it('are skipped when already applied', async () => {
    const { db, raw } = await createTestDatabase();
    // Same narrow cast as createTestDatabase: the expo migrator runs on any synchronous Drizzle db.
    await migrate(db as unknown as Parameters<typeof migrate>[0], bundledMigrations);
    expect(rows(raw, 'SELECT COUNT(*) AS n FROM __drizzle_migrations')).toEqual([
      { n: bundledMigrations.journal.entries.length },
    ]);
  });

  it('turn foreign keys on for the connection', async () => {
    const { raw } = await createTestDatabase();
    expect(rows(raw, 'PRAGMA foreign_keys')).toEqual([{ foreign_keys: 1 }]);
  });

  it('create the expected indexes', async () => {
    const { raw } = await createTestDatabase();
    expect(names(raw, 'index')).toEqual([
      'attempts_exam_started_idx',
      'attempts_exam_status_idx',
      'exam_form_items_form_question_unique',
      'exam_form_items_question_idx',
      'exam_forms_exam_number_unique',
      'flashcard_reviews_card_idx',
      'flashcard_reviews_exam_reviewed_idx',
      'flashcards_exam_domain_position_idx',
      'outbox_pending_dedupe_idx',
      'outbox_status_created_idx',
      'personal_cards_exam_question_unique',
      'practice_answers_exam_answered_idx',
      'practice_answers_question_idx',
      'questions_exam_domain_subtopic_idx',
      'questions_exam_idx',
      'user_exams_one_current_idx',
    ]);
    const columns = (index: string) =>
      rows(raw, 'SELECT name FROM pragma_index_info(?) ORDER BY seqno', [index]).map((r) => r.name);
    expect(columns('questions_exam_idx')).toEqual(['exam_id']);
    expect(columns('questions_exam_domain_subtopic_idx')).toEqual([
      'exam_id',
      'domain',
      'subtopic',
    ]);
    expect(columns('attempts_exam_status_idx')).toEqual(['exam_id', 'status']);
    expect(columns('attempts_exam_started_idx')).toEqual(['exam_id', 'started_at']);
    expect(columns('outbox_status_created_idx')).toEqual(['status', 'created_at']);
    expect(columns('flashcards_exam_domain_position_idx')).toEqual([
      'exam_id',
      'domain',
      'position',
    ]);
    expect(columns('flashcard_reviews_exam_reviewed_idx')).toEqual(['exam_id', 'reviewed_at']);
    expect(columns('personal_cards_exam_question_unique')).toEqual(['exam_id', 'question_id']);
  });

  it('create the expected primary keys and unique constraints', async () => {
    const { raw } = await createTestDatabase();
    const pk = (table: string) =>
      rows(raw, 'SELECT name FROM pragma_table_info(?) WHERE pk > 0 ORDER BY pk', [table]).map(
        (r) => r.name,
      );
    expect(pk('content_versions')).toEqual(['exam_id']);
    expect(pk('questions')).toEqual(['id']);
    expect(pk('exam_forms')).toEqual(['id']);
    expect(pk('exam_form_items')).toEqual(['form_id', 'position']);
    expect(pk('attempts')).toEqual(['id']);
    expect(pk('user_exams')).toEqual(['exam_id']);
    expect(pk('outbox')).toEqual(['id']);
    expect(uniqueColumnSets(raw, 'exam_forms')).toEqual(['exam_id,number', 'id']);
    expect(uniqueColumnSets(raw, 'exam_form_items')).toEqual([
      'form_id,position',
      'form_id,question_id',
    ]);
  });

  it('create the expected foreign keys', async () => {
    const { raw } = await createTestDatabase();
    const fks = rows(
      raw,
      'SELECT "table" AS target, "from" AS source, "to" AS column, on_delete FROM pragma_foreign_key_list(?) ORDER BY source',
      ['exam_form_items'],
    );
    expect(fks).toEqual([
      { target: 'exam_forms', source: 'form_id', column: 'id', on_delete: 'CASCADE' },
      { target: 'questions', source: 'question_id', column: 'id', on_delete: 'NO ACTION' },
    ]);
    for (const table of TABLES.filter((t) => t !== 'exam_form_items')) {
      expect(rows(raw, 'SELECT * FROM pragma_foreign_key_list(?)', [table])).toEqual([]);
    }
  });

  it('enforce foreign keys', async () => {
    const { raw } = await createTestDatabase();
    expect(() =>
      raw.run(
        `INSERT INTO exam_form_items (form_id, position, question_id, is_pretest) VALUES ('NO-FORM', 1, 'NO-Q', 0)`,
      ),
    ).toThrow(/FOREIGN KEY/);
  });

  it('enforce unique (exam_id, number) on exam forms', async () => {
    const { raw } = await createTestDatabase();
    raw.run(`INSERT INTO exam_forms (id, exam_id, number, is_free) VALUES ('F-1', 'fake', 1, 1)`);
    expect(() =>
      raw.run(`INSERT INTO exam_forms (id, exam_id, number, is_free) VALUES ('F-2', 'fake', 1, 0)`),
    ).toThrow(/UNIQUE/);
  });

  it('enforce the check constraints', async () => {
    const { raw } = await createTestDatabase();
    expect(() => raw.run(`INSERT INTO content_versions VALUES ('fake', 1, 'gold', 0)`)).toThrow(
      /CHECK/,
    );
    expect(() =>
      raw.run(`INSERT INTO exam_forms (id, exam_id, number, is_free) VALUES ('F-1', 'fake', 1, 2)`),
    ).toThrow(/CHECK/);
    expect(() =>
      raw.run(
        `INSERT INTO attempts (id, exam_id, mode, status, started_at, session_json, schema_version, updated_at) VALUES ('a', 'fake', 'quiz', 'in_progress', 0, '{}', 1, 0)`,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      raw.run(
        `INSERT INTO outbox (id, entity, operation, payload_json, created_at, status) VALUES ('o', 'e', 'op', '{}', 0, 'lost')`,
      ),
    ).toThrow(/CHECK/);
  });

  it('default outbox attempt_count to 0 and status to pending', async () => {
    const { raw } = await createTestDatabase();
    raw.run(
      `INSERT INTO outbox (id, entity, operation, payload_json, created_at) VALUES ('o', 'e', 'op', '{}', 0)`,
    );
    expect(rows(raw, 'SELECT attempt_count, status, last_error FROM outbox')).toEqual([
      { attempt_count: 0, status: 'pending', last_error: null },
    ]);
  });

  it('default the outbox dedupe_key, next_attempt_at and sent_at to null', async () => {
    const { raw } = await createTestDatabase();
    raw.run(
      `INSERT INTO outbox (id, entity, operation, payload_json, created_at) VALUES ('o', 'e', 'op', '{}', 0)`,
    );
    expect(rows(raw, 'SELECT dedupe_key, next_attempt_at, sent_at FROM outbox')).toEqual([
      { dedupe_key: null, next_attempt_at: null, sent_at: null },
    ]);
  });

  it('allow one pending outbox row per dedupe key, but any number of sent or failed ones', async () => {
    const { raw } = await createTestDatabase();
    const insert = (id: string, key: string | null, status: string) =>
      raw.run(
        `INSERT INTO outbox (id, entity, operation, payload_json, created_at, dedupe_key, status)
         VALUES (?, 'e', 'op', '{}', 0, ?, ?)`,
        [id, key, status],
      );
    insert('a', 'attempt:1', 'pending');
    expect(() => insert('b', 'attempt:1', 'pending')).toThrow(/UNIQUE/);
    insert('c', 'attempt:1', 'sent');
    insert('d', 'attempt:1', 'sent');
    insert('e', 'attempt:1', 'failed');
    insert('f', null, 'pending');
    insert('g', null, 'pending');
    insert('h', 'attempt:2', 'pending');
    expect(rows(raw, 'SELECT COUNT(*) AS n FROM outbox')).toEqual([{ n: 7 }]);
  });

  it('allow at most one current exam', async () => {
    const { raw } = await createTestDatabase();
    raw.run(`INSERT INTO user_exams VALUES ('fake', 1, NULL, 0, 0)`);
    raw.run(`INSERT INTO user_exams VALUES ('other', 0, NULL, 0, 0)`);
    expect(() => raw.run(`INSERT INTO user_exams VALUES ('third', 1, NULL, 0, 0)`)).toThrow(
      /UNIQUE/,
    );
  });
});
