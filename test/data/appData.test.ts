import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { freeFormsOnlyPolicy } from '@/data/services/accessPolicy';

import { fakeExamConfig } from '../fixtures/fakeExam.config';

/*
 * expo-sqlite and the device migrator are mocked here: this file checks how the app opens, closes
 * and deletes the database (order and cleanup), not SQLite itself, which test/data covers with
 * sql.js and the owner's Diagnostics check covers on the phone.
 */
const mockEvents: string[] = [];
const mockMigrate = jest.fn<() => Promise<void>>();

jest.mock('expo-sqlite', () => ({
  openDatabaseSync: (name: string) => {
    mockEvents.push(`open:${name}`);
    return {
      execSync: (sql: string) => mockEvents.push(`exec:${sql}`),
      closeAsync: async () => {
        mockEvents.push('close');
      },
    };
  },
  deleteDatabaseAsync: async (name: string) => {
    mockEvents.push(`delete:${name}`);
  },
}));
jest.mock('drizzle-orm/expo-sqlite', () => ({ drizzle: () => ({ fake: 'drizzle' }) }));
jest.mock('drizzle-orm/expo-sqlite/migrator', () => ({ migrate: () => mockMigrate() }));

// Imported after the mocks above are registered (jest.mock is hoisted).
/* eslint-disable import/first */
import { deleteLocalData, openAppData } from '@/data/appData';
import { openAppDatabaseConnection } from '@/data/db/client';
import { runDeviceDiagnostics } from '@/data/deviceDiagnostics';
/* eslint-enable import/first */

const deps = {
  clock: () => new Date(2026, 11, 15, 12).getTime(),
  newId: () => 'id-1',
  getExamConfig: (examId: string) => (examId === 'fake' ? fakeExamConfig : undefined),
  accessPolicy: freeFormsOnlyPolicy,
};

beforeEach(() => {
  mockEvents.length = 0;
  mockMigrate.mockReset();
  mockMigrate.mockResolvedValue(undefined);
});

describe('opening, closing and deleting the device database', () => {
  it('opens with WAL and foreign keys, then migrates', async () => {
    const opened = await openAppData(deps);
    expect(mockEvents).toEqual([
      'open:examtwin.db',
      'exec:PRAGMA journal_mode = WAL;',
      'exec:PRAGMA foreign_keys = ON;',
    ]);
    expect(mockMigrate).toHaveBeenCalledTimes(1);
    expect(typeof opened.userExams.getCurrentExam).toBe('function');
  });

  it('closes the connection again when a migration fails, and rethrows', async () => {
    mockMigrate.mockRejectedValue(new Error('migration 0001 failed'));
    await expect(openAppDatabaseConnection()).rejects.toThrow('migration 0001 failed');
    expect(mockEvents.at(-1)).toBe('close');
  });

  it('closes the connection before deleting the database file', async () => {
    const opened = await openAppData(deps);
    mockEvents.length = 0;
    await deleteLocalData(opened);
    expect(mockEvents).toEqual(['close', 'delete:examtwin.db']);
  });

  it('closes the diagnostics connection after a run, so the file can be deleted', async () => {
    // The fake database fails every check, so without the development build's error log.
    const results = await runDeviceDiagnostics(deps.clock, false);
    expect(results.length).toBeGreaterThan(0);
    expect(mockEvents.filter((event) => event.startsWith('open:'))).toHaveLength(1);
    expect(mockEvents.at(-1)).toBe('close');
  });
});
