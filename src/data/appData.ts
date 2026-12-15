import type { Clock } from '@/lib/clock';

import { deleteAppDatabase, openAppDatabaseConnection, type DatabaseConnection } from './db/client';
import type { AppDatabase } from './db/database';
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

/** What the data layer needs from the app to build its repositories and services. */
export interface AppDataDeps {
  readonly clock: Clock;
  readonly newId: IdGenerator;
  /** Returns the (untrusted) config of an exam id, or undefined if the exam is unknown. */
  readonly getExamConfig: (examId: string) => unknown;
  readonly accessPolicy: AccessPolicy;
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
}

/** AppData plus the way to close its database connection. */
export interface OpenedAppData extends AppData {
  close(): Promise<void>;
}

/** Builds the repositories and the session service on a database that is already open. */
export function createAppData(db: AppDatabase, deps: AppDataDeps): AppData {
  return {
    userExams: createUserExamRepository({ db }),
    attempts: createAttemptRepository({ db }),
    content: createContentRepository({
      db,
      clock: deps.clock,
      getExamConfig: deps.getExamConfig,
    }),
    outbox: createOutboxRepository({ db }),
    sessions: createExamSessionService({
      db,
      clock: deps.clock,
      newId: deps.newId,
      getExamConfig: deps.getExamConfig,
      accessPolicy: deps.accessPolicy,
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
