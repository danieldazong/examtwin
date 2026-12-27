import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

import type { Clock } from '@/lib/clock';
import { maskEmail } from '@/lib/maskEmail';

import { codeRequestError, emailErrorCode, type EmailErrorCode } from './authErrors';
import { createBackendClient, createCheckingClient, SESSION_STORAGE_KEY } from './client';
import { projectOf, type BackendConfig, type BackendOffReason } from './config';
import { answered, createServerPort, type ServerPort } from './serverPort';
import type { EncryptedStorage } from './sessionStorage';
import { tokenSubject } from './tokenSubject';

/** Who the app is signed in as. Never holds a token or a full email address. */
export type AccountState =
  /** No backend in this build: everything stays on the phone. */
  | { readonly kind: 'off'; readonly reason: BackendOffReason }
  /** No session yet: not tried, trying, or waiting for the next try. */
  | { readonly kind: 'signed_out' }
  | { readonly kind: 'guest'; readonly userId: string }
  | { readonly kind: 'email'; readonly userId: string; readonly maskedEmail: string }
  /**
   * D77: the server refused this email account's session, and it is not known to be deleted. The phone
   * keeps its data and sends nothing until the user signs in again or starts fresh. No guest is made.
   */
  | { readonly kind: 'session_ended'; readonly userId: string; readonly maskedEmail: string }
  /** D77: the server said that this email account no longer exists. Its data must leave the phone. */
  | { readonly kind: 'account_deleted'; readonly userId: string };

/** Something the user is told once, after the app started again (D77). */
export type AccountNotice = 'account_deleted';

/** The first profile row (D61: revision 1). Later changes are sent by src/data/sync (PROMPT 021). */
export interface ProfileSeed {
  readonly fieldId: string;
  readonly currentExamId: string | null;
  /** ISO calendar date, or null. */
  readonly examDate: string | null;
}

export type EmailStepResult =
  { readonly ok: true } | { readonly ok: false; readonly code: EmailErrorCode };

/** D79: a sign-in code that the server accepted, with the user it belongs to. Nothing has changed yet. */
export type CheckedSignIn =
  | { readonly ok: true; readonly userId: string }
  | { readonly ok: false; readonly code: EmailErrorCode };

/**
 * stored: the server has the request to delete this account. not_stored: it has not, so nothing will be
 * deleted. gone: the account does not exist any more.
 */
export type DeletionRequest = 'stored' | 'not_stored' | 'gone';

/**
 * D81: deleting the old guest after its progress went to an account. deleted: the server said it is
 * gone. not_called: a check failed, so nothing was asked. failed: the server did not delete it.
 */
export type GuestDeletion = 'deleted' | 'not_called' | 'failed';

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
   * D79: checks a sign-in code without changing anything on this phone. The new session is kept in
   * memory only, where the sync cannot use it, until adoptSignIn or dropSignIn. Says whose it is.
   */
  checkSignInCode(email: string, code: string): Promise<CheckedSignIn>;
  /** D79: the checked session becomes this phone's. Needs a connection; if it fails, nothing changed. */
  adoptSignIn(): Promise<EmailStepResult>;
  /** D79: ends only the checked session. This phone stays as it was. */
  dropSignIn(): Promise<void>;
  /**
   * D81: what may be read as the user of the checked sign-in code, before it is adopted. Null when there
   * is none.
   */
  checkedPort(): ServerPort | null;
  /**
   * D81: keeps the signed-in guest's access token in memory only, so that the guest can be deleted
   * once its progress is in the email account. False when the phone has no guest session.
   */
  keepGuestKey(): Promise<boolean>;
  /** D81: forgets the kept guest token. */
  forgetGuestKey(): void;
  /**
   * D81: deletes the kept guest on the server with its own token, then forgets it. It is asked only when
   * the token names `guestId` and differs from `accountId` and from the signed-in user; otherwise
   * nothing is sent. It never changes this phone's session or data.
   */
  deleteKeptGuest(guestId: string, accountId: string): Promise<GuestDeletion>;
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
  /** True when this address is the one of the account whose session ended (D77). */
  isEndedAccount(email: string): boolean;
  /**
   * After a deletion the server confirmed (D77): ends the session as signOut does and leaves a notice for
   * the next start. The caller has cleared the phone's data first.
   */
  forgetDeletedAccount(): Promise<boolean>;
  /**
   * D78: the server said that this account no longer exists, but this phone cannot tell that the data
   * came from the configured project. Nothing is cleared: the session leaves the phone and the account
   * shows as signed out (D77), until the user signs in again or starts fresh.
   */
  keepEndedAccount(): Promise<void>;
  notice(): AccountNotice | null;
  dismissNotice(): void;
  /** D78: the configured Supabase project, from its URL (no key). Null without a backend. */
  project(): string | null;
  /** When another code may be asked for (epoch ms), or null when it may be now. */
  resendAllowedAt(): number | null;
  diagnostics(): Promise<BackendDiagnostics>;
  /**
   * What the sync may ask the server as the signed-in user (PROMPT 021), once there is a session and a
   * profile row; tries to get them first. Null without a backend, or when that did not work yet.
   * `hurry`: the caller decides when to try (the user is waiting, or the sync's own waiting time, D68), so
   * it does not wait for the account's next automatic try.
   */
  serverPort(hurry?: boolean): Promise<ServerPort | null>;
}

/** The server accepts one code request per minute. */
export const RESEND_COOLDOWN_MS = 60_000;
/** The same as otp_expiry in supabase/config.toml. */
export const CODE_LIFETIME_MS = 60 * 60_000;
export const RETRY_BASE_MS = 30_000;
export const RETRY_MAX_MS = 30 * 60_000;
/** D77: how often, at most, the app asks whether an email account still exists. */
export const EXISTS_CHECK_EVERY_MS = 60_000;

/** The stored session, as far as the app reads it. */
const storedSessionSchema = z.object({
  access_token: z.string().optional(),
  user: z.object({ id: z.uuid(), email: z.string().nullish() }),
});

/** D77: kept while an email account's session has ended, so that a restart makes no guest. */
export const ENDED_STORAGE_KEY = 'examtwin.account-ended';
export const NOTICE_STORAGE_KEY = 'examtwin.notice';
/** The encrypted storage keeps JSON only. */
const NOTICE_TEXT = JSON.stringify('account_deleted');
/**
 * `unsure` (D78): kept after a deletion that may not come from the configured project. Signing in again
 * then warns first, because the same email may be another user there.
 */
const endedSchema = z.object({
  userId: z.uuid(),
  email: z.string(),
  deleted: z.boolean(),
  unsure: z.boolean().optional(),
});
type Ended = z.infer<typeof endedSchema>;

/** The last session seen: what is needed to ask the server whether its user still exists. */
interface LastSession {
  readonly userId: string;
  readonly email: string | null;
  readonly accessToken: string | null;
}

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

function endedState({ userId, email, deleted }: Ended): AccountState {
  return deleted
    ? { kind: 'account_deleted', userId }
    : { kind: 'session_ended', userId, maskedEmail: maskEmail(email) };
}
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
  let last: LastSession | null = null;
  /** D77: the ended account, in memory and in storage; null when there is none. */
  let ended: Ended | null = null;
  let notice: AccountNotice | null = null;
  /** D79: the session of a checked sign-in code, in memory only. Never logged. */
  let checked: { readonly client: SupabaseClient; readonly session: Session } | null = null;
  /** D81: the old guest's access token, in memory only, until it is deleted. Never logged. */
  let guestKey: { readonly userId: string; readonly accessToken: string } | null = null;
  let noticeRead = false;
  /** True while this app ends the session itself, so that it is not taken for a refusal. */
  let endingOnPurpose = false;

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
      if (session !== null) {
        last = {
          userId: session.user.id,
          email: session.user.email ?? null,
          accessToken: session.access_token,
        };
        setState(stateOf(session.user));
      } else if (event === 'SIGNED_OUT') {
        // The server refused the stored session. A guest is lost for good: a new one follows (D73).
        profileReady = false;
        setProfileFailed(false);
        const before = last;
        const email = state.kind === 'email' ? before?.email : null;
        if (endingOnPurpose || before === null || email === null || email === undefined) {
          setState({ kind: 'signed_out' });
        } else {
          // Outside the library's own lock: the check below is another request.
          void Promise.resolve().then(() => sessionRefused(before, email));
        }
      }
    });
    followRefresh(appState.isActive());
    return client;
  }

  /**
   * D77: an email account's session was refused. It counts as deleted only when the server says that its
   * user no longer exists, which it can only say while the last access token is still valid.
   */
  async function sessionRefused(before: LastSession, email: string): Promise<void> {
    const refused: Ended = { userId: before.userId, email, deleted: false };
    setEnded(refused);
    await storage.setItem(ENDED_STORAGE_KEY, JSON.stringify(refused)).catch(ignore);
    if (!(await userIsGone(before.accessToken)) || ended !== refused) return;
    const deleted: Ended = { ...refused, deleted: true };
    setEnded(deleted);
    await storage.setItem(ENDED_STORAGE_KEY, JSON.stringify(deleted)).catch(ignore);
  }

  async function userIsGone(accessToken: string | null): Promise<boolean> {
    if (accessToken === null || client === null) return false;
    try {
      const { error } = await client.auth.getUser(accessToken);
      return error?.code === 'user_not_found';
    } catch {
      return false;
    }
  }

  let checkedAt = -Infinity;
  /**
   * D77: asks the server whether this email account still exists, while its access token is valid. The
   * library keeps a session whose refresh failed until the token expires, so this is the only time the
   * answer can be had. Only "user_not_found" counts; any other answer changes nothing.
   */
  async function checkStillExists(): Promise<void> {
    const before = last;
    if (state.kind !== 'email' || before === null || before.userId !== state.userId) return;
    const email = before.email;
    if (email === null || client === null || clock() - checkedAt < EXISTS_CHECK_EVERY_MS) return;
    checkedAt = clock();
    if (!(await userIsGone(before.accessToken)) || state.kind !== 'email') return;
    const deleted: Ended = { userId: before.userId, email, deleted: true };
    setEnded(deleted);
    await storage.setItem(ENDED_STORAGE_KEY, JSON.stringify(deleted)).catch(ignore);
  }

  function setEnded(next: Ended | null): void {
    ended = next;
    if (next !== null) setState(endedState(next));
  }

  /** The stored D77 state and notice. A stored session that works makes an old mark meaningless. */
  async function readEnded(hasSession: boolean): Promise<void> {
    if (!noticeRead) {
      notice =
        (await storage.getItem(NOTICE_STORAGE_KEY)) === NOTICE_TEXT ? 'account_deleted' : null;
      noticeRead = true;
      if (notice !== null) notify();
    }
    if (ended !== null) return;
    const text = await storage.getItem(ENDED_STORAGE_KEY);
    if (text === null) return;
    if (hasSession) {
      await storage.removeItem(ENDED_STORAGE_KEY);
      return;
    }
    const parsed = endedSchema.safeParse(JSON.parse(text));
    // A mark that cannot be read still means: make no guest. The user can start fresh.
    setEnded(
      parsed.success
        ? parsed.data
        : { userId: '00000000-0000-4000-8000-000000000000', email: '', deleted: false },
    );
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
    if (!parsed.success) return null;
    const { user, access_token: accessToken } = parsed.data;
    last = { userId: user.id, email: user.email ?? null, accessToken: accessToken ?? null };
    return user;
  }

  /** Adds the user's profile row if the server has none. Never changes an existing one. */
  async function ensureProfile(db: SupabaseClient, userId: string): Promise<void> {
    if (profileReady || readProfile === null) return;
    // retry(false): one try is one request. The library would otherwise wait up to 7 s of real time
    // offline, and the callers have their own waiting times (PROMPT 023.3).
    const found = await db
      .from('profiles')
      .select('id')
      .eq('id', userId)
      .maybeSingle()
      .retry(false);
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
    await readEnded(stored !== null);
    // D77: nothing more until the user signs in again or starts fresh.
    if (ended !== null) return;
    if (stored !== null) setState(stateOf(stored));
    const db = getClient(config);
    const current = await db.auth.getSession();
    if (current.error !== null) throw new Error('session refresh failed');
    let user = current.data.session?.user ?? null;
    // The stored session was refused just now (D77).
    if (ended !== null) return;
    if (user === null) {
      const created = await db.auth.signInAnonymously();
      if (created.error !== null) throw new Error('guest sign-in failed');
      user = created.data.user;
    }
    if (user === null) throw new Error('no user');
    setState(stateOf(user));
    // D77: a stored email session may belong to an account deleted elsewhere.
    if (stored !== null) await checkStillExists();
    if (ended !== null) return;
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
    signsIn = false,
  ): Promise<EmailStepResult> {
    if (config.kind === 'off') return { ok: false, code: 'off' };
    const email = normaliseEmail(rawEmail);
    if (!emailSchema.safeParse(email).success) return { ok: false, code: 'invalid_email' };
    if (resendAt !== null && clock() < resendAt) return { ok: false, code: 'cooldown' };
    // The user is waiting, so this does not wait for the next automatic try. After a session ended
    // (D77) there is none, and a sign-in code needs none.
    const without = (): boolean => state.kind === 'session_ended' && signsIn;
    if (signedIn() === null && !without()) await connect();
    if (signedIn() === null && !without()) return { ok: false, code: 'offline' };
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

  /**
   * One try of a code that adds an email to this account. The email it was sent to is only used for this
   * request. Signing in to another account goes through checkSignIn instead (D79).
   */
  async function checkCode(rawEmail: string, rawCode: string): Promise<EmailStepResult> {
    const type = 'email_change';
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
      await auth.refreshSession().catch(ignore);
      return { ok: true };
    } catch {
      return { ok: false, code: 'unknown' };
    }
  }

  /** D79: ends the checked session on the server, if it can, and forgets it. */
  async function dropChecked(): Promise<void> {
    const was = checked;
    checked = null;
    if (was === null) return;
    // Only this session: the checking client holds no other. Without a connection it simply expires.
    await was.client.auth.signOut({ scope: 'local' }).catch(ignore);
  }

  async function checkSignIn(rawEmail: string, rawCode: string): Promise<CheckedSignIn> {
    if (config.kind === 'off') return { ok: false, code: 'off' };
    const token = rawCode.trim();
    if (!codeSchema.safeParse(token).success) return { ok: false, code: 'wrong_code' };
    const afterEnd = state.kind === 'session_ended';
    if (signedIn() === null && !afterEnd) return { ok: false, code: 'unknown' };
    // An attempt still running could otherwise put the old account back.
    if (connecting !== null) await connecting;
    await dropChecked();
    try {
      const client = createCheckingClient({
        url: config.url,
        publishableKey: config.publishableKey,
        fetch: deps.fetch,
        clock,
        onContact: (time) => {
          lastContactAt = time;
        },
      });
      const { data, error } = await client.auth.verifyOtp({
        email: normaliseEmail(rawEmail),
        token,
        type: 'email',
      });
      if (error !== null) {
        const reason = emailErrorCode(error);
        const old = codeSentAt !== null && clock() - codeSentAt >= CODE_LIFETIME_MS;
        return { ok: false, code: reason === 'wrong_code' && old ? 'expired_code' : reason };
      }
      if (data.session === null || data.user === null) return { ok: false, code: 'unknown' };
      checked = { client, session: data.session };
      resendAt = null;
      codeSentAt = null;
      return { ok: true, userId: data.user.id };
    } catch {
      return { ok: false, code: 'unknown' };
    }
  }

  async function adoptChecked(): Promise<EmailStepResult> {
    const was = checked;
    if (was === null || config.kind === 'off') return { ok: false, code: 'unknown' };
    try {
      await storage.prepare();
      const { access_token, refresh_token } = was.session;
      const { data, error } = await getClient(config).auth.setSession({
        access_token,
        refresh_token,
      });
      if (error !== null || data.user === null) return { ok: false, code: 'offline' };
      checked = null;
      if (ended !== null) {
        ended = null;
        // If this fails, the next start sees the new session and removes it then.
        await storage.removeItem(ENDED_STORAGE_KEY).catch(ignore);
      }
      setState(stateOf(data.user));
      return { ok: true };
    } catch {
      return { ok: false, code: 'unknown' };
    }
  }

  const service: AccountService = {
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
        if (active) void checkStillExists();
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

    verifyEmailCode: (email, code) => checkCode(email, code),

    sendSignInCode: (rawEmail) =>
      requestCode(
        rawEmail,
        async ({ auth }, email) => {
          const { error } = await auth.signInWithOtp({
            email,
            options: { shouldCreateUser: false },
          });
          return error === null ? null : codeRequestError(error);
        },
        true,
      ),

    async verifySignInCode(email, code) {
      const result = await checkSignIn(email, code);
      if (!result.ok) return result;
      const adopted = await adoptChecked();
      if (!adopted.ok) await dropChecked();
      return adopted;
    },

    checkSignInCode: (email, code) => checkSignIn(email, code),
    adoptSignIn: () => adoptChecked(),
    dropSignIn: () => dropChecked(),

    checkedPort: () =>
      checked === null ? null : createServerPort(checked.client, checked.session.user.id),

    async keepGuestKey() {
      guestKey = null;
      const guest = signedIn();
      if (config.kind === 'off' || guest?.kind !== 'guest') return false;
      try {
        const { data } = await getClient(config).auth.getSession();
        const session = data.session;
        if (session === null || session.user.id !== guest.userId) return false;
        guestKey = { userId: guest.userId, accessToken: session.access_token };
        return true;
      } catch {
        return false;
      }
    },

    forgetGuestKey() {
      guestKey = null;
    },

    async deleteKeptGuest(guestId, accountId) {
      const key = guestKey;
      guestKey = null;
      if (key === null || config.kind === 'off') return 'not_called';
      // B: the token must be the guest's, and never the account's or the one signed in now.
      const subject = tokenSubject(key.accessToken);
      const current = signedIn()?.userId ?? null;
      const guestOnly =
        subject !== null &&
        subject === guestId &&
        subject === key.userId &&
        subject !== accountId &&
        subject !== current;
      if (!guestOnly) return 'not_called';
      try {
        // Not the client: it would send the signed-in user's token. This request carries only the guest's.
        const response = await deps.fetch(
          `${config.url.replace(/\/+$/, '')}/functions/v1/delete-account`,
          {
            method: 'POST',
            headers: {
              apikey: config.publishableKey,
              Authorization: `Bearer ${key.accessToken}`,
              'Content-Type': 'application/json',
            },
            body: '{}',
          },
        );
        if (!response.ok) return 'failed';
        const body: unknown = await response.json();
        return deletedSchema.safeParse(body).success ? 'deleted' : 'failed';
      } catch {
        return 'failed';
      }
    },

    async signOut() {
      if (config.kind === 'off') return false;
      if (connecting !== null) await connecting;
      endingOnPurpose = true;
      try {
        await storage.prepare();
        // The session leaves the phone first; the server is then told, if there is a connection.
        await getClient(config).auth.signOut({ scope: 'local' });
        if ((await storage.getItem(SESSION_STORAGE_KEY)) !== null) return false;
        // Otherwise the next start would find the ended account again (D77).
        await storage.removeItem(ENDED_STORAGE_KEY);
      } catch {
        return false;
      } finally {
        endingOnPurpose = false;
      }
      ended = null;
      last = null;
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

    isEndedAccount: (email) =>
      ended !== null &&
      !ended.deleted &&
      ended.unsure !== true &&
      normaliseEmail(email) === normaliseEmail(ended.email),

    async forgetDeletedAccount() {
      if (!(await service.signOut())) return false;
      notice = 'account_deleted';
      notify();
      await storage.setItem(NOTICE_STORAGE_KEY, NOTICE_TEXT).catch(ignore);
      return true;
    },

    async keepEndedAccount() {
      const was = ended;
      if (was === null || !was.deleted || config.kind === 'off') return;
      endingOnPurpose = true;
      try {
        await storage.prepare();
        await getClient(config).auth.signOut({ scope: 'local' });
      } catch {
        // The session stays. The next start asks the server again and ends here again.
      } finally {
        endingOnPurpose = false;
      }
      const kept: Ended = { ...was, deleted: false, unsure: true };
      profileReady = false;
      setEnded(kept);
      await storage.setItem(ENDED_STORAGE_KEY, JSON.stringify(kept)).catch(ignore);
    },

    notice: () => notice,

    project: () => projectOf(config),

    dismissNotice() {
      if (notice === null) return;
      notice = null;
      notify();
      void storage.removeItem(NOTICE_STORAGE_KEY).catch(ignore);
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
  return service;
}
