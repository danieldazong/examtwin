import type { ExamConfig } from '@/config/schemas/examConfig';
import type { FieldConfig } from '@/config/schemas/fieldConfig';
import type { AppData } from '@/data/appData';
import type { AccountService } from '@/data/backend/accountService';
import type { DiagnosticResult } from '@/data/diagnostics';
import type { IdGenerator } from '@/data/ids';
import type { AccessPolicy } from '@/data/services/accessPolicy';
import type { AccountSwitch } from '@/data/sync/accountSwitch';
import type { SyncService } from '@/data/sync/syncService';
import type { Clock } from '@/lib/clock';

/** The app's name and version, from the app config (app.json). */
export interface AppInfo {
  readonly name: string;
  readonly version: string;
}

/**
 * Everything screens may use, provided by the service container (useServices). Screens never
 * import src/data/db or read the device clock themselves (D20, D29).
 */
export interface Services extends Omit<AppData, 'syncStore' | 'downloadStore'> {
  readonly clock: Clock;
  readonly newId: IdGenerator;
  readonly accessPolicy: AccessPolicy;
  /** Who the app is signed in as, and saving progress with an email (PROMPT 020). */
  readonly account: AccountService;
  /** Sends the user's progress to the server and says how that stands (PROMPT 021). */
  readonly backup: SyncService;
  /** Signing in to an existing account and signing out (PROMPT 022). */
  readonly accountSwitch: AccountSwitch;
  /** Starts the app again at first-run routing, on the data that is now on the phone. */
  restartApp(): Promise<void>;
  /** The active field and its validated exams, in config order. */
  readonly field: FieldConfig;
  readonly exams: readonly ExamConfig[];
  /** The validated config of an exam in this field, or undefined. */
  getExamConfig(examId: string): ExamConfig | undefined;
  readonly appInfo: AppInfo;
  /** Developer diagnostics against the device database (PROMPT 008). */
  runDiagnostics(): Promise<readonly DiagnosticResult[]>;
  /**
   * Deletes all local data and restarts at first-run routing. Only present in development builds;
   * null in production, so no production screen can call it.
   */
  readonly resetLocalData: (() => Promise<void>) | null;
}
