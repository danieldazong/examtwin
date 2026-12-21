import devFlashcards from '@exams/ptce/dev/dev-flashcards.json';
import devForm from '@exams/ptce/dev/dev-form-1.json';
import devQuestions from '@exams/ptce/dev/dev-questions.json';
import { createAppData } from '@/data/appData';
import { createAccountService } from '@/data/backend/accountService';
import { createDevContentService } from '@/data/devContent';
import type { AccessPolicy } from '@/data/services/accessPolicy';
import { createAccountSwitch } from '@/data/sync/accountSwitch';
import { createSyncService } from '@/data/sync/syncService';

import { createFakeServer, FAKE_KEY, FAKE_URL } from '../backend/fakeServer';
import { memoryPhone } from '../backend/memoryStores';
import { getExamConfig, NOW } from './fixtures';
import { createTestDatabase, openTestDatabaseCopy, rows, type TestDatabase } from './testDb';

/*
 * The whole sync over real parts: the app's data layer on a real (sql.js) database, the real account
 * service and the real Supabase library. Only the server, the phone's storage, the clock, the app
 * state and the timers are fakes.
 */

export const EXAM = 'ptce';
export const OTHER_EXAM = 'fake';
export const USER = '11111111-1111-4111-8111-111111111111';
export const FIELD = 'fakefield';
export const SECOND = 1_000;
export const MINUTE = 60_000;

const allowAll: AccessPolicy = {
  canStartForm: () => ({ allowed: true }),
  canAccessSimulation: () => ({ allowed: true }),
};

/** Lets every waiting promise finish. Not setTimeout: Windows rounds each one up to about 15 ms. */
export const settle = async () => {
  for (let i = 0; i < 40; i += 1)
    await new Promise((resolve) => setImmediate(() => resolve(undefined)));
};

/** Random-looking but repeatable UUIDs, so they do not sort in the order they were made. */
function scatteredUuids(device: number): () => string {
  let n = 0;
  return () => {
    n += 1;
    const head = ((n * 2654435761) >>> 0).toString(16).padStart(8, '0');
    return `${head}-000${device}-4000-8000-${String(n).padStart(12, '0')}`;
  };
}

/** Timers that run when the test moves the clock. */
function fakeTimers(read: () => number) {
  const waiting = new Set<{ at: number; work: () => void }>();
  return {
    waiting,
    schedule(work: () => void, ms: number) {
      const timer = { at: read() + ms, work };
      waiting.add(timer);
      return () => {
        waiting.delete(timer);
      };
    },
    due: () => [...waiting].filter((t) => t.at <= read()).sort((a, b) => a.at - b.at),
  };
}

export interface SyncSetupOptions {
  /** Reuses a phone's database. */
  readonly database?: TestDatabase;
  /** The running app version (D69). */
  readonly appVersion?: string;
  /** False: a build without a backend. */
  readonly configured?: boolean;
  /** The phone's time at the start. */
  readonly now?: number;
  /** Another phone's server: both phones then share it. */
  readonly server?: ReturnType<typeof createFakeServer>;
  /** Reuses a phone's stored session, as when the app is opened again. */
  readonly storage?: ReturnType<typeof memoryPhone>;
  /** Another number on every phone, so that their ids differ. */
  readonly device?: number;
  /** False: the content was never loaded on this phone. */
  readonly content?: boolean;
}

let content: Promise<Uint8Array> | null = null;

/** A database with the development content loaded, built once per test file and copied per test. */
function contentDatabase(): Promise<Uint8Array> {
  content ??= createTestDatabase().then(({ db, raw }) => {
    createDevContentService({
      db,
      clock: () => NOW,
      getExamConfig,
      isDev: true,
      bundle: { ptce: { questions: devQuestions, forms: [devForm], flashcards: devFlashcards } },
    }).load();
    return raw.export();
  });
  return content;
}

export async function syncSetup(options: SyncSetupOptions = {}) {
  const database =
    options.database ??
    (options.content === false
      ? await createTestDatabase()
      : await openTestDatabaseCopy(await contentDatabase()));
  const { db, raw } = database;
  let now = options.now ?? NOW;
  let active = true;
  const watchers = new Set<(active: boolean) => void>();
  const appState = {
    isActive: () => active,
    subscribe(onChange: (value: boolean) => void) {
      watchers.add(onChange);
      return () => {
        watchers.delete(onChange);
      };
    },
  };
  const clock = () => now;
  const server = options.server ?? createFakeServer();
  if (options.server === undefined) server.setClock(clock);
  const phone = options.storage ?? memoryPhone();
  const account = createAccountService({
    config:
      options.configured === false
        ? { kind: 'off', reason: 'not_configured' }
        : { kind: 'on', url: FAKE_URL, publishableKey: FAKE_KEY },
    storage: phone.open(),
    fetch: server.fetch,
    clock,
    appState,
  });
  const data = createAppData(db, {
    clock,
    newId: scatteredUuids(options.device ?? 0),
    appVersion: options.appVersion ?? '1.0.0',
    getExamConfig,
    accessPolicy: allowAll,
  });
  const timers = fakeTimers(clock);
  const sync = createSyncService({
    store: data.syncStore,
    downloads: data.downloadStore,
    account,
    appState,
    clock,
    fieldId: FIELD,
    schedule: timers.schedule,
  });
  const accountSwitch = createAccountSwitch({
    account,
    sync,
    downloads: data.downloadStore,
    clock,
  });
  const stops: (() => void)[] = [];
  /** D77: how many times the app would have started again after a deleted account was cleared. */
  let restarts = 0;

  return {
    storage: phone,
    database,
    db,
    raw,
    data,
    server,
    account,
    accountSwitch,
    sync,
    timers,
    clock,
    /** Signs in and starts the sync, as AppBootstrap does. */
    async start() {
      stops.push(
        account.start(() => ({ fieldId: FIELD, currentExamId: null, examDate: null })),
        sync.start(),
        accountSwitch.watch(() => {
          restarts += 1;
        }),
      );
      await settle();
    },
    stop() {
      for (const stop of stops.splice(0)) stop();
    },
    restarts: () => restarts,
    /** Moves the clock without running any timer. */
    setNow(value: number) {
      now = value;
    },
    /** Moves the clock and runs the timers that become due, in order. */
    async advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const next = [...timers.waiting].sort((a, b) => a.at - b.at)[0];
        if (next === undefined || next.at > end) break;
        now = Math.max(now, next.at);
        timers.waiting.delete(next);
        next.work();
        await settle();
      }
      now = end;
      await settle();
    },
    async setActive(value: boolean) {
      active = value;
      for (const watcher of [...watchers]) watcher(value);
      await settle();
    },
    outbox: () =>
      rows(raw, 'SELECT * FROM outbox ORDER BY created_at, id').map((row) => ({
        ...row,
        payload: JSON.parse(String(row.payload_json)) as Record<string, unknown>,
      })) as (Record<string, unknown> & { payload: Record<string, unknown> })[],
    /** Requests that write a table, as "METHOD table", in order. */
    writes: () =>
      server.requests
        .filter((r) => r.method !== 'GET' && r.path.startsWith('/rest/v1/'))
        .map((r) => `${r.method} ${r.path.split('?')[0]!.replace('/rest/v1/', '')}`)
        .filter((write) => write !== 'POST profiles'),
  };
}

export type SyncPhone = Awaited<ReturnType<typeof syncSetup>>;
