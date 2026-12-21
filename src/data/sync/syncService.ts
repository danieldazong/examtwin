import type { Clock } from '@/lib/clock';

import type { AccountService, AppStateSource } from '../backend/accountService';
import type { ServerAnswer, ServerPort } from '../backend/serverPort';
import {
  backoffMs,
  OUTBOX_MAX_BACKOFF_MS,
  type FailedChange,
  type OutboxFailureGroup,
} from '../repositories/outboxRepository';
import {
  ATTEMPT_COLUMNS,
  attemptRowOf,
  flashcardReviewRowOf,
  hasNewerAnswers,
  parseServerAttempt,
  parseServerProfile,
  personalCardRemovalOf,
  personalCardRowOf,
  practiceAnswerRowOf,
  PROFILE_COLUMNS,
  profileRowOf,
  rowVersion,
  type ServerRow,
} from './serverRows';
import type { ApplyOutcome, OutboxEvent, SendableEvent, SentRef, SyncStore } from './syncStore';

/*
 * Sends the outbox to the server (PROMPT 021, D4, D61, D62). One run at a time, oldest first, on app
 * start, when the app comes to the foreground and 5 seconds after the last local save. Nothing here
 * ever blocks the app: without a connection the events simply wait.
 */

export const SAVE_DEBOUNCE_MS = 5_000;
/** A finished simulation is large, so few travel in one request. */
export const ATTEMPTS_PER_REQUEST = 5;

/** The one line Settings > Account shows. */
export type BackupStatus =
  /** No backend, or nothing to say yet. */
  | { readonly kind: 'none' }
  | { readonly kind: 'backed_up'; readonly at: number }
  | { readonly kind: 'waiting'; readonly count: number }
  /** Changes are waiting and the last try found no connection. */
  | { readonly kind: 'paused' }
  /** These changes were refused and stay on the phone. */
  | { readonly kind: 'failed'; readonly count: number };

/** Counts, times and codes only: no payload. */
export interface BackupDiagnostics {
  readonly pending: number;
  readonly sent: number;
  readonly failed: number;
  readonly lastSentAt: number | null;
  readonly failures: readonly OutboxFailureGroup[];
  /** The failed changes one by one, with their rounds and next retry (D69). */
  readonly failedChanges: readonly FailedChange[];
  /** Why the last run stopped before it was done, or null. */
  readonly paused: Problem | null;
}

export interface SyncService {
  /** Starts sending in the background. Returns at once; the returned function stops it. */
  start(): () => void;
  /** Stops at once: a request on its way is left alone and its answer is not used. */
  stop(): void;
  /** "Try again": every failed change waits again, with new rounds, and is sent now (D69). */
  retryFailed(): void;
  getStatus(): BackupStatus;
  /** Calls back whenever the status may have changed; returns the function that stops it. */
  subscribe(listener: () => void): () => void;
  diagnostics(): BackupDiagnostics;
}

export interface SyncServiceDeps {
  readonly store: SyncStore;
  readonly account: Pick<AccountService, 'getState' | 'serverPort' | 'profileSaveFailed'>;
  readonly appState: AppStateSource;
  readonly clock: Clock;
  readonly fieldId: string;
  /** Runs `work` after `ms`; returns the function that cancels it. Tests pass their own. */
  readonly schedule?: (work: () => void, ms: number) => () => void;
}

/** Why a run stopped early; it is tried again after a wait. server_update: a migration is missing. */
export type Problem = 'connection' | 'server' | 'server_update' | 'storage';
type Outcome = 'done' | 'stopped' | Problem;

/** An answer that says nothing about the events themselves. */
const PROBLEMS: Record<'connection' | 'temporary' | 'not_ready', Problem> = {
  connection: 'connection',
  temporary: 'server',
  not_ready: 'server_update',
};

interface Prepared {
  readonly ref: SentRef;
  readonly event: OutboxEvent;
  readonly row: ServerRow;
}

const NONE: BackupStatus = { kind: 'none' };
const EMPTY: BackupDiagnostics = {
  pending: 0,
  sent: 0,
  failed: 0,
  lastSentAt: null,
  failures: [],
  failedChanges: [],
  paused: null,
};

function scheduleTimer(work: () => void, ms: number): () => void {
  const timer = setTimeout(work, ms);
  return () => clearTimeout(timer);
}

/** Splits a batch into requests: neighbours of one type travel together, so the order is kept. */
export function groupEvents(events: readonly SendableEvent[]): SendableEvent[][] {
  const groups: SendableEvent[][] = [];
  for (const item of events) {
    const group = groups.at(-1);
    const type = item.event.eventType;
    // A profile update or a card removal changes one row, so each is its own request.
    const limit =
      type === 'attempt.snapshot'
        ? ATTEMPTS_PER_REQUEST
        : type === 'profile.update' || type === 'personal_card.remove'
          ? 1
          : Infinity;
    const fits = group !== undefined && group[0]?.event.eventType === type && group.length < limit;
    if (fits) group.push(item);
    else groups.push([item]);
  }
  return groups;
}

export function createSyncService(deps: SyncServiceDeps): SyncService {
  const { store, account, appState, clock, fieldId } = deps;
  const schedule = deps.schedule ?? scheduleTimer;
  const listeners = new Set<() => void>();

  /** The current start(); a stopped one never touches the database again. */
  let session: { stopped: boolean; readonly stop: () => void } | null = null;
  let running = false;
  let again = false;
  let failures = 0;
  let retryAt = 0;
  let problem: Problem | null = null;
  let status: BackupStatus | null = null;
  let cancelDebounce = () => undefined as void;
  let cancelRetry = () => undefined as void;

  function changed(): void {
    status = null;
    for (const listener of [...listeners]) listener();
  }

  // One event to one row -----------------------------------------------------------------------

  function rowOf(event: OutboxEvent, userId: string): ServerRow | null {
    switch (event.eventType) {
      case 'practice.answer':
        return practiceAnswerRowOf(event, userId);
      case 'flashcard.review':
        return flashcardReviewRowOf(event, userId);
      case 'personal_card.add':
        return personalCardRowOf(event, userId, store.cardRemovedAt(event.cardId));
      case 'personal_card.remove':
        return personalCardRemovalOf(event);
      case 'attempt.snapshot': {
        const attempt = store.readAttempt(event.attemptId);
        return attempt === null ? null : attemptRowOf(attempt, userId);
      }
      case 'profile.update':
        return profileRowOf(event, userId, fieldId);
    }
  }

  function write(
    port: ServerPort,
    type: OutboxEvent['eventType'],
    rows: readonly ServerRow[],
  ): Promise<ServerAnswer> {
    const [first] = rows as readonly [ServerRow, ...ServerRow[]];
    switch (type) {
      case 'practice.answer':
        return port.addNew('practice_answers', rows);
      case 'flashcard.review':
        return port.addNew('flashcard_reviews', rows);
      case 'personal_card.add':
        return port.addNew('personal_cards', rows);
      case 'personal_card.remove':
        return port.removeCard(first as ServerRow & { deleted_at: string });
      case 'attempt.snapshot':
        return port.saveAttempts(rows);
      case 'profile.update':
        return port.saveProfile(first);
    }
  }

  // Sending ------------------------------------------------------------------------------------

  async function sendGroup(
    port: ServerPort,
    group: readonly SendableEvent[],
    own: { readonly stopped: boolean },
  ): Promise<Outcome> {
    const prepared: Prepared[] = [];
    for (const { id, revision, event } of group) {
      const ref = { id, revision };
      const row = rowOf(event, port.userId);
      if (row === null) store.markRefused(ref, 'bad_payload', clock());
      else prepared.push({ ref, event, row });
    }
    return prepared.length === 0 ? 'done' : deliver(port, prepared, own);
  }

  /** One request. If the server refuses several rows at once, each is sent alone to find the bad one. */
  async function deliver(
    port: ServerPort,
    items: readonly Prepared[],
    own: { readonly stopped: boolean },
  ): Promise<Outcome> {
    const [first] = items as readonly [Prepared, ...Prepared[]];
    const type = first.event.eventType;
    const answer = await write(
      port,
      type,
      items.map((item) => item.row),
    );
    if (own.stopped) return 'stopped';
    if (!answer.ok) {
      if (answer.kind !== 'refused') return PROBLEMS[answer.kind];
      if (items.length === 1) {
        store.markRefused(first.ref, answer.code, clock());
        return 'done';
      }
      for (const item of items) {
        const outcome = await deliver(port, [item], own);
        if (outcome !== 'done') return outcome;
      }
      return 'done';
    }
    const guarded = type === 'attempt.snapshot' || type === 'profile.update';
    const stored = new Set(answer.rows.map((row) => rowVersionId(row)));
    const accepted = guarded ? items.filter((item) => stored.has(item.row.id)) : items;
    store.markSent(
      accepted.map((item) => item.ref),
      clock(),
    );
    const ignored = items.filter((item) => !accepted.includes(item));
    return ignored.length === 0 ? 'done' : reconcile(port, type, ignored, own);
  }

  /**
   * D61: the server ignored these because of their revision, so it holds the same one or a newer one.
   * Its rows are read and never assumed: a newer one replaces the local copy.
   */
  async function reconcile(
    port: ServerPort,
    type: OutboxEvent['eventType'],
    items: readonly Prepared[],
    own: { readonly stopped: boolean },
  ): Promise<Outcome> {
    const attempts = type === 'attempt.snapshot';
    const answer = await port.read(
      attempts ? 'attempts' : 'profiles',
      attempts ? ATTEMPT_COLUMNS : PROFILE_COLUMNS,
      items.map((item) => item.row.id),
    );
    if (own.stopped) return 'stopped';
    if (!answer.ok && answer.kind !== 'refused') return PROBLEMS[answer.kind];
    for (const item of items) {
      const now = clock();
      if (!answer.ok) {
        store.markRefused(item.ref, answer.code, now);
        continue;
      }
      const copy = answer.rows.find((row) => rowVersionId(row) === item.row.id);
      const version = rowVersion(copy);
      const sent = Number(item.row.revision);
      if (version === null) store.markRefused(item.ref, 'not_on_server', now);
      else if (version.revision === sent) store.markSent([item.ref], now);
      else if (version.revision < sent) store.markRefused(item.ref, 'revision_conflict', now);
      else if (applyCopy(attempts, item.ref, copy, now) === 'unusable') {
        store.markRefused(item.ref, 'server_copy_unusable', now);
      }
    }
    return 'done';
  }

  function applyCopy(attempts: boolean, ref: SentRef, copy: unknown, now: number): ApplyOutcome {
    if (attempts) {
      if (hasNewerAnswers(copy)) {
        // Another phone with a newer app sent more than this one can read. The local copy stays, and
        // there is nothing to report: the server holds the newer one (D71).
        store.markSent([ref], now);
        return 'applied';
      }
      const attempt = parseServerAttempt(copy);
      return attempt === null ? 'unusable' : store.applyAttempt(ref, attempt, now);
    }
    const profile = parseServerProfile(copy);
    return profile === null ? 'unusable' : store.applyProfile(ref, profile, fieldId, now);
  }

  /** Sends everything that is due. Asks for the account only when there is something to send. */
  async function drain(own: { readonly stopped: boolean }): Promise<Outcome> {
    store.queueFirstProfile(clock());
    for (;;) {
      const { events, invalid } = store.next(clock());
      for (const ref of invalid) store.markRefused(ref, 'bad_payload', clock());
      if (events.length === 0 && invalid.length === 0) return 'done';
      if (events.length === 0) continue;
      const port = await account.serverPort();
      if (own.stopped) return 'stopped';
      if (port === null) return account.profileSaveFailed() ? 'server' : 'connection';
      for (const group of groupEvents(events)) {
        const outcome = await sendGroup(port, group, own);
        if (outcome !== 'done') return outcome;
        failures = 0;
        problem = null;
        changed();
      }
    }
  }

  // When to send -------------------------------------------------------------------------------

  /** Failed changes wait again (D69). If the database refuses, the next foreground tries again. */
  function revive(which: 'due' | 'all'): void {
    try {
      if (store.reviveFailed(which, clock()) > 0) changed();
    } catch {
      // They stay failed, and stay counted on the Account line.
    }
  }

  /** `force`: the app came to the foreground, so the connection may be back before the wait is over. */
  function run(force: boolean): void {
    const own = session;
    if (own === null) return;
    if (force) revive('due');
    if (running) {
      again = true;
      return;
    }
    // Longer than any wait means that the phone's clock was set back since.
    const wait = retryAt - clock();
    const waiting = wait > 0 && wait <= OUTBOX_MAX_BACKOFF_MS;
    if (waiting && !(force && problem === 'connection')) {
      planRetry();
      return;
    }
    running = true;
    void drain(own)
      .catch((): Outcome => 'storage')
      .then((outcome) => {
        running = false;
        const rerun = again;
        again = false;
        if (own.stopped) {
          // Started again while the old run was still waiting for an answer.
          if (session !== null) run(false);
          return;
        }
        if (outcome === 'done' || outcome === 'stopped') {
          failures = 0;
          retryAt = 0;
          problem = null;
        } else {
          failures += 1;
          retryAt = clock() + backoffMs(failures);
          problem = outcome;
        }
        changed();
        if (rerun) run(false);
        else planRetry();
      });
  }

  /** One timer for the next try: after a failed run, or when a refused event may be tried again. */
  function planRetry(): void {
    cancelRetry();
    if (session === null || !appState.isActive()) return;
    const at = problem === null ? readNextAttempt() : retryAt;
    if (at === null) return;
    const wait = Math.min(Math.max(at - clock(), 1_000), OUTBOX_MAX_BACKOFF_MS);
    cancelRetry = schedule(() => run(false), wait);
  }

  function readNextAttempt(): number | null {
    try {
      return store.counts().nextAttemptAt;
    } catch {
      return null;
    }
  }

  function onSaved(): void {
    changed();
    cancelDebounce();
    cancelDebounce = schedule(() => run(false), SAVE_DEBOUNCE_MS);
  }

  function computeStatus(): BackupStatus {
    if (account.getState().kind === 'off') return NONE;
    let counts: ReturnType<SyncStore['counts']>;
    try {
      counts = store.counts();
    } catch {
      // The database is closed (Reset local data) or busy: nothing is known, so nothing is claimed.
      return NONE;
    }
    if (counts.pending > 0) {
      return problem === 'connection'
        ? { kind: 'paused' }
        : { kind: 'waiting', count: counts.pending };
    }
    if (counts.failed > 0) return { kind: 'failed', count: counts.failed };
    return counts.lastSentAt === null ? NONE : { kind: 'backed_up', at: counts.lastSentAt };
  }

  function stop(): void {
    session?.stop();
  }

  return {
    start() {
      if (session !== null || account.getState().kind === 'off') return stop;
      const stopSaved = store.onSaved(onSaved);
      const stopAppState = appState.subscribe((active) => {
        if (active) run(true);
        else cancelRetry();
      });
      const own = {
        stopped: false,
        stop() {
          own.stopped = true;
          session = null;
          stopSaved();
          stopAppState();
          cancelDebounce();
          cancelRetry();
        },
      };
      session = own;
      if (appState.isActive()) run(true);
      return stop;
    },
    stop,

    retryFailed() {
      if (session === null) return;
      revive('all');
      retryAt = 0;
      run(false);
    },

    getStatus() {
      status ??= computeStatus();
      return status;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    diagnostics() {
      try {
        const { pending, sent, failed, lastSentAt } = store.counts();
        return {
          pending,
          sent,
          failed,
          lastSentAt,
          failures: store.failures(),
          failedChanges: store.failedChanges(),
          paused: problem,
        };
      } catch {
        return EMPTY;
      }
    },
  };
}

function rowVersionId(row: unknown): string | null {
  const id = (row as { id?: unknown } | null)?.id;
  return typeof id === 'string' ? id : null;
}
