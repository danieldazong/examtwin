import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import {
  CODE_LIFETIME_MS,
  createAccountService,
  RESEND_COOLDOWN_MS,
  RETRY_BASE_MS,
  RETRY_MAX_MS,
  type AccountService,
  type AccountState,
  type ProfileSeed,
} from '@/data/backend/accountService';
import { createBackendClient, SESSION_STORAGE_KEY } from '@/data/backend/client';
import type { BackendConfig } from '@/data/backend/config';

import { authError, createFakeServer, databaseError, FAKE_KEY, FAKE_URL } from './fakeServer';
import { memoryPhone } from './memoryStores';

/*
 * The real service and the real Supabase library, against a fake server and a fake phone
 * (memory stores, a clock and an app state the test controls).
 */

const SIGNUP = 'POST /auth/v1/signup';
const UPDATE_USER = 'PUT /auth/v1/user';
const VERIFY = 'POST /auth/v1/verify';
const OTP = 'POST /auth/v1/otp';
const LOGOUT = 'POST /auth/v1/logout';
const REQUEST_DELETION = 'POST /rest/v1/deletion_requests';
const DELETE_ACCOUNT = 'POST /functions/v1/delete-account';
const READ_PROFILE = 'GET /rest/v1/profiles';
const WRITE_PROFILE = 'POST /rest/v1/profiles';

const USER_1 = '11111111-1111-4111-8111-111111111111';
const SEED: ProfileSeed = { fieldId: 'fakefield', currentExamId: 'fake', examDate: '2027-03-01' };
const ON: BackendConfig = { kind: 'on', url: FAKE_URL, publishableKey: FAKE_KEY };

const stops: (() => void)[] = [];
let logged: jest.SpiedFunction<typeof console.log>;

beforeEach(() => {
  logged = jest.spyOn(console, 'log').mockImplementation(() => undefined);
});
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  expect(logged).not.toHaveBeenCalled();
  logged.mockRestore();
});

/** Lets every waiting promise finish (no timers are involved in a fake request). */
const settle = async () => {
  for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

function setUp(options: { phone?: ReturnType<typeof memoryPhone>; config?: BackendConfig } = {}) {
  const phone = options.phone ?? memoryPhone();
  const server = createFakeServer();
  let now = 1_800_000_000_000;
  let active = true;
  const watchers = new Set<(active: boolean) => void>();
  const open = (): AccountService =>
    createAccountService({
      config: options.config ?? ON,
      storage: phone.open(),
      fetch: server.fetch,
      clock: () => now,
      appState: {
        isActive: () => active,
        subscribe(onChange) {
          watchers.add(onChange);
          return () => {
            watchers.delete(onChange);
          };
        },
      },
    });
  return {
    phone,
    server,
    watchers,
    open,
    account: open(),
    advance(ms: number) {
      now += ms;
    },
    now: () => now,
    async setActive(value: boolean) {
      active = value;
      for (const watcher of [...watchers]) watcher(value);
      await settle();
    },
  };
}

async function started(account: AccountService, seed: () => ProfileSeed = () => SEED) {
  const stop = account.start(seed);
  stops.push(stop);
  await settle();
  return stop;
}

describe('serverPort (PROMPT 021)', () => {
  it('signs in first when there is no session yet, and works as the signed-in user', async () => {
    const { account, server } = setUp();
    stops.push(account.start(() => SEED));
    // Asked while the first attempt is still running: it waits for that one.
    const port = await account.serverPort();
    expect(port?.userId).toBe(USER_1);
    expect(server.count(SIGNUP)).toBe(1);
  });

  it('is null without a backend, and asks nobody', async () => {
    const { account, server } = setUp({ config: { kind: 'off', reason: 'not_configured' } });
    expect(await account.serverPort()).toBeNull();
    expect(server.requests).toEqual([]);
  });

  it('is null while offline, waits as long as the sign-in does, then works', async () => {
    const { account, server, advance } = setUp();
    server.setOffline(true);
    await started(account);
    const tries = server.requests.length;
    expect(await account.serverPort()).toBeNull();
    // Too early for another try, so no request was made.
    expect(server.requests).toHaveLength(tries);
    server.setOffline(false);
    advance(RETRY_BASE_MS);
    expect((await account.serverPort())?.userId).toBe(USER_1);
  });

  it('is null until the profile row is on the server', async () => {
    const { account, server } = setUp();
    server.override(WRITE_PROFILE, { status: 400, body: { code: '23514' } });
    await started(account);
    expect(account.getState().kind).toBe('guest');
    expect(await account.serverPort()).toBeNull();
    expect(account.profileSaveFailed()).toBe(true);
  });
});

describe('guest sign-in (D3)', () => {
  it('signs in as a guest in the background and tells its listeners', async () => {
    const { account, server } = setUp();
    const seen: AccountState[] = [];
    account.subscribe(() => seen.push(account.getState()));
    const stop = account.start(() => SEED);
    stops.push(stop);
    // start returns at once: nothing has been waited for.
    expect(account.getState()).toEqual({ kind: 'signed_out' });
    await settle();
    expect(account.getState()).toEqual({ kind: 'guest', userId: USER_1 });
    expect(seen).toEqual([{ kind: 'guest', userId: USER_1 }]);
    expect(server.count(SIGNUP)).toBe(1);
  });

  it('adds the profile row: user id, field, exam, date and revision 1, and nothing else', async () => {
    const { account, server } = setUp();
    await started(account);
    expect(server.count(WRITE_PROFILE)).toBe(1);
    const write = server.last(WRITE_PROFILE);
    expect(write?.body).toEqual({
      id: USER_1,
      field_id: 'fakefield',
      current_exam_id: 'fake',
      exam_date: '2027-03-01',
      revision: 1,
    });
    expect(write?.path).toContain('on_conflict=id');
    expect(write?.headers.get('prefer')).toContain('resolution=ignore-duplicates');
  });

  it('sends empty values when no exam is chosen yet', async () => {
    const { account, server } = setUp();
    await started(account, () => ({ fieldId: 'fakefield', currentExamId: null, examDate: null }));
    expect(server.last(WRITE_PROFILE)?.body).toMatchObject({
      current_exam_id: null,
      exam_date: null,
    });
  });

  it('talks only to the configured address', async () => {
    const { account, server } = setUp();
    await started(account);
    await account.sendEmailCode('dana@example.com');
    await account.diagnostics();
    expect(server.requests.length).toBeGreaterThan(3);
    expect(new Set(server.requests.map((r) => r.origin))).toEqual(new Set([FAKE_URL]));
  });

  it('keeps the same guest when the app is opened again, and writes no second profile', async () => {
    const { account, open, server } = setUp();
    (await started(account))();
    const again = open();
    await started(again);
    expect(again.getState()).toEqual({ kind: 'guest', userId: USER_1 });
    expect(server.count(SIGNUP)).toBe(1);
    expect(server.count(WRITE_PROFILE)).toBe(1);
  });

  it('keeps the stored session encrypted on the phone', async () => {
    const { account, phone } = setUp();
    await started(account);
    expect(phone.plain.values.get(SESSION_STORAGE_KEY)).toMatch(/^v1:/);
    const stored = [...phone.plain.values.values(), ...phone.secure.values.values()].join(' ');
    expect(stored).not.toMatch(/secret|eyJ|refresh|11111111-1111/);
  });

  it('does nothing at all without a backend', async () => {
    const { account, server, watchers, phone } = setUp({
      config: { kind: 'off', reason: 'not_configured' },
    });
    await started(account);
    expect(account.getState()).toEqual({ kind: 'off', reason: 'not_configured' });
    expect(await account.sendEmailCode('dana@example.com')).toEqual({ ok: false, code: 'off' });
    expect(await account.verifyEmailCode('dana@example.com', '123456')).toEqual({
      ok: false,
      code: 'off',
    });
    expect(server.requests).toEqual([]);
    expect(watchers.size).toBe(0);
    expect(phone.secure.values.size).toBe(0);
  });
});

describe('offline and failing (D4)', () => {
  it('stays quiet offline and tries again in the foreground, after the waiting time', async () => {
    const { account, server, setActive, advance } = setUp();
    server.setOffline(true);
    await started(account);
    expect(account.getState()).toEqual({ kind: 'signed_out' });
    const tries = server.count(SIGNUP);
    expect(tries).toBe(1);

    server.setOffline(false);
    await setActive(false);
    advance(RETRY_BASE_MS - 1);
    await setActive(true);
    expect(server.count(SIGNUP)).toBe(tries);

    await setActive(false);
    advance(1);
    await setActive(true);
    expect(account.getState()).toEqual({ kind: 'guest', userId: USER_1 });
  });

  it('waits twice as long after each failure, up to the limit', async () => {
    const { account, server, setActive, advance } = setUp();
    server.setOffline(true);
    await started(account);
    let wait = RETRY_BASE_MS;
    for (let failure = 1; failure <= 9; failure += 1) {
      const before = server.count(SIGNUP);
      advance(wait - 1);
      await setActive(true);
      expect(server.count(SIGNUP)).toBe(before);
      advance(1);
      await setActive(true);
      expect(server.count(SIGNUP)).toBe(before + 1);
      wait = Math.min(wait * 2, RETRY_MAX_MS);
    }
    expect(wait).toBe(RETRY_MAX_MS);
  });

  it('is a guest at once when opened offline later, and never becomes a new one', async () => {
    const { account, open, server } = setUp();
    (await started(account))();
    server.setOffline(true);
    const again = open();
    await started(again);
    expect(again.getState()).toEqual({ kind: 'guest', userId: USER_1 });
    expect(server.count(SIGNUP)).toBe(1);
  });

  it('keeps an expired session while offline instead of making a new guest', async () => {
    const { account, open, server, phone } = setUp();
    (await started(account))();
    const storage = phone.open();
    const session = JSON.parse((await storage.getItem(SESSION_STORAGE_KEY)) ?? '{}') as object;
    await storage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ ...session, expires_at: 1000 }));
    server.setOffline(true);
    const again = open();
    await started(again);
    expect(again.getState()).toEqual({ kind: 'guest', userId: USER_1 });
    expect(server.count(SIGNUP)).toBe(1);
    expect(await storage.getItem(SESSION_STORAGE_KEY)).toContain(USER_1);
    // The library keeps trying for a while; once the phone is online the same session goes on.
    server.setOffline(false);
    while (server.count(READ_PROFILE) < 2) await settle();
    await settle();
    expect(again.getState()).toEqual({ kind: 'guest', userId: USER_1 });
    expect(server.count(SIGNUP)).toBe(1);
  }, 60_000);

  it('makes no new guest while the phone cannot read its storage', async () => {
    const { account, open, server, phone, advance, setActive } = setUp();
    (await started(account))();
    phone.secure.setFailing(true);
    const errors = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const again = open();
    await started(again);
    expect(again.getState()).toEqual({ kind: 'signed_out' });
    phone.secure.setFailing(false);
    advance(RETRY_BASE_MS);
    await setActive(true);
    expect(again.getState()).toEqual({ kind: 'guest', userId: USER_1 });
    expect(server.count(SIGNUP)).toBe(1);
    // The library may report the storage error; it must not carry the session.
    expect(JSON.stringify(errors.mock.calls)).not.toMatch(/secret|eyJ|1111-4111/);
    errors.mockRestore();
  });

  it('tries the profile row again later, without a second guest', async () => {
    const { account, server, advance, setActive } = setUp();
    server.override(WRITE_PROFILE, { status: 500, body: { message: 'down' } });
    await started(account);
    expect(account.getState().kind).toBe('guest');
    expect(server.profiles.size).toBe(0);
    server.override(WRITE_PROFILE, null);
    advance(RETRY_BASE_MS);
    await setActive(true);
    expect(server.profiles.size).toBe(1);
    expect(server.count(SIGNUP)).toBe(1);
    // Done: coming back to the foreground asks for nothing more.
    const reads = server.count(READ_PROFILE);
    advance(RETRY_MAX_MS);
    await setActive(true);
    expect(server.count(READ_PROFILE)).toBe(reads);
  });

  it('says that the profile row could not be saved, until it is (PROMPT 020.1)', async () => {
    const { account, server, advance, setActive } = setUp();
    const seen: boolean[] = [];
    account.subscribe(() => seen.push(account.profileSaveFailed()));
    server.override(WRITE_PROFILE, { status: 500, body: { message: 'down' } });
    await started(account);
    expect(account.profileSaveFailed()).toBe(true);
    expect(seen.at(-1)).toBe(true);
    server.override(WRITE_PROFILE, null);
    advance(RETRY_BASE_MS);
    await setActive(true);
    expect(account.profileSaveFailed()).toBe(false);
    expect(seen.at(-1)).toBe(false);
  });

  it('is not a failed save when the profile could only not be read', async () => {
    const { account, server } = setUp();
    server.override(READ_PROFILE, { status: 500, body: { message: 'down' } });
    await started(account);
    expect(account.getState().kind).toBe('guest');
    expect(account.profileSaveFailed()).toBe(false);
  });
});

describe('automatic refresh', () => {
  it('starts in the foreground, stops in the background, and stops with the app', async () => {
    const probe = createBackendClient({
      url: FAKE_URL,
      publishableKey: FAKE_KEY,
      storage: memoryPhone().open(),
      fetch: createFakeServer().fetch,
      clock: () => 0,
      onContact: () => undefined,
    });
    // Every client shares this class, so the service's own client is watched too.
    const auth = Object.getPrototypeOf(Object.getPrototypeOf(probe.auth)) as typeof probe.auth;
    await probe.auth.getSession();
    await probe.auth.stopAutoRefresh();
    const begin = jest.spyOn(auth, 'startAutoRefresh');
    const end = jest.spyOn(auth, 'stopAutoRefresh');

    const { account, setActive, watchers } = setUp();
    const stop = await started(account);
    expect(begin).toHaveBeenCalled();
    // Starting also stops an earlier timer, so only the last call counts from here on.
    begin.mockClear();
    end.mockClear();
    await setActive(false);
    expect(begin).not.toHaveBeenCalled();
    expect(end).toHaveBeenCalledTimes(1);
    await setActive(true);
    expect(begin).toHaveBeenCalledTimes(1);
    end.mockClear();
    stop();
    expect(end).toHaveBeenCalledTimes(1);
    expect(begin).toHaveBeenCalledTimes(1);
    expect(watchers.size).toBe(0);
    begin.mockRestore();
    end.mockRestore();
  });
});

describe('saving progress with an email', () => {
  it('links the email to the same account with a 6-digit code', async () => {
    const { account, server } = setUp();
    await started(account);
    expect(await account.sendEmailCode('  Dana@Example.com ')).toEqual({ ok: true });
    expect(server.last(UPDATE_USER)?.body).toMatchObject({ email: 'dana@example.com' });
    // Still a guest until the code is confirmed.
    expect(account.getState().kind).toBe('guest');

    expect(await account.verifyEmailCode('Dana@Example.com', ' 123456 ')).toEqual({ ok: true });
    expect(server.last(VERIFY)?.body).toMatchObject({
      email: 'dana@example.com',
      token: '123456',
      type: 'email_change',
    });
    expect(account.getState()).toEqual({
      kind: 'email',
      userId: USER_1,
      maskedEmail: 'd***@example.com',
    });
    expect(server.count(SIGNUP)).toBe(1);
  });

  it('is still signed in with the email after the app is opened again', async () => {
    const { account, open } = setUp();
    const stop = await started(account);
    await account.sendEmailCode('dana@example.com');
    await account.verifyEmailCode('dana@example.com', '123456');
    stop();
    const again = open();
    await started(again);
    expect(again.getState()).toMatchObject({ kind: 'email', maskedEmail: 'd***@example.com' });
  });

  it.each(['', 'dana', 'dana@', 'dana@example', `${'a'.repeat(250)}@example.com`])(
    'refuses the address "%s" without asking the server',
    async (email) => {
      const { account, server } = setUp();
      await started(account);
      expect(await account.sendEmailCode(email)).toEqual({ ok: false, code: 'invalid_email' });
      expect(server.count(UPDATE_USER)).toBe(0);
    },
  );

  it.each([
    ['validation_failed', 400, 'invalid_email'],
    ['over_request_rate_limit', 429, 'too_many'],
  ] as const)('turns the server error %s (%d) into %s', async (code, status, expected) => {
    const { account, server } = setUp();
    await started(account);
    server.override(UPDATE_USER, authError(status, code));
    expect(await account.sendEmailCode('dana@example.com')).toEqual({ ok: false, code: expected });
    expect(account.getState().kind).toBe('guest');
  });

  // PROMPT 023: the server decides these after it has looked for the email.
  it.each([
    ['email_exists', 422],
    ['user_already_exists', 422],
    ['email_address_invalid', 400],
    ['email_address_not_authorized', 400],
    ['over_email_send_rate_limit', 429],
    ['something_new', 429],
    ['something_new', 400],
    ['unexpected_failure', 500],
  ])(
    'never shows the server error %s (%d): it could tell about an account',
    async (code, status) => {
      const { account, server, now } = setUp();
      await started(account);
      server.override(UPDATE_USER, authError(status, code));
      expect(await account.sendEmailCode('dana@example.com')).toEqual({ ok: true });
      expect(account.resendAllowedAt()).toBe(now() + RESEND_COOLDOWN_MS);
      expect(account.getState().kind).toBe('guest');
    },
  );

  it('answers the same for an email with and without an account, at every step', async () => {
    const answers = [];
    for (const taken of [true, false]) {
      const { account, server, now, advance } = setUp();
      if (taken) server.addAccount('dana@example.com');
      await started(account);
      const before = account.getState().kind;
      const first = await account.sendEmailCode('dana@example.com');
      const wait = account.resendAllowedAt() === now() + RESEND_COOLDOWN_MS;
      const tooSoon = await account.sendEmailCode('dana@example.com');
      const wrong = await account.verifyEmailCode('dana@example.com', '000000');
      advance(RESEND_COOLDOWN_MS);
      const again = await account.sendEmailCode('dana@example.com');
      answers.push({ before, first, wait, tooSoon, wrong, again, after: account.getState().kind });
    }
    expect(answers[0]).toEqual(answers[1]);
    expect(answers[0]).toEqual({
      before: 'guest',
      first: { ok: true },
      wait: true,
      tooSoon: { ok: false, code: 'cooldown' },
      wrong: { ok: false, code: 'wrong_code' },
      again: { ok: true },
      after: 'guest',
    });
  });

  it('waits 60 seconds before another code may be sent', async () => {
    const { account, server, advance, now } = setUp();
    await started(account);
    expect(account.resendAllowedAt()).toBeNull();
    await account.sendEmailCode('dana@example.com');
    expect(account.resendAllowedAt()).toBe(now() + RESEND_COOLDOWN_MS);
    advance(RESEND_COOLDOWN_MS - 1);
    expect(await account.sendEmailCode('dana@example.com')).toEqual({
      ok: false,
      code: 'cooldown',
    });
    expect(server.count(UPDATE_USER)).toBe(1);
    advance(1);
    expect(account.resendAllowedAt()).toBeNull();
    expect(await account.sendEmailCode('dana@example.com')).toEqual({ ok: true });
    expect(server.count(UPDATE_USER)).toBe(2);
  });

  it('tells a wrong code from an old one, and lets the user try again', async () => {
    const { account, advance } = setUp();
    await started(account);
    await account.sendEmailCode('dana@example.com');
    const wrong = () => account.verifyEmailCode('dana@example.com', '000000');
    expect(await wrong()).toEqual({ ok: false, code: 'wrong_code' });
    advance(CODE_LIFETIME_MS);
    expect(await wrong()).toEqual({ ok: false, code: 'expired_code' });
    expect(account.getState().kind).toBe('guest');
  });

  it.each(['', '12345', '1234567', 'abcdef'])(
    'refuses the code "%s" without asking the server',
    async (code) => {
      const { account, server } = setUp();
      await started(account);
      expect(await account.verifyEmailCode('dana@example.com', code)).toEqual({
        ok: false,
        code: 'wrong_code',
      });
      expect(server.count(VERIFY)).toBe(0);
    },
  );

  it('says so after too many wrong codes', async () => {
    const { account, server } = setUp();
    await started(account);
    server.override(VERIFY, authError(429, 'over_request_rate_limit'));
    expect(await account.verifyEmailCode('dana@example.com', '000000')).toEqual({
      ok: false,
      code: 'too_many',
    });
  });

  it('reports no connection when sending and when confirming', async () => {
    const { account, server } = setUp();
    await started(account);
    server.setOffline(true);
    const offline = { ok: false, code: 'offline' };
    expect(await account.sendEmailCode('dana@example.com')).toEqual(offline);
    // A failed try does not start the 60 seconds.
    expect(account.resendAllowedAt()).toBeNull();
    expect(await account.verifyEmailCode('dana@example.com', '123456')).toEqual(offline);
  });

  it('signs in first when the phone was offline at start, without waiting for the next try', async () => {
    const { account, server } = setUp();
    server.setOffline(true);
    await started(account);
    expect(await account.sendEmailCode('dana@example.com')).toEqual({ ok: false, code: 'offline' });
    server.setOffline(false);
    expect(await account.sendEmailCode('dana@example.com')).toEqual({ ok: true });
    expect(account.getState().kind).toBe('guest');
  });
});

describe('signing in to an existing account (PROMPT 022)', () => {
  const EMAIL = 'dana@example.com';

  it('sends a code without ever making an account, and signs in with it', async () => {
    const { account, server } = setUp();
    const theirs = server.addAccount(EMAIL);
    await started(account);
    expect(await account.sendSignInCode(' Dana@Example.com ')).toEqual({ ok: true });
    expect(server.last(OTP)?.body).toMatchObject({ email: EMAIL, create_user: false });
    // The guest stays the guest until the code is right.
    expect(account.getState().kind).toBe('guest');

    expect(await account.verifySignInCode(EMAIL, ' 123456 ')).toEqual({ ok: true });
    expect(server.last(VERIFY)?.body).toMatchObject({
      email: EMAIL,
      token: '123456',
      type: 'email',
    });
    expect(account.getState()).toEqual({
      kind: 'email',
      userId: theirs,
      maskedEmail: 'd***@example.com',
    });
    expect(server.count(SIGNUP)).toBe(1);
    // The profile row is looked at again for the new account.
    expect((await account.serverPort())?.userId).toBe(theirs);
  });

  it('answers the same for an email with and without an account, the 60 seconds included', async () => {
    const answers = [];
    for (const known of [true, false]) {
      const { account, server, now } = setUp();
      if (known) server.addAccount(EMAIL);
      await started(account);
      const first = await account.sendSignInCode(EMAIL);
      const wait = account.resendAllowedAt() === now() + RESEND_COOLDOWN_MS;
      const second = await account.sendSignInCode(EMAIL);
      const wrong = await account.verifySignInCode(EMAIL, '000000');
      answers.push({ first, wait, second, wrong });
      expect(server.count(OTP)).toBe(1);
    }
    expect(answers[0]).toEqual(answers[1]);
    expect(answers[0]).toEqual({
      first: { ok: true },
      wait: true,
      second: { ok: false, code: 'cooldown' },
      wrong: { ok: false, code: 'wrong_code' },
    });
  });

  it.each([
    ['otp_disabled', 422],
    ['user_not_found', 400],
    ['signup_disabled', 422],
    ['over_email_send_rate_limit', 429],
    ['email_address_not_authorized', 400],
    // Checked only when the email is sent, so only for an account.
    ['email_address_invalid', 400],
    ['unexpected_failure', 500],
    ['something_new', 400],
  ])(
    'never shows the server error %s (%d): it could tell about the account',
    async (code, status) => {
      const { account, server } = setUp();
      await started(account);
      server.override(OTP, authError(status, code));
      expect(await account.sendSignInCode(EMAIL)).toEqual({ ok: true });
      expect(account.resendAllowedAt()).not.toBeNull();
    },
  );

  it.each([
    ['validation_failed', 400, 'invalid_email'],
    ['over_request_rate_limit', 429, 'too_many'],
  ] as const)(
    'shows %s (%d), which says nothing about the account',
    async (code, status, shown) => {
      const { account, server } = setUp();
      await started(account);
      server.override(OTP, authError(status, code));
      expect(await account.sendSignInCode(EMAIL)).toEqual({ ok: false, code: shown });
    },
  );

  it.each(['', 'dana', 'dana@example'])('refuses the address "%s" itself', async (email) => {
    const { account, server } = setUp();
    await started(account);
    expect(await account.sendSignInCode(email)).toEqual({ ok: false, code: 'invalid_email' });
    expect(server.count(OTP)).toBe(0);
  });

  it('reports no connection at both steps, and stays the guest', async () => {
    const { account, server } = setUp();
    server.addAccount(EMAIL);
    await started(account);
    server.setOffline(true);
    const offline = { ok: false, code: 'offline' };
    expect(await account.sendSignInCode(EMAIL)).toEqual(offline);
    expect(account.resendAllowedAt()).toBeNull();
    expect(await account.verifySignInCode(EMAIL, '123456')).toEqual(offline);
    expect(account.getState().kind).toBe('guest');
  });

  it('tells a wrong code from an old one, and too many tries', async () => {
    const { account, server, advance } = setUp();
    server.addAccount(EMAIL);
    await started(account);
    await account.sendSignInCode(EMAIL);
    const wrong = () => account.verifySignInCode(EMAIL, '000000');
    expect(await wrong()).toEqual({ ok: false, code: 'wrong_code' });
    advance(CODE_LIFETIME_MS);
    expect(await wrong()).toEqual({ ok: false, code: 'expired_code' });
    server.override(VERIFY, authError(429, 'over_request_rate_limit'));
    expect(await wrong()).toEqual({ ok: false, code: 'too_many' });
    expect(account.getState().kind).toBe('guest');
  });

  it.each(['', '12345', 'abcdef'])('refuses the code "%s" itself', async (code) => {
    const { account, server } = setUp();
    await started(account);
    expect(await account.verifySignInCode(EMAIL, code)).toEqual({ ok: false, code: 'wrong_code' });
    expect(server.count(VERIFY)).toBe(0);
  });

  it('is off without a backend', async () => {
    const { account, server } = setUp({ config: { kind: 'off', reason: 'not_configured' } });
    const off = { ok: false, code: 'off' };
    expect(await account.sendSignInCode(EMAIL)).toEqual(off);
    expect(await account.verifySignInCode(EMAIL, '123456')).toEqual(off);
    expect(await account.signOut()).toBe(false);
    expect(server.requests).toEqual([]);
  });
});

describe('checking a sign-in code before it counts (D79)', () => {
  const EMAIL = 'dana@example.com';
  /** Everything this phone has stored, as it is stored. */
  const stored = (phone: ReturnType<typeof memoryPhone>) => [
    new Map(phone.secure.values),
    new Map(phone.plain.values),
  ];

  it('saves nothing on the phone, and the sync cannot use it, until it is adopted', async () => {
    const { account, server, phone, open } = setUp();
    const theirs = server.addAccount(EMAIL);
    await started(account);
    const guest = account.getState();
    expect(guest.kind).toBe('guest');
    expect(await account.sendSignInCode(EMAIL)).toEqual({ ok: true });
    const before = stored(phone);
    const heard = server.requests.length;

    expect(await account.checkSignInCode(EMAIL, ' 123456 ')).toEqual({ ok: true, userId: theirs });
    expect(server.last(VERIFY)?.body).toMatchObject({
      email: EMAIL,
      token: '123456',
      type: 'email',
    });
    expect(stored(phone)).toEqual(before);
    expect(account.getState()).toEqual(guest);
    expect((await account.serverPort())?.userId).toBe(guest.kind === 'guest' ? guest.userId : '');
    await settle();
    const asTheirs = server.requests
      .slice(heard)
      .filter((r) => server.userOf(r.headers.get('authorization')) === theirs);
    expect(asTheirs).toEqual([]);

    expect(await account.adoptSignIn()).toEqual({ ok: true });
    expect(account.getState()).toEqual({
      kind: 'email',
      userId: theirs,
      maskedEmail: 'd***@example.com',
    });
    expect(stored(phone)).not.toEqual(before);
    expect((await account.serverPort())?.userId).toBe(theirs);
    // Once adopted, nothing is held any more.
    expect(await account.adoptSignIn()).toEqual({ ok: false, code: 'unknown' });

    // The adopted session is the phone's: it is there after the app is opened again.
    const again = open();
    await started(again);
    expect(again.getState()).toMatchObject({ kind: 'email', userId: theirs });
  });

  it('dropping it ends only that session: this phone keeps its own', async () => {
    const { account, server, phone } = setUp();
    const theirs = server.addAccount(EMAIL);
    await started(account);
    const guest = account.getState();
    expect(await account.sendSignInCode(EMAIL)).toEqual({ ok: true });
    const before = stored(phone);
    expect(await account.checkSignInCode(EMAIL, '123456')).toEqual({ ok: true, userId: theirs });
    await account.dropSignIn();
    await settle();
    const logout = server.last(LOGOUT);
    expect(logout?.path).toContain('scope=local');
    expect(server.userOf(logout?.headers.get('authorization') ?? null)).toBe(theirs);
    expect(account.getState()).toEqual(guest);
    expect(stored(phone)).toEqual(before);
    expect(await account.adoptSignIn()).toEqual({ ok: false, code: 'unknown' });
    expect((await account.serverPort())?.userId).toBe(guest.kind === 'guest' ? guest.userId : '');
  });

  it('a wrong or refused code holds nothing; adopting without a connection changes nothing', async () => {
    const { account, server, phone } = setUp();
    const theirs = server.addAccount(EMAIL);
    await started(account);
    const guest = account.getState();
    expect(await account.sendSignInCode(EMAIL)).toEqual({ ok: true });
    expect(await account.checkSignInCode(EMAIL, '000000')).toEqual({
      ok: false,
      code: 'wrong_code',
    });
    expect(await account.checkSignInCode(EMAIL, 'abc')).toEqual({ ok: false, code: 'wrong_code' });
    expect(await account.adoptSignIn()).toEqual({ ok: false, code: 'unknown' });

    const before = stored(phone);
    expect(await account.checkSignInCode(EMAIL, '123456')).toEqual({ ok: true, userId: theirs });
    server.setOffline(true);
    expect(await account.adoptSignIn()).toEqual({ ok: false, code: 'offline' });
    expect(account.getState()).toEqual(guest);
    expect(stored(phone)).toEqual(before);
    // Still held: it can be adopted once there is a connection.
    server.setOffline(false);
    expect(await account.adoptSignIn()).toEqual({ ok: true });
    expect(account.getState()).toMatchObject({ kind: 'email', userId: theirs });
  });
});

describe('the old guest after its progress went to an account (D81)', () => {
  const EMAIL = 'dana@example.com';
  const stored = (phone: ReturnType<typeof memoryPhone>) => [
    new Map(phone.secure.values),
    new Map(phone.plain.values),
  ];

  /** A guest who checked an account's code and kept its own token; then the account is adopted. */
  async function keptGuest(adopt = true) {
    const setup = setUp();
    const { account, server } = setup;
    const theirs = server.addAccount(EMAIL);
    await started(account);
    const state = account.getState();
    const guest = state.kind === 'guest' ? state.userId : '';
    expect(await account.sendSignInCode(EMAIL)).toEqual({ ok: true });
    expect(await account.checkSignInCode(EMAIL, '123456')).toEqual({ ok: true, userId: theirs });
    expect(await account.keepGuestKey()).toBe(true);
    if (adopt) expect(await account.adoptSignIn()).toEqual({ ok: true });
    return { ...setup, guest, theirs };
  }

  it('reads as the checked user before it is adopted, and nothing else', async () => {
    const { account, server, guest } = await keptGuest(false);
    const theirs = server.addAccount('other@example.com');
    const port = account.checkedPort();
    expect(port?.userId).not.toBe(guest);
    expect(port?.userId).not.toBe(theirs);
    const heard = server.requests.length;
    expect(await port?.readChanged('personal_cards', 'id', null, 10)).toEqual({
      ok: true,
      rows: [],
    });
    const asked = server.requests.slice(heard);
    expect(asked.map((r) => server.userOf(r.headers.get('authorization')))).toEqual([port?.userId]);
    await account.dropSignIn();
    expect(account.checkedPort()).toBeNull();
  });

  it('deletes the guest with the guest’s own token, and leaves the session and the phone as they were', async () => {
    const { account, server, phone, guest, theirs } = await keptGuest();
    const before = stored(phone);
    const state = account.getState();
    expect(await account.deleteKeptGuest(guest, theirs)).toBe('deleted');
    const sent = server.last(DELETE_ACCOUNT);
    expect(server.userOf(sent?.headers.get('authorization') ?? null)).toBe(guest);
    expect(sent?.headers.get('apikey')).toBe(FAKE_KEY);
    expect(server.count(DELETE_ACCOUNT)).toBe(1);
    expect(account.getState()).toEqual(state);
    expect(stored(phone)).toEqual(before);
    expect(server.count(LOGOUT)).toBe(0);
    expect((await account.serverPort())?.userId).toBe(theirs);
    // The token is forgotten: it is never used twice.
    expect(await account.deleteKeptGuest(guest, theirs)).toBe('not_called');
    expect(server.count(DELETE_ACCOUNT)).toBe(1);
  });

  it('B: never asks when the token is not the recorded guest’s', async () => {
    const { account, server, theirs } = await keptGuest();
    const someone = '99999999-9999-4999-8999-999999999999';
    expect(await account.deleteKeptGuest(someone, theirs)).toBe('not_called');
    expect(server.count(DELETE_ACCOUNT)).toBe(0);
  });

  it('B: never asks when the token is the account’s', async () => {
    const { account, server, guest } = await keptGuest();
    // As if the guest were recorded as the account: the token names both, so nothing is sent.
    expect(await account.deleteKeptGuest(guest, guest)).toBe('not_called');
    expect(server.count(DELETE_ACCOUNT)).toBe(0);
  });

  it('B: never asks while the guest is still the one signed in', async () => {
    const { account, server, guest, theirs } = await keptGuest(false);
    expect(account.getState()).toMatchObject({ kind: 'guest', userId: guest });
    expect(await account.deleteKeptGuest(guest, theirs)).toBe('not_called');
    expect(server.count(DELETE_ACCOUNT)).toBe(0);
  });

  it('keeps nothing for an email account, and nothing once forgotten', async () => {
    const { account, server, guest, theirs } = await keptGuest();
    account.forgetGuestKey();
    expect(await account.deleteKeptGuest(guest, theirs)).toBe('not_called');
    expect(await account.keepGuestKey()).toBe(false);
    expect(await account.deleteKeptGuest(theirs, guest)).toBe('not_called');
    expect(server.count(DELETE_ACCOUNT)).toBe(0);
  });

  it('a refused or lost answer is a failure, and the guest is not tried again', async () => {
    const { account, server, guest, theirs } = await keptGuest();
    server.expireAccessTokens();
    expect(await account.deleteKeptGuest(guest, theirs)).toBe('failed');
    expect(await account.deleteKeptGuest(guest, theirs)).toBe('not_called');
    expect(server.count(DELETE_ACCOUNT)).toBe(1);

    const other = await keptGuest();
    other.server.setOffline(true);
    expect(await other.account.deleteKeptGuest(other.guest, other.theirs)).toBe('failed');
    other.server.setOffline(false);

    const third = await keptGuest();
    third.server.override(DELETE_ACCOUNT, { status: 200, body: { deleted: false } });
    expect(await third.account.deleteKeptGuest(third.guest, third.theirs)).toBe('failed');
    expect(third.server.count(DELETE_ACCOUNT)).toBe(1);
  });
});

describe('signing out (PROMPT 022)', () => {
  const signedIn = async (setup: ReturnType<typeof setUp>) => {
    setup.server.addAccount('dana@example.com');
    const stop = await started(setup.account);
    await setup.account.sendSignInCode('dana@example.com');
    await setup.account.verifySignInCode('dana@example.com', '123456');
    expect(setup.account.getState().kind).toBe('email');
    return stop;
  };

  it('ends the session of this phone only, and the next start makes a new guest', async () => {
    const setup = setUp();
    const { account, server, open } = setup;
    const stop = await signedIn(setup);
    expect(await account.signOut()).toBe(true);
    expect(server.requests.at(-1)?.path).toContain('/logout?scope=local');
    expect(server.count(LOGOUT)).toBe(1);
    expect(account.getState()).toEqual({ kind: 'signed_out' });
    stop();
    // Also when the app is opened again: nothing of the old session is left.
    const again = open();
    await started(again);
    expect(again.getState()).toMatchObject({ kind: 'guest' });
    expect(server.count(SIGNUP)).toBe(2);
  });

  it('works without a connection', async () => {
    const setup = setUp();
    const { account, server } = setup;
    await signedIn(setup);
    server.setOffline(true);
    expect(await account.signOut()).toBe(true);
    expect(account.getState()).toEqual({ kind: 'signed_out' });
  });
});

describe('deleting the account (PROMPT 023)', () => {
  it('stores the request with the user id only, and asking twice is harmless', async () => {
    const { account, server } = setUp();
    await started(account);
    expect(await account.requestDeletion()).toBe('stored');
    expect(await account.requestDeletion()).toBe('stored');
    const state = account.getState();
    const userId = state.kind === 'guest' ? state.userId : '';
    expect(server.last(REQUEST_DELETION)?.body).toEqual({ user_id: userId });
    expect([...server.deletionRequests]).toEqual([userId]);
  });

  it('calls the function as the signed-in user, and sends no user id', async () => {
    const { account, server } = setUp();
    await started(account);
    expect(await account.deleteAccount()).toBe(true);
    const request = server.last(DELETE_ACCOUNT);
    expect(request?.body).toBeNull();
    expect(request?.path).toBe('/functions/v1/delete-account');
    // The signed-in user's own access token, not the key.
    const state = account.getState();
    expect(server.userOf(request?.headers.get('authorization') ?? null)).toBe(
      state.kind === 'guest' ? state.userId : 'not signed in',
    );
    expect(request?.headers.get('apikey')).toBe(FAKE_KEY);
    // Now the account is gone, and a second request says so.
    expect(await account.requestDeletion()).toBe('gone');
  });

  it.each([
    ['is refused', databaseError(403, '42501')],
    ['fails on the server', databaseError(500, 'XX000')],
    ['meets a server without the table', databaseError(404, 'PGRST205')],
  ])('counts as not stored when the request %s', async (_name, answer) => {
    const { account, server } = setUp();
    await started(account);
    server.override(REQUEST_DELETION, answer);
    expect(await account.requestDeletion()).toBe('not_stored');
  });

  it.each([
    ['401', { status: 401, body: { error: 'not_signed_in' } }],
    ['404: the function is not deployed', { status: 404, body: { code: 'NOT_FOUND' } }],
    ['500', { status: 500, body: { error: 'delete_failed' } }],
    ['200 without the word', { status: 200, body: {} }],
    ['200 with something else', { status: 200, body: { deleted: 'yes' } }],
  ])('is not deleted when the function answers %s', async (_name, answer) => {
    const { account, server } = setUp();
    await started(account);
    server.override(DELETE_ACCOUNT, answer);
    expect(await account.deleteAccount()).toBe(false);
    expect(account.getState().kind).toBe('guest');
  });

  it('does nothing without a connection, a session or a backend', async () => {
    const { account, server } = setUp();
    expect(await account.requestDeletion()).toBe('not_stored');
    expect(await account.deleteAccount()).toBe(false);
    expect(server.requests).toEqual([]);
    await started(account);
    server.setOffline(true);
    expect(await account.requestDeletion()).toBe('not_stored');
    expect(await account.deleteAccount()).toBe(false);

    const off = setUp({ config: { kind: 'off', reason: 'not_configured' } });
    expect(await off.account.requestDeletion()).toBe('not_stored');
    expect(await off.account.deleteAccount()).toBe(false);
  });
});

describe('diagnostics', () => {
  it('reports a guest: 8 characters of the id, the last contact and the profile row', async () => {
    const { account, now } = setUp();
    await started(account);
    const result = await account.diagnostics();
    expect(result).toEqual({
      offReason: null,
      keySafe: true,
      session: 'guest',
      userIdStart: '11111111',
      lastContactAt: now(),
      profileReadable: true,
    });
    expect(JSON.stringify(result)).not.toMatch(/eyJ|secret|sb_publishable|1111-4111/);
  });

  it('reports an email session without the address', async () => {
    const { account } = setUp();
    await started(account);
    await account.sendEmailCode('dana@example.com');
    await account.verifyEmailCode('dana@example.com', '123456');
    const result = await account.diagnostics();
    expect(result.session).toBe('email');
    expect(JSON.stringify(result)).not.toContain('example.com');
  });

  it('reports no contact and an unreadable profile when offline', async () => {
    const { account, server } = setUp();
    server.setOffline(true);
    await started(account);
    expect(await account.diagnostics()).toEqual({
      offReason: null,
      keySafe: true,
      session: 'none',
      userIdStart: null,
      lastContactAt: null,
      profileReadable: false,
    });
  });

  it('fails the profile row when the server hides it', async () => {
    const { account, server } = setUp();
    await started(account);
    server.override(READ_PROFILE, { status: 200, body: [] });
    expect((await account.diagnostics()).profileReadable).toBe(false);
  });

  it.each([
    ['not_configured', null],
    ['server_key', false],
    ['invalid_url', true],
  ] as const)('reports why the backend is off: %s', async (reason, keySafe) => {
    const { account, server } = setUp({ config: { kind: 'off', reason } });
    expect(await account.diagnostics()).toMatchObject({ offReason: reason, keySafe });
    expect(server.requests).toEqual([]);
  });
});
