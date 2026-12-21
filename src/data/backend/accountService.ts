import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

import type { Clock } from '@/lib/clock';
import { maskEmail } from '@/lib/maskEmail';

import { codeRequestError, emailErrorCode, type EmailErrorCode } from './authErrors';
import { createBackendClient, SESSION_STORAGE_KEY } from './client';
import type { BackendConfig, BackendOffReason } from './config';
import { answered, createServerPort, type ServerPort } from './serverPort';
import type { EncryptedStorage } from './sessionStorage';

/** Who the app is signed in as. Never holds a token or a full email address. */
export type AccountState =
  /** No backend in this build: everything stays on the phone. */
  | { readonly kind: 'off'; readonly reason: BackendOffReason }
  /** No session yet: not tried, trying, or waiting for the next try. */
  | { readonly kind: 'signed_out' }
  | { readonly kind: 'guest'; readonly userId: string }
  | { readonly kind: 'email'; readonly userId: string; readonly maskedEmail: string };

/** The first profile row (D61: revision 1). Later changes are sent by src/data/sync (PROMPT 021). */
export interface ProfileSeed {
  readonly fieldId: string;
  readonly currentExamId: string | null;
  /** ISO calendar date, or null. */
  readonly examDate: string | null;
}

export type EmailStepResult =
  { readonly ok: true } | { readonly ok: false; readonly code: EmailErrorCode };

/**
 * stored: the server has the request to delete this account. not_stored: it has not, so nothing will be
 * deleted. gone: the account does not exist any more.
 */
export type DeletionRequest = 'stored' | 'not_stored' | 'gone';

export interface BackendDiagnostics {
  /** Why the backend is off, or null when it is configured. */
  readonly offReason: BackendOffReason | null;
  /** Null when there is no key to judge. */
  readonly keySafe: boolean | null;
  readonly session: 'none' | 'guest' | 'email';
  /** The first 8 characters of the user id, or null. */
  readonly userIdStart: string | null;
  /** The last successful answer since the app was opened, epoch ms, or null. */
  readonly lastContactAt: number | null;
  readonly profileReadable: boolean;
}

/** The part of React Native's AppState the service needs. */
export interface AppStateSource {
  isActive(): boolean;
  /** Calls back on every change; returns the function that stops it. */
  subscribe(onChange: (active: boolean) => void): () => void;
}

export interface AccountServiceDeps {
  readonly config: BackendConfig;
  readonly storage: EncryptedStorage;
  readonly fetch: typeof fetch;
  readonly clock: Clock;
  readonly appState: AppStateSource;
}

export interface AccountService {
  getState(): AccountState;
  /** True while the user's profile row could not be saved on the server (tried again later). */
  profileSaveFailed(): boolean;
  /** Calls back after every change of state or of profileSaveFailed; returns the function that stops it. */
  subscribe(listener: () => void): () => void;
  /**
   * Starts signing in as a guest in the background and follows the app going to the background and
   * back. Returns at once and never throws. The returned function stops it.
   */
  start(readProfile: () => ProfileSeed): () => void;
  /**
   * Sends a 6-digit code to this address, to link it to the current account (D3). It never says whether
   * the address already has an account: the answer is then the same, and no code comes (PROMPT 023).
   */
  sendEmailCode(email: string): Promise<EmailStepResult>;
  verifyEmailCode(email: string, code: string): Promise<EmailStepResult>;
  /**
   * Sends a 6-digit code to sign in to an account that exists already (PROMPT 022). It never says
   * whether there is one: for an address without an account the answer is the same.
   */
  sendSignInCode(email: string): Promise<EmailStepResult>;
  /**
   * Signs in with that code. The new session replaces the one on this phone, so the caller must have
   * stopped the sync first. A refused code changes nothing.
   */
  verifySignInCode(email: string, code: string): Promise<EmailStepResult>;
  /**
   * Ends the session on this phone, also without a connection. A new guest account follows when the
   * service is started again. False when the phone could not remove the session.
   */
  signOut(): Promise<boolean>;
  /** Asks the server to delete the signed-in account (PROMPT 023, D74). Asking twice is harmless. */
  requestDeletion(): Promise<DeletionRequest>;
  /**
   * Deletes the signed-in account on the server, now. The server knows who is asking from the session
   * alone. True only when the server said that the account is gone.
   */
  deleteAccount(): Promise<boolean>;
  /** When another code may be asked for (epoch ms), or null when it may be now. */
  resendAllowedAt(): number | null;
  diagnostics(): Promise<BackendDiagnostics>;
  /**
   * What the sync may ask the server as the signed-in user (PROMPT 021), once there is a session and a
   * profile row; tries to get them first. Null without a backend, or when that did not work yet.
   * `hurry`: the user is waiting, so it does not wait for the next automatic try.
   */
  serverPort(hurry?: boolean): Promise<ServerPort | null>;
}

/** The server accepts one code request per minute. */
export const RESEND_COOLDOWN_MS = 60_000;
/** The same as otp_expiry in supabase/config.toml. */
export const CODE_LIFETIME_MS = 60 * 60_000;
export const RETRY_BASE_MS = 30_000;
export const RETRY_MAX_MS = 30 * 60_000;

/** The stored session, as far as the app reads it. */
const storedSessionSchema = z.object({
  user: z.object({ id: z.uuid(), email: z.string().nullish() }),
});

const emailSchema = z.email().max(254);
const deletedSchema = z.object({ deleted: z.literal(true) });
/** Postgres: the row points to a user that does not exist. */
const NO_SUCH_USER = 'code_23503';
const codeSchema = z.string().regex(/^\d{6}$/);

interface Identity {
  readonly id: string;
  readonly email?: string | null;
}

function stateOf({ id, email }: Identity): AccountState {
  return email === undefined || email === null || email === ''
    ? { kind: 'guest', userId: id }
    : { kind: 'email', userId: id, maskedEmail: maskEmail(email) };
}

const normaliseEmail = (email: string): string => email.trim().toLowerCase();
const ignore = () => undefined;

export function createAccountService(deps: AccountServiceDeps): AccountService {
  const { config, storage, clock, appState } = deps;
  const listeners = new Set<() => void>();
  let state: AccountState =
    config.kind === 'off' ? { kind: 'off', reason: config.reason } : { kind: 'signed_out' };
  let client: SupabaseClient | null = null;
  let readProfile: (() => ProfileSeed) | null = null;
  let profileReady = false;
  let profileFailed = false;
  let connecting: Promise<void> | null = null;
  let failures = 0;
  let retryAt = 0;
  let resendAt: number | null = null;
  let codeSentAt: number | null = null;
  let lastContactAt: number | null = null;

  function setState(next: AccountState): void {
    if (JSON.stringify(next) === JSON.stringify(state)) return;
    const before = signedIn()?.userId ?? null;
    if (before !== null && 'userId' in next && next.userId !== before) {
      // Another account: its profile row was not looked at yet.
      profileReady = false;
      profileFailed = false;
    }
    state = next;
    notify();
  }

  function setProfileFailed(failed: boolean): void {
    if (failed === profileFailed) return;
    profileFailed = failed;
    notify();
  }

  function notify(): void {
    for (const listener of [...listeners]) listener();
  }

  /** The signed-in state, or null. A function, because state changes while a request runs. */
  function signedIn(): Extract<AccountState, { kind: 'guest' | 'email' }> | null {
    return state.kind === 'guest' || state.kind === 'email' ? state : null;
  }

  /**
   * Made only once the phone's storage was read without an error: the library reads it in the
   * background as soon as it exists, where nobody could catch one.
   */
  function getClient(on: Extract<BackendConfig, { kind: 'on' }>): SupabaseClient {
    if (client !== null) return client;
    client = createBackendClient({
      url: on.url,
      publishableKey: on.publishableKey,
      storage,
      fetch: deps.fetch,
      clock,
      onContact: (time) => {
        lastContactAt = time;
      },
    });
    client.auth.onAuthStateChange((event, session) => {
      if (session !== null) setState(stateOf(session.user));
      else if (event === 'SIGNED_OUT') {
        // The server refused the stored session (for example, the account was deleted).
        profileReady = false;
        setProfileFailed(false);
        setState({ kind: 'signed_out' });
      }
    });
    followRefresh(appState.isActive());
    return client;
  }

  /** Tokens are refreshed only while the app is open (Supabase guidance for React Native). */
  function followRefresh(active: boolean): void {
    if (client === null) return;
    // A storage error in these is not lost: the next attempt meets it too.
    void (active ? client.auth.startAutoRefresh() : client.auth.stopAutoRefresh()).catch(ignore);
  }

  async function readStoredUser(): Promise<Identity | null> {
    const text = await storage.getItem(SESSION_STORAGE_KEY);
    if (text === null) return null;
    const parsed = storedSessionSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data.user : null;
  }

  /** Adds the user's profile row if the server has none. Never changes an existing one. */
  async function ensureProfile(db: SupabaseClient, userId: string): Promise<void> {
    if (profileReady || readProfile === null) return;
    const found = await db.from('profiles').select('id').eq('id', userId).maybeSingle();
    if (found.error !== null) throw new Error('profile read failed');
    if (found.data === null) {
      const seed = readProfile();
      const row = {
        id: userId,
        field_id: seed.fieldId,
        current_exam_id: seed.currentExamId,
        exam_date: seed.examDate,
        revision: 1,
      };
      const added = await db
        .from('profiles')
        .upsert(row, { onConflict: 'id', ignoreDuplicates: true });
      if (added.error !== null) {
        setProfileFailed(true);
        throw new Error('profile write failed');
      }
    }
    profileReady = true;
    setProfileFailed(false);
  }

  /**
   * One attempt to have a session and a profile row. A stored session is shown at once and kept
   * when the phone is offline. A new guest is made only when the phone surely holds no session: if
   * storage cannot be read this fails instead, or the user would be taken for a new one.
   */
  async function connectOnce(): Promise<void> {
    if (config.kind === 'off') return;
    await storage.prepare();
    const stored = await readStoredUser();
    if (stored !== null) setState(stateOf(stored));
    const db = getClient(config);
    const current = await db.auth.getSession();
    if (current.error !== null) throw new Error('session refresh failed');
    let user = current.data.session?.user ?? null;
    if (user === null) {
      const created = await db.auth.signInAnonymously();
      if (created.error !== null) throw new Error('guest sign-in failed');
      user = created.data.user;
    }
    if (user === null) throw new Error('no user');
    setState(stateOf(user));
    await ensureProfile(db, user.id);
  }

  /** Runs one attempt at a time. A failure is kept quiet (D4) and sets when to try again. */
  function connect(): Promise<void> {
    connecting ??= connectOnce()
      .then(
        () => {
          failures = 0;
          retryAt = 0;
        },
        () => {
          retryAt = clock() + Math.min(RETRY_BASE_MS * 2 ** failures, RETRY_MAX_MS);
          failures += 1;
        },
      )
      .finally(() => {
        connecting = null;
      });
    return connecting;
  }

  /** One request for a code: checks the address and the waiting time, and has a session first. */
  async function requestCode(
    rawEmail: string,
    send: (client: SupabaseClient, email: string) => Promise<EmailErrorCode | null>,
  ): Promise<EmailStepResult> {
    if (config.kind === 'off') return { ok: false, code: 'off' };
    const email = normaliseEmail(rawEmail);
    if (!emailSchema.safeParse(email).success) return { ok: false, code: 'invalid_email' };
    if (resendAt !== null && clock() < resendAt) return { ok: false, code: 'cooldown' };
    // The user is waiting, so this does not wait for the next automatic try.
    if (signedIn() === null) await connect();
    if (signedIn() === null) return { ok: false, code: 'offline' };
    try {
      const code = await send(getClient(config), email);
      if (code !== null) {
        if (code === 'too_many') resendAt = clock() + RESEND_COOLDOWN_MS;
        return { ok: false, code };
      }
      codeSentAt = clock();
      resendAt = codeSentAt + RESEND_COOLDOWN_MS;
      return { ok: true };
    } catch {
      return { ok: false, code: 'unknown' };
    }
  }

  /** One try of a code. The email it was sent to is only used for this request. */
  async function checkCode(
    rawEmail: string,
    rawCode: string,
    type: 'email_change' | 'email',
  ): Promise<EmailStepResult> {
    if (config.kind === 'off') return { ok: false, code: 'off' };
    const token = rawCode.trim();
    if (!codeSchema.safeParse(token).success) return { ok: false, code: 'wrong_code' };
    if (signedIn() === null) return { ok: false, code: 'unknown' };
    // An attempt still running could otherwise put the old account back.
    if (connecting !== null) await connecting;
    try {
      const { auth } = getClient(config);
      const { data, error } = await auth.verifyOtp({
        email: normaliseEmail(rawEmail),
        token,
        type,
      });
      if (error !== null) {
        const reason = emailErrorCode(error);
        const old = codeSentAt !== null && clock() - codeSentAt >= CODE_LIFETIME_MS;
        return { ok: false, code: reason === 'wrong_code' && old ? 'expired_code' : reason };
      }
      if (data.user === null) return { ok: false, code: 'unknown' };
      setState(stateOf(data.user));
      resendAt = null;
      codeSentAt = null;
      // Gets a token that no longer says "anonymous". If it fails, the next refresh does it.
      if (type === 'email_change') await auth.refreshSession().catch(ignore);
      return { ok: true };
    } catch {
      return { ok: false, code: 'unknown' };
    }
  }

  return {
    getState: () => state,

    profileSaveFailed: () => profileFailed,

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    start(profileReader) {
      if (config.kind === 'off') return ignore;
      readProfile = profileReader;
      const onChange = (active: boolean) => {
        followRefresh(active);
        const done = signedIn() !== null && profileReady;
        if (active && !done && clock() >= retryAt) void connect();
      };
      onChange(appState.isActive());
      const unsubscribe = appState.subscribe(onChange);
      return () => {
        unsubscribe();
        followRefresh(false);
      };
    },

    sendEmailCode: (rawEmail) =>
      requestCode(rawEmail, async ({ auth }, email) => {
        const { data, error } = await auth.updateUser({ email });
        if (error !== null) return codeRequestError(error);
        setState(stateOf(data.user));
        return null;
      }),

    verifyEmailCode: (email, code) => checkCode(email, code, 'email_change'),

    sendSignInCode: (rawEmail) =>
      requestCode(rawEmail, async ({ auth }, email) => {
        const { error } = await auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
        return error === null ? null : codeRequestError(error);
      }),

    verifySignInCode: (email, code) => checkCode(email, code, 'email'),

    async signOut() {
      if (config.kind === 'off') return false;
      if (connecting !== null) await connecting;
      try {
        await storage.prepare();
        // The session leaves the phone first; the server is then told, if there is a connection.
        await getClient(config).auth.signOut({ scope: 'local' });
        if ((await storage.getItem(SESSION_STORAGE_KEY)) !== null) return false;
      } catch {
        return false;
      }
      profileReady = false;
      profileFailed = false;
      failures = 0;
      retryAt = 0;
      resendAt = null;
      codeSentAt = null;
      setState({ kind: 'signed_out' });
      return true;
    },

    async requestDeletion() {
      if (config.kind === 'off') return 'not_stored';
      if (connecting !== null) await connecting;
      const user = signedIn();
      if (user === null) return 'not_stored';
      const result = await answered(
        getClient(config)
          .from('deletion_requests')
          .upsert({ user_id: user.userId }, { onConflict: 'user_id', ignoreDuplicates: true })
          .retry(false),
      );
      if (result.ok) return 'stored';
      return result.kind === 'refused' && result.code === NO_SUCH_USER ? 'gone' : 'not_stored';
    },

    async deleteAccount() {
      if (config.kind === 'off' || signedIn() === null) return false;
      try {
        const { data, error } = await getClient(config).functions.invoke('delete-account', {
          method: 'POST',
        });
        return error === null && deletedSchema.safeParse(data).success;
      } catch {
        return false;
      }
    },

    resendAllowedAt: () => (resendAt !== null && clock() < resendAt ? resendAt : null),

    async serverPort(hurry = false) {
      if (config.kind === 'off') return null;
      if (connecting !== null) await connecting;
      const missing = signedIn() === null || !profileReady;
      if (missing && (hurry || clock() >= retryAt)) await connect();
      const user = signedIn();
      return user !== null && profileReady
        ? createServerPort(getClient(config), user.userId)
        : null;
    },

    async diagnostics() {
      const user = signedIn();
      let profileReadable = false;
      if (config.kind === 'on' && user !== null) {
        try {
          const { data, error } = await getClient(config)
            .from('profiles')
            .select('id')
            .eq('id', user.userId)
            .maybeSingle();
          profileReadable = error === null && data !== null;
        } catch {
          profileReadable = false;
        }
      }
      const offReason = config.kind === 'off' ? config.reason : null;
      return {
        offReason,
        keySafe: offReason === 'server_key' ? false : offReason === 'not_configured' ? null : true,
        session: user?.kind ?? 'none',
        userIdStart: user?.userId.slice(0, 8) ?? null,
        lastContactAt,
        profileReadable,
      };
    },
  };
}
