import { afterAll, afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { sql } from 'drizzle-orm';

import type { createPhoneSqlite } from '../helpers/phoneSqlite';
import { sequentialUuids } from './fixtures';

/*
 * PROMPT 020.1: Diagnostics on the app's real database file, with the app's connection open, as on
 * the phone. Before the fix the first run failed "Write and read round trip", the second failed
 * "Database opened", and the app could not save anything any more.
 */

type Phone = ReturnType<typeof createPhoneSqlite>;
const mockPhone: { current: Phone | null } = { current: null };

jest.mock('expo/devtools', () => ({
  getDevToolsPluginClientAsync: async () => ({ addMessageListener: () => undefined }),
}));
jest.mock('../../node_modules/expo-sqlite/build/ExpoSQLite', () => {
  const helper = jest.requireActual<{ createPhoneSqlite: () => Phone }>('../helpers/phoneSqlite');
  const phone = helper.createPhoneSqlite();
  return { __esModule: true, default: phone.nativeModule, phone };
});

// Imported after the mocks above are registered (jest.mock is hoisted).
/* eslint-disable import/first */
import { openAppData, type OpenedAppData } from '@/data/appData';
import { databaseErrorText, MAX_ERROR_TEXT } from '@/data/databaseErrorText';
import { DATABASE_NAME, openAppDatabaseConnection } from '@/data/db/client';
import { runDeviceDiagnostics } from '@/data/deviceDiagnostics';
import { DIAGNOSTIC_CHECK_IDS, type DiagnosticResult } from '@/data/diagnostics';
import { freeFormsOnlyPolicy } from '@/data/services/accessPolicy';
/* eslint-enable import/first */

const NOW = 1_800_000_000_000;
const clock = () => NOW;
const phone = () => {
  mockPhone.current ??= jest.requireMock<{ phone: Phone }>(
    '../../node_modules/expo-sqlite/build/ExpoSQLite',
  ).phone;
  return mockPhone.current;
};
const failures = (results: readonly DiagnosticResult[]) => results.filter((r) => !r.passed);
const found = (results: readonly DiagnosticResult[], id: string) =>
  results.find((r) => r.id === id);

let app: OpenedAppData;
let warnings: string[];
const extra: (() => Promise<void>)[] = [];

/** Real UUIDs: choosing an exam also queues it for the server (PROMPT 021). */
const newId = sequentialUuids();

beforeEach(async () => {
  warnings = [];
  jest.spyOn(console, 'warn').mockImplementation((message: unknown) => {
    warnings.push(String(message));
  });
  app = await openAppData({
    clock,
    newId,
    getExamConfig: () => undefined,
    accessPolicy: freeFormsOnlyPolicy,
  });
});
afterEach(async () => {
  for (const undo of extra.splice(0)) await undo();
  await app.close();
  jest.restoreAllMocks();
});
afterAll(() => phone().removeFiles());

/** Makes every change of the saved exam fail with this database message. */
function breakSaving(message: string) {
  phone().exec(
    DATABASE_NAME,
    `CREATE TRIGGER broken BEFORE INSERT ON user_exams BEGIN SELECT RAISE(ABORT, '${message}'); END;`,
  );
  extra.push(async () => phone().exec(DATABASE_NAME, 'DROP TRIGGER broken'));
}

describe("Diagnostics on the app's open database", () => {
  it('passes every check twice, and the app can still save and read', async () => {
    expect(app.userExams.saveExamSelection('ptce', '2027-03-01', NOW)).toEqual({ ok: true });
    for (let run = 1; run <= 2; run += 1) {
      const results = await runDeviceDiagnostics(clock, true);
      expect(results.map((r) => r.id)).toEqual([...DIAGNOSTIC_CHECK_IDS]);
      expect(failures(results)).toEqual([]);
      expect(found(results, 'journal_mode')?.detail).toBe('wal');
    }
    expect(warnings).toEqual([]);

    // The exam the user had chosen is untouched, and a new save works.
    expect(app.userExams.getCurrentExam()).toMatchObject({ exam: { examDate: '2027-03-01' } });
    expect(app.userExams.setExamDate('ptce', '2027-04-02', NOW + 1)).toEqual({ ok: true });
    expect(app.userExams.getCurrentExam()).toMatchObject({ exam: { examDate: '2027-04-02' } });
  });

  it('keeps what the app saved after Diagnostics when the app is opened again', async () => {
    await runDeviceDiagnostics(clock, true);
    app.userExams.saveExamSelection('ptce', '2027-05-03', NOW);
    await app.close();
    app = await openAppData({
      clock,
      newId,
      getExamConfig: () => undefined,
      accessPolicy: freeFormsOnlyPolicy,
    });
    expect(app.userExams.getCurrentExam()).toMatchObject({ exam: { examDate: '2027-05-03' } });
  });

  it('closes its own connection after every run', async () => {
    expect(phone().openConnections()).toBe(1);
    await runDeviceDiagnostics(clock, true);
    expect(phone().openConnections()).toBe(1);
  });

  it('cannot stop the app from saving, even if a check leaves a statement unfinished', async () => {
    const unfinished = sql`PRAGMA journal_mode`;
    const own = await openAppDatabaseConnection(DATABASE_NAME, { shared: false });
    own.db.get(unfinished);
    expect(app.userExams.setCurrentExam('ptce', NOW)).toEqual({ ok: true });
    await own.close();

    // Proof that this test sees the original bug: on the app's connection the same read blocks it.
    const same = await openAppDatabaseConnection();
    same.db.get(unfinished);
    expect(app.userExams.setCurrentExam('ptce', NOW)).toMatchObject({
      error: { code: 'database_error' },
    });
    await same.close();
    await app.close();
    app = await openAppData({
      clock,
      newId,
      getExamConfig: () => undefined,
      accessPolicy: freeFormsOnlyPolicy,
    });
  });
});

describe('the database error under a failed check', () => {
  const SECRETS = 'no room for dana@example.com with sb_secret_abc123 and code 483920';

  it('is shown and logged in development builds, without secrets', async () => {
    breakSaving(SECRETS);
    const results = await runDeviceDiagnostics(clock, true);
    expect(failures(results).map((r) => r.id)).toEqual(['round_trip']);
    const text = 'no room for [hidden] with [hidden] and code [hidden]';
    expect(found(results, 'round_trip')).toMatchObject({ reason: 'restore_failed', error: text });
    expect(warnings).toEqual([`[diagnostics] round_trip (restore_failed): ${text}`]);
  });

  it('is neither returned nor logged in production builds', async () => {
    breakSaving(SECRETS);
    const results = await runDeviceDiagnostics(clock, false);
    expect(found(results, 'round_trip')).toEqual({
      id: 'round_trip',
      passed: false,
      reason: 'restore_failed',
      detail: 'ptce',
    });
    expect(warnings).toEqual([]);
  });

  it('says why the database could not be opened', async () => {
    // With its log gone, the first migration runs again and meets the existing tables.
    phone().exec(DATABASE_NAME, 'ALTER TABLE __drizzle_migrations RENAME TO kept');
    extra.push(async () => {
      phone().exec(
        DATABASE_NAME,
        'DROP TABLE IF EXISTS __drizzle_migrations; ALTER TABLE kept RENAME TO __drizzle_migrations',
      );
    });
    const results = await runDeviceDiagnostics(clock, true);
    expect(found(results, 'database')).toMatchObject({
      reason: 'open_failed',
      error: expect.stringMatching(/already exists/) as unknown,
    });
    expect(warnings).toHaveLength(1);
    expect(phone().openConnections()).toBe(1);
  });
});

describe('databaseErrorText', () => {
  it('uses only the innermost message, on one line and cut short', () => {
    const inner = new Error(`database is\n  locked ${'x'.repeat(400)}`);
    const outer = new Error('Failed query: insert into t values (?)\nparams: private text', {
      cause: new Error('middle', { cause: inner }),
    });
    const text = databaseErrorText(outer);
    expect(text.startsWith('database is locked xxx')).toBe(true);
    expect(text).toHaveLength(MAX_ERROR_TEXT);
  });

  it.each([
    ['a Drizzle query error', new Error('Failed query: select 1\nparams: private text')],
    ['a Drizzle run error', new Error("Failed to run the query 'insert private text'")],
    ['an empty message', new Error('')],
    ['something that is not an error', 'private text'],
    ['nothing', null],
  ])('says there is no message for %s without a cause', (_label, error) => {
    expect(databaseErrorText(error)).toBe('no message from the database');
  });

  it('survives an error that is its own cause', () => {
    const error = new Error('round and round');
    error.cause = error;
    expect(databaseErrorText(error)).toBe('round and round');
  });
});
