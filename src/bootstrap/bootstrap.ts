import type { LoadedFieldConfig } from '@/config/activeField';
import type { ExamConfig } from '@/config/schemas/examConfig';
import type { AppDataDeps, OpenedAppData } from '@/data/appData';
import type { AccountService, AppStateSource } from '@/data/backend/accountService';
import type { DiagnosticResult } from '@/data/diagnostics';
import type { IdGenerator } from '@/data/ids';
import type { AccessPolicy } from '@/data/services/accessPolicy';
import { createAccountSwitch } from '@/data/sync/accountSwitch';
import { createSyncService } from '@/data/sync/syncService';
import type { Clock } from '@/lib/clock';

import type { AppInfo, Services } from './services';

/** Everything the start-up sequence needs. The defaults are in ./defaults; tests pass fakes. */
export interface BootstrapDeps {
  readonly loadField: () => LoadedFieldConfig;
  readonly openData: (deps: AppDataDeps) => Promise<OpenedAppData>;
  readonly deleteData: (opened: OpenedAppData) => Promise<void>;
  readonly runDiagnostics: (clock: Clock) => Promise<readonly DiagnosticResult[]>;
  readonly clock: Clock;
  readonly newId: IdGenerator;
  readonly accessPolicy: AccessPolicy;
  /** Guest sign-in and saving progress with an email (PROMPT 020). Started by AppBootstrap. */
  readonly account: AccountService;
  /** Whether the app is in the foreground: the sync sends only then (PROMPT 021). */
  readonly appState: AppStateSource;
  readonly appInfo: AppInfo;
  /** True in development builds (__DEV__). Controls error details, logging and Reset. */
  readonly isDev: boolean;
  /** Development-only log for start-up failures. Never called in production. */
  readonly logDev: (message: string) => void;
}

export type BootstrapOutcome =
  | { readonly kind: 'ready'; readonly services: Services }
  /** The bundled config is invalid: fatal, retrying cannot help. */
  | { readonly kind: 'config_error'; readonly devDetail: string | null }
  /** The database could not be opened or migrated: Retry may help. */
  | { readonly kind: 'database_error'; readonly devDetail: string | null };

export interface BootstrapOptions {
  /** Runs start-up again: after "Reset local data", signing in and signing out. */
  readonly restart: () => void;
}

function describe(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

/**
 * The start-up sequence after fonts (PROMPT 010): load and validate the active field, open the
 * database and run migrations, then build the service container. Never throws: every failure
 * becomes an outcome the root layout can show. Error details exist only in development builds.
 */
export async function bootstrap(
  deps: BootstrapDeps,
  options: BootstrapOptions,
): Promise<BootstrapOutcome> {
  const detail = (stage: string, error: unknown): string | null => {
    if (!deps.isDev) return null;
    const text = `${stage}: ${describe(error)}`;
    deps.logDev(`[startup] ${text}`);
    return text;
  };

  let loaded: LoadedFieldConfig;
  try {
    loaded = deps.loadField();
  } catch (error) {
    return { kind: 'config_error', devDetail: detail('config', error) };
  }

  const byId = new Map<string, ExamConfig>(loaded.exams.map((exam) => [exam.id, exam]));
  const getExamConfig = (examId: string) => byId.get(examId);

  let opened: OpenedAppData;
  try {
    opened = await deps.openData({
      clock: deps.clock,
      newId: deps.newId,
      appVersion: deps.appInfo.version,
      getExamConfig,
      accessPolicy: deps.accessPolicy,
      isDev: deps.isDev,
    });
  } catch (error) {
    return { kind: 'database_error', devDetail: detail('database', error) };
  }

  const { close: _close, syncStore, downloadStore, ...data } = opened;
  const backup = createSyncService({
    store: syncStore,
    downloads: downloadStore,
    account: deps.account,
    appState: deps.appState,
    clock: deps.clock,
    fieldId: loaded.field.id,
  });
  const services: Services = {
    ...data,
    clock: deps.clock,
    newId: deps.newId,
    accessPolicy: deps.accessPolicy,
    account: deps.account,
    backup,
    accountSwitch: createAccountSwitch({
      account: deps.account,
      sync: backup,
      downloads: downloadStore,
      clock: deps.clock,
    }),
    restartApp: async () => {
      backup.stop();
      // Start-up opens the database again. If closing it fails, the same connection is used.
      await opened.close().catch(() => undefined);
      options.restart();
    },
    field: loaded.field,
    exams: loaded.exams,
    getExamConfig,
    appInfo: deps.appInfo,
    runDiagnostics: () => deps.runDiagnostics(deps.clock),
    resetLocalData: deps.isDev
      ? async () => {
          // Nothing may use the database while it is deleted.
          backup.stop();
          try {
            await deps.deleteData(opened);
          } catch (error) {
            backup.start();
            throw error;
          }
          options.restart();
        }
      : null,
  };
  return { kind: 'ready', services };
}
