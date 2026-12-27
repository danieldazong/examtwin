import type { Clock } from '@/lib/clock';
import type { LocalCalendar } from '@/lib/dates';

import { deleteAppDatabase, openAppDatabaseConnection, type DatabaseConnection } from './db/client';
import type { AppDatabase } from './db/database';
import { bundledContent, createDevContentService, type DevContentService } from './devContent';
import type { IdGenerator } from './ids';
import { createAttemptRepository, type AttemptRepository } from './repositories/attemptRepository';
import { createContentRepository, type ContentRepository } from './repositories/contentRepository';
import { createOutboxRepository, type OutboxRepository } from './repositories/outboxRepository';
import {
  createUserExamRepository,
  type UserExamRepository,
} from './repositories/userExamRepository';
import type { AccessPolicy } from './services/accessPolicy';
import { createExamSessionService, type ExamSessionService } from './services/examSessionService';
import { createFlashcardService, type FlashcardService } from './services/flashcardService';
import { createPracticeService, type PracticeService } from './services/practiceService';
import { createProgressService, type ProgressService } from './services/progressService';
import { createReportService, type ReportService } from './services/reportService';
import { createDownloadStore, type DownloadStore } from './sync/downloadStore';
import { createSaveListeners, withSaveListener } from './sync/saveListeners';
import { createSyncStore, type SyncStore } from './sync/syncStore';

/** What the data layer needs from the app to build its repositories and services. */
export interface AppDataDeps {
  readonly clock: Clock;
  readonly newId: IdGenerator;
  /** The running app version: another one gives failed changes a new round (D69). */
  readonly appVersion?: string;
  /** Returns the (untrusted) config of an exam id, or undefined if the exam is unknown. */
  readonly getExamConfig: (examId: string) => unknown;
  readonly accessPolicy: AccessPolicy;
  /** True in development builds (__DEV__). Without it there is no development content service. */
  readonly isDev?: boolean;
  /** The user's local days for practice (default: the device time zone). Tests inject one. */
  readonly calendar?: LocalCalendar;
  /**
   * Tests only: what "@dev-content" should be. Defaults to what the bundle holds (the content, or
   * null from the stub; Jest always maps the alias to the stub).
   */
  readonly devContentBundle?: unknown;
}

/**
 * The repositories and services bound to one open database. Screens reach them through the
 * service container (useServices), never by importing src/data/db (D20).
 */
export interface AppData {
  readonly userExams: UserExamRepository;
  readonly attempts: AttemptRepository;
  readonly content: ContentRepository;
  readonly outbox: OutboxRepository;
  readonly sessions: ExamSessionService;
  /** Practice sets, the free daily limit and the Question of the Day (PROMPT 015). */
  readonly practice: PracticeService;
  /** Flashcard decks, study sessions, the free card limit and My cards (PROMPT 016). */
  readonly flashcards: FlashcardService;
  /** The Progress tab's data and the study streak, derived from stored activity (PROMPT 017). */
  readonly progress: ProgressService;
  /** "Report a problem" with a question (PROMPT 024.2, D82). */
  readonly reports: ReportService;
  /** Load and remove development content (D33). Null outside development builds. */
  readonly devContent: DevContentService | null;
  /** The sync's side of this database (PROMPT 021). Only the sync service uses it. */
  readonly syncStore: SyncStore;
  /** The download's side of it (PROMPT 022). Only the sync and the account switch use it. */
  readonly downloadStore: DownloadStore;
}

/** AppData plus the way to close its database connection. */
export interface OpenedAppData extends AppData {
  close(): Promise<void>;
}

/** Builds the repositories and the session service on a database that is already open. */
export function createAppData(plainDb: AppDatabase, deps: AppDataDeps): AppData {
  // Everything the app saves goes through `db`, so the sync hears about it (PROMPT 021).
  const saves = createSaveListeners();
  const db = withSaveListener(plainDb, saves.notify);
  const sessions = createExamSessionService({
    db,
    clock: deps.clock,
    newId: deps.newId,
    getExamConfig: deps.getExamConfig,
    accessPolicy: deps.accessPolicy,
  });
  const practice = createPracticeService({
    db,
    clock: deps.clock,
    newId: deps.newId,
    getExamConfig: deps.getExamConfig,
    accessPolicy: deps.accessPolicy,
    sessions,
    calendar: deps.calendar,
  });
  const flashcards = createFlashcardService({
    db,
    clock: deps.clock,
    newId: deps.newId,
    getExamConfig: deps.getExamConfig,
    accessPolicy: deps.accessPolicy,
    practice,
    calendar: deps.calendar,
  });
  return {
    userExams: createUserExamRepository({ db, newId: deps.newId }),
    attempts: createAttemptRepository({ db }),
    content: createContentRepository({
      db,
      clock: deps.clock,
      getExamConfig: deps.getExamConfig,
    }),
    outbox: createOutboxRepository({ db }),
    sessions,
    practice,
    flashcards,
    progress: createProgressService({
      db,
      clock: deps.clock,
      getExamConfig: deps.getExamConfig,
      sessions,
      flashcards,
      calendar: deps.calendar,
    }),
    reports: createReportService({
      db,
      clock: deps.clock,
      newId: deps.newId,
      content: createContentRepository({
        db,
        clock: deps.clock,
        getExamConfig: deps.getExamConfig,
      }),
      practice,
    }),
    devContent:
      deps.isDev === true
        ? createDevContentService({
            db,
            clock: deps.clock,
            getExamConfig: deps.getExamConfig,
            isDev: true,
            bundle: deps.devContentBundle === undefined ? bundledContent : deps.devContentBundle,
          })
        : null,
    syncStore: createSyncStore({
      db: plainDb,
      newId: deps.newId,
      getExamConfig: deps.getExamConfig,
      sessions,
      saves,
      appVersion: deps.appVersion ?? 'unknown',
    }),
    downloadStore: createDownloadStore({
      db: plainDb,
      newId: deps.newId,
      getExamConfig: deps.getExamConfig,
      appVersion: deps.appVersion ?? 'unknown',
    }),
  };
}

/** Opens the on-device database (running migrations) and builds AppData on it. */
export async function openAppData(deps: AppDataDeps): Promise<OpenedAppData> {
  const connection: DatabaseConnection = await openAppDatabaseConnection();
  return { ...createAppData(connection.db, deps), close: connection.close };
}

/**
 * Deletes all local data (developer builds only, "Reset local data"): closes the given connection,
 * then deletes the database file. The next start-up creates a fresh database.
 */
export async function deleteLocalData(opened: OpenedAppData): Promise<void> {
  await opened.close();
  await deleteAppDatabase();
}
