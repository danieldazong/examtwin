import { jest } from '@jest/globals';

import type { BootstrapDeps } from '@/bootstrap/bootstrap';
import { bootstrap } from '@/bootstrap/bootstrap';
import type { Services } from '@/bootstrap/services';
import { loadFieldConfig, type ConfigRegistries } from '@/config/activeField';
import { createAppData, type OpenedAppData } from '@/data/appData';
import { freeFormsOnlyPolicy } from '@/data/services/accessPolicy';

import { createTestDatabase } from '../data/testDb';
import { fakeExamConfig, fakeFieldConfig } from '../fixtures/fakeExam.config';

/*
 * Real services for screen tests: the real start-up sequence (bootstrap) over an in-memory sql.js
 * database, a fake field with two exams and a clock the test controls. No exam-specific values.
 */

/** A second fake exam, so the picker has a choice to make. */
export const fakeExamTwo = {
  ...fakeExamConfig,
  id: 'fake2',
  name: 'Fake Two',
  fullName: 'Second Fake Exam',
  examBody: 'Second Fake Board',
  minutes: 45,
};

export const testRegistries: ConfigRegistries = {
  fields: { fakefield: { ...fakeFieldConfig, examIds: ['fake', 'fake2'] } },
  exams: { fake: fakeExamConfig, fake2: fakeExamTwo },
  defaultFieldId: 'fakefield',
};

/** An instant at a local wall-clock time, whatever the machine's time zone. */
export const localTime = (y: number, m: number, d: number, h = 10, min = 0, s = 0) =>
  new Date(y, m - 1, d, h, min, s).getTime();

/** A clock the test can move. */
export function testClock(start = localTime(2026, 12, 15)) {
  let now = start;
  return {
    read: () => now,
    set: (value: number) => {
      now = value;
    },
  };
}

export interface TestDepsOptions {
  readonly clock?: () => number;
  readonly isDev?: boolean;
  /** Saved before start-up, as if chosen on an earlier run. */
  readonly seed?: { readonly examId: string; readonly examDate?: string | null };
}

/** Start-up dependencies over a fresh in-memory database. deleteData empties it again. */
export async function createTestBootstrapDeps(options: TestDepsOptions = {}) {
  const { db, raw } = await createTestDatabase();
  const clock = options.clock ?? testClock().read;
  if (options.seed !== undefined) {
    const seeded = createAppData(db, {
      clock,
      newId: () => 'seed-id',
      getExamConfig: () => undefined,
      accessPolicy: freeFormsOnlyPolicy,
    });
    seeded.userExams.setCurrentExam(options.seed.examId, clock());
    const { examDate = null } = options.seed;
    if (examDate !== null) seeded.userExams.setExamDate(options.seed.examId, examDate, clock());
  }
  const deleteData = jest.fn(async (_opened: OpenedAppData) => {
    raw.run('DELETE FROM user_exams;');
  });
  const deps: BootstrapDeps = {
    loadField: () => loadFieldConfig('fakefield', testRegistries),
    openData: async (dataDeps) => ({
      ...createAppData(db, dataDeps),
      close: async () => undefined,
    }),
    deleteData,
    runDiagnostics: async () => [],
    clock,
    newId: () => 'test-id',
    accessPolicy: freeFormsOnlyPolicy,
    appInfo: { name: 'Test App', version: '9.8.7' },
    isDev: options.isDev ?? true,
    logDev: jest.fn<(message: string) => void>(),
  };
  return { deps, deleteData, raw };
}

/** Ready services (the outcome of a successful start-up), with an optional current exam. */
export async function createTestServices(
  options: TestDepsOptions & {
    readonly currentExam?: { readonly examId: string; readonly examDate?: string | null };
    readonly restart?: () => void;
  } = {},
): Promise<Services> {
  const { deps } = await createTestBootstrapDeps(options);
  const outcome = await bootstrap(deps, { restart: options.restart ?? (() => undefined) });
  if (outcome.kind !== 'ready') throw new Error(`test start-up failed: ${outcome.kind}`);
  const { services } = outcome;
  if (options.currentExam !== undefined) {
    const now = services.clock();
    const { examId, examDate = null } = options.currentExam;
    services.userExams.setCurrentExam(examId, now);
    if (examDate !== null) services.userExams.setExamDate(examId, examDate, now);
  }
  return services;
}
