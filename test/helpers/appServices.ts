import devFlashcards from '@exams/ptce/dev/dev-flashcards.json';
import devForm from '@exams/ptce/dev/dev-form-1.json';
import devQuestions from '@exams/ptce/dev/dev-questions.json';
import { jest } from '@jest/globals';

import type { BootstrapDeps } from '@/bootstrap/bootstrap';
import { bootstrap } from '@/bootstrap/bootstrap';
import type { Services } from '@/bootstrap/services';
import { defaultRegistries, loadFieldConfig, type ConfigRegistries } from '@/config/activeField';
import { createAppData, type OpenedAppData } from '@/data/appData';
import { freeFormsOnlyPolicy, type AccessPolicy } from '@/data/services/accessPolicy';

import type { AccountService, AppStateSource } from '@/data/backend/accountService';

import { fakeBank, sequentialUuids } from '../data/fixtures';
import { createTestDatabase, type TestDatabase } from '../data/testDb';
import { fakeExamConfig, fakeFieldConfig } from '../fixtures/fakeExam.config';
import { fakeAccount } from './account';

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
  /**
   * What "@dev-content" should hold (Jest maps the alias to the stub, null). Pass the real dev
   * content, imported as JSON, to test loading it.
   */
  readonly devContent?: unknown;
  /** Replaces the default account, which has no backend (PROMPT 020). */
  readonly account?: AccountService;
  /** Replaces the default app state: always in the foreground (PROMPT 021). */
  readonly appState?: AppStateSource;
  /** Replaces the default access policy (free forms only, D25). */
  readonly accessPolicy?: AccessPolicy;
  /**
   * 'pharmacy' runs with the shipped field and exam configs (the PTCE), for tests that check the
   * real config values; the default is the fake field with two fake exams.
   */
  readonly field?: 'fake' | 'pharmacy';
  /** Saved before start-up, as if chosen on an earlier run. */
  readonly seed?: { readonly examId: string; readonly examDate?: string | null };
  /**
   * Loads devContent through the real development content service before start-up, as if
   * Settings > Developer had loaded it on an earlier run (faster than going through the screen).
   */
  readonly preloadDevContent?: boolean;
  /**
   * Reuses a database from an earlier render instead of a fresh one, to simulate the app being
   * closed and opened again on the same phone (PROMPT 014 full-journey test).
   */
  readonly database?: TestDatabase;
}

/** How many times a test opened the app again on an existing database. */
let reopened = 0;

/** Start-up dependencies over a fresh in-memory database. deleteData empties it again. */
export async function createTestBootstrapDeps(options: TestDepsOptions = {}) {
  const { db, raw } = options.database ?? (await createTestDatabase());
  const clock = options.clock ?? testClock().read;
  if (options.seed !== undefined) {
    const seeded = createAppData(db, {
      clock,
      newId: () => 'eeeeeeee-0000-4000-8000-000000000001',
      getExamConfig: () => undefined,
      accessPolicy: freeFormsOnlyPolicy,
    });
    seeded.userExams.setCurrentExam(options.seed.examId, clock());
    const { examDate = null } = options.seed;
    if (examDate !== null) seeded.userExams.setExamDate(options.seed.examId, examDate, clock());
  }
  const loaded =
    options.field === 'pharmacy'
      ? loadFieldConfig('pharmacy', defaultRegistries)
      : loadFieldConfig('fakefield', testRegistries);
  if (options.preloadDevContent === true) {
    const byId = new Map(loaded.exams.map((exam) => [exam.id, exam]));
    const data = createAppData(db, {
      clock,
      newId: sequentialUuids(),
      getExamConfig: (examId) => byId.get(examId),
      accessPolicy: freeFormsOnlyPolicy,
      isDev: true,
      devContentBundle: options.devContent,
    });
    if (data.devContent === null) throw new Error('test set-up: no development content service');
    data.devContent.load();
  }
  const deleteData = jest.fn(async (_opened: OpenedAppData) => {
    raw.run('DELETE FROM user_exams;');
  });
  const deps: BootstrapDeps = {
    loadField: () => loaded,
    openData: async (dataDeps) => ({
      ...createAppData(
        db,
        options.devContent === undefined
          ? dataDeps
          : { ...dataDeps, devContentBundle: options.devContent },
      ),
      close: async () => undefined,
    }),
    deleteData,
    runDiagnostics: async () => [],
    clock,
    // Real ids are random; an app opened again must not repeat the first run's ids either.
    newId: sequentialUuids(options.database === undefined ? 0 : (reopened += 1)),
    accessPolicy: options.accessPolicy ?? freeFormsOnlyPolicy,
    account: options.account ?? fakeAccount().account,
    appState: options.appState ?? { isActive: () => true, subscribe: () => () => undefined },
    appInfo: { name: 'Test App', version: '9.8.7' },
    isDev: options.isDev ?? true,
    logDev: jest.fn<(message: string) => void>(),
  };
  return { deps, deleteData, raw, db };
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

/**
 * Development content for the fake exam: its synthetic questions as drafts and form 1 only (free),
 * so a test can load it through Settings > Developer as the PTCE dev content is loaded on a phone.
 */
export function fakeDevContent() {
  const bank = fakeBank();
  return {
    fake: {
      questions: bank.questions.map((q) => ({ ...q, status: 'draft', reviewed_by: '' })),
      forms: [bank.forms[0]!],
    },
  };
}

/** The real PTCE development content, imported directly as JSON (Jest maps the alias to null). */
export const ptceDevContent = {
  ptce: { questions: devQuestions, forms: [devForm], flashcards: devFlashcards },
};
