import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { USER_DATA_TABLES } from '@/data/repositories/userDataRepository';
import { ENDED_STORAGE_KEY } from '@/data/backend/accountService';
import { SESSION_STORAGE_KEY } from '@/data/backend/client';
import { SAVE_DEBOUNCE_MS } from '@/data/sync/syncService';
import { getTableName } from 'drizzle-orm';

import { authError } from '../backend/fakeServer';
import { allowConsole } from '../setup/consoleGuard';
import { EXAM, MINUTE, syncSetup, USER, type SyncPhone, type SyncSetupOptions } from './syncSetup';
import { rows as readRows } from './testDb';

/*
 * PROMPT 023.1 (D77): an email account's session that the server refuses. Only a deletion the server
 * confirms clears the phone; otherwise the phone keeps everything and sends nothing until the user decides.
 * A lost guest is still sent again under new ids (D73, tested in accountSwitch.test.ts).
 */

const EMAIL = 'dana@example.com';
const CODE = '123456';
const TOKEN = 'POST /auth/v1/token';
const SIGN_UP = 'POST /auth/v1/signup';

const phones: SyncPhone[] = [];
async function phone(options?: SyncSetupOptions) {
  const made = await syncSetup(options);
  phones.push(made);
  return made;
}
afterEach(() => {
  for (const made of phones.splice(0)) made.stop();
});

const STUDY = USER_DATA_TABLES.map(getTableName).filter((name) => !name.startsWith('sync_'));
const study = (p: SyncPhone) =>
  Object.fromEntries(
    STUDY.map((name) => [name, readRows(p.raw, `SELECT * FROM ${name} ORDER BY rowid`)]),
  );
const count = (p: SyncPhone, table: string) =>
  readRows(p.raw, `SELECT COUNT(*) AS n FROM ${table}`)[0]!.n;

function answerQuestion(p: SyncPhone, seed: number) {
  const set = p.data.practice.buildSet(EXAM, { kind: 'mixed' }, { size: 1, seed });
  if (!set.ok) throw new Error(set.error.code);
  expect(p.data.practice.checkAnswer(EXAM, set.questions[0]!.id, 1, 'practice').ok).toBe(true);
}

/** Every row on the server that belongs to someone other than these users. */
const othersRows = (p: SyncPhone, ...userIds: string[]) =>
  Object.entries(p.server.tables).flatMap(([table, stored]) =>
    [...stored.values()].filter(
      (row) => !userIds.includes(String(row[table === 'profiles' ? 'id' : 'user_id'])),
    ),
  );

/**
 * An email account with progress, backed up, and one answer still waiting. `expired`: its sessions are
 * past their time at once, as on a phone opened hours later, so the next start must refresh the stored
 * one. Otherwise its access token is still valid when the phone is opened again.
 */
async function emailPhoneWithWaitingChange(expired: boolean) {
  const p = await phone();
  answerQuestion(p, 1);
  p.data.userExams.saveExamSelection(EXAM, '2027-03-01', p.clock());
  await p.start();
  expect(await p.account.sendEmailCode(EMAIL)).toEqual({ ok: true });
  if (expired) p.server.setSessionLifetime(1);
  expect(await p.account.verifyEmailCode(EMAIL, CODE)).toEqual({ ok: true });
  await p.advance(SAVE_DEBOUNCE_MS);
  expect(p.account.getState()).toMatchObject({ kind: 'email', userId: USER });
  p.server.setOffline(true);
  answerQuestion(p, 2);
  await p.advance(SAVE_DEBOUNCE_MS);
  p.stop();
  p.server.setOffline(false);
  // Real time: the library reads the clock itself to decide that the access token has expired. Work
  // still under way can refresh the session late, so it waits until the server has heard nothing for
  // longer than a session lasts.
  for (let heard = -1; expired && heard !== p.server.requests.length;) {
    heard = p.server.requests.length;
    await new Promise((done) => setTimeout(done, 1100));
  }
  return p;
}

/**
 * The same phone, opened again: its database and its stored session. supabase-js starts up with real
 * timers, so a busy machine may need longer than the fake clock: it waits, up to 5 s, until `ready`.
 */
async function reopen(p: SyncPhone, ready: (phone: SyncPhone) => boolean = () => true) {
  const { database, server, storage } = p;
  const again = await phone({ database, server, storage });
  await again.start();
  await again.advance(MINUTE);
  for (let waited = 0; !ready(again) && waited < 5000; waited += 20) {
    await new Promise((done) => setTimeout(done, 20));
    await again.advance(0);
  }
  return again;
}

const kind = (expected: string) => (p: SyncPhone) => p.account.getState().kind === expected;

describe('the server confirms that the email account was deleted', () => {
  it('clears this phone once, starts a new guest, says so once, and sends nothing of it anywhere', async () => {
    const before = await emailPhoneWithWaitingChange(false);
    before.server.deleteUser(USER);
    const p = await reopen(before, (q) => q.restarts() > 0);
    expect(p.restarts()).toBe(1);
    for (const table of USER_DATA_TABLES) expect(count(p, getTableName(table))).toBe(0);
    expect(p.account.notice()).toBe('account_deleted');

    // The app starts again: a new guest, with nothing of the old account.
    p.stop();
    const next = await reopen(p, kind('guest'));
    const state = next.account.getState();
    expect(state).toMatchObject({ kind: 'guest' });
    const guest = state.kind === 'guest' ? state.userId : '';
    expect(guest).not.toBe(USER);
    expect(othersRows(next, USER, guest)).toEqual([]);
    expect(othersRows(next, USER)).toEqual([...next.server.profiles.values()]);
    expect(next.server.tables.practice_answers.size).toBe(0);
    expect(next.account.notice()).toBe('account_deleted');
    next.account.dismissNotice();
    next.stop();
    expect((await reopen(next)).account.notice()).toBeNull();
  });

  it('is found when the app comes back to the foreground, and clears the phone', async () => {
    const before = await emailPhoneWithWaitingChange(false);
    const p = await reopen(before, kind('email'));
    expect(p.account.getState().kind).toBe('email');
    p.server.deleteUser(USER);
    await p.setActive(false);
    p.setNow(p.clock() + 2 * MINUTE);
    await p.setActive(true);
    expect(p.restarts()).toBe(1);
    expect(count(p, 'practice_answers')).toBe(0);
    expect(p.account.getState()).toEqual({ kind: 'signed_out' });
  });
});

describe('a confirmed deletion clears only data of the configured project (D78)', () => {
  const project = (p: SyncPhone) => readRows(p.raw, 'SELECT user_id, project FROM sync_account');

  it('the sync notes the configured project once that project has answered as this user', async () => {
    const p = await emailPhoneWithWaitingChange(false);
    expect(project(p)).toEqual([{ user_id: USER, project: 'backend.test' }]);
  });

  it.each([
    ['whose project is not known (from before migration 0011)', null],
    ['of another project', 'other-project.supabase.co'],
  ])('data %s: every row stays, nothing is sent, no guest is made, signed out', async (_, from) => {
    const before = await emailPhoneWithWaitingChange(false);
    before.raw.run(`UPDATE sync_account SET project = ${from === null ? 'NULL' : `'${from}'`}`);
    const kept = study(before);
    const outbox = before.outbox();
    before.server.deleteUser(USER);
    const heard = before.server.requests.length;
    const p = await reopen(before, kind('session_ended'));
    expect(p.account.getState()).toEqual({
      kind: 'session_ended',
      userId: USER,
      maskedEmail: 'd***@example.com',
    });
    expect(study(p)).toEqual(kept);
    expect(p.outbox()).toEqual(outbox);
    expect(project(p)).toEqual([{ user_id: USER, project: from }]);
    expect(p.restarts()).toBe(0);
    expect(p.account.notice()).toBeNull();
    await p.setActive(false);
    p.setNow(p.clock() + 2 * MINUTE);
    await p.setActive(true);
    await p.advance(60 * MINUTE);
    const asked = p.server.requests.slice(heard).map((r) => `${r.method} ${r.path}`);
    expect(asked.filter((r) => r.includes('/rest/v1/') || r.includes('/functions/'))).toEqual([]);
    expect(p.server.count(SIGN_UP)).toBe(1);
    // Signing in again may give another user of the configured project: the user is warned first.
    expect(p.accountSwitch.isOwnAccount(EMAIL)).toBe(false);

    // Still so after the app is opened again.
    p.stop();
    const again = await reopen(p, kind('session_ended'));
    expect(again.account.getState().kind).toBe('session_ended');
    expect(study(again)).toEqual(kept);
    expect(again.server.count(SIGN_UP)).toBe(1);
    expect(again.restarts()).toBe(0);
  });

  it('an old row gets its project only after the configured project answered as the same user', async () => {
    const before = await emailPhoneWithWaitingChange(false);
    before.raw.run('UPDATE sync_account SET project = NULL');
    before.server.setOffline(true);
    const p = await reopen(before, kind('email'));
    await p.advance(10 * MINUTE);
    expect(project(p)).toEqual([{ user_id: USER, project: null }]);
    // Another user is not this data's owner, whatever the server said about them.
    p.data.downloadStore.confirmProject('99999999-9999-4999-8999-999999999999', 'backend.test');
    expect(project(p)).toEqual([{ user_id: USER, project: null }]);

    p.server.setOffline(false);
    // The user asks for a download: the configured project answers as this user.
    expect(await p.sync.restore(() => undefined)).toMatchObject({ ok: true });
    expect(project(p)).toEqual([{ user_id: USER, project: 'backend.test' }]);
    // A project that is known is never changed.
    p.data.downloadStore.confirmProject(USER, 'other-project.supabase.co');
    expect(project(p)).toEqual([{ user_id: USER, project: 'backend.test' }]);
  });
});

/**
 * An email account whose session the server refused, as the app leaves it once that has happened (shown
 * by the first test below): the session is gone from the phone and the account is noted as ended. Opening
 * it asks the server nothing, so supabase-js has no refusal to report: for the tests that use this, the
 * refusal is not the point.
 */
async function endedPhone() {
  const before = await emailPhoneWithWaitingChange(false);
  before.server.revokeSessions(USER);
  const stored = before.storage.open();
  await stored.prepare();
  await stored.removeItem(SESSION_STORAGE_KEY);
  await stored.setItem(
    ENDED_STORAGE_KEY,
    JSON.stringify({ userId: USER, email: EMAIL, deleted: false }),
  );
  return reopen(before, kind('session_ended'));
}

describe('the server refuses the session, and deletion cannot be confirmed', () => {
  it.each([
    ['the account was deleted, but the access token is too old to ask', true],
    ['the account still exists', false],
  ])('%s: everything stays, nothing is sent, no guest is made', async (_name, deleted) => {
    // supabase-js warns about a refused refresh token when it meets one while starting up, depending on
    // timing. Here that refusal is the point of the test.
    allowConsole('warn', /^AuthApiError: server text for refresh_token_not_found$/);
    const before = await emailPhoneWithWaitingChange(true);
    const kept = study(before);
    if (deleted) before.server.deleteUser(USER);
    else before.server.revokeSessions(USER);
    before.server.expireAccessTokens();
    const writesBefore = before.server.requests.length;
    const p = await reopen(before, kind('session_ended'));
    expect(p.account.getState()).toEqual({
      kind: 'session_ended',
      userId: USER,
      maskedEmail: 'd***@example.com',
    });
    expect(study(p)).toEqual(kept);
    expect(p.outbox().filter((row) => row.status === 'pending')).toHaveLength(1);
    expect(p.server.count(SIGN_UP)).toBe(1);
    await p.setActive(false);
    await p.setActive(true);
    await p.advance(60 * MINUTE);
    const asked = p.server.requests.slice(writesBefore).map((r) => `${r.method} ${r.path}`);
    expect(asked.filter((r) => r.includes('/rest/v1/'))).toEqual([]);
    expect(p.restarts()).toBe(0);

    // Still so after the app is opened again.
    p.stop();
    const again = await reopen(p, kind('session_ended'));
    expect(again.account.getState().kind).toBe('session_ended');
    expect(study(again)).toEqual(kept);
    expect(again.server.count(SIGN_UP)).toBe(1);
  });

  it.each([
    ['its project stored', 'backend.test'],
    ['its project not known (a row from before migration 0011)', null],
  ])(
    'the whole path, with %s: a real refusal, then signing in to the same account without a warning, keeps every row and sends what was waiting',
    async (_, from) => {
      // The refusal is part of this test: supabase-js may warn about it while starting up.
      allowConsole('warn', /^AuthApiError: server text for refresh_token_not_found$/);
      const before = await emailPhoneWithWaitingChange(true);
      before.raw.run(`UPDATE sync_account SET project = ${from === null ? 'NULL' : `'${from}'`}`);
      before.server.revokeSessions(USER);
      before.server.expireAccessTokens();
      const p = await reopen(before, kind('session_ended'));
      expect(p.account.getState()).toMatchObject({ kind: 'session_ended', userId: USER });
      expect(p.restarts()).toBe(0);
      // Settings shows no replace warning for this address.
      expect(p.accountSwitch.isOwnAccount(EMAIL)).toBe(true);
      const kept = study(p);

      expect(await p.account.sendSignInCode(EMAIL)).toEqual({ ok: true });
      expect(await p.accountSwitch.signIn(EMAIL, CODE)).toEqual({ ok: true });
      expect(p.account.getState()).toMatchObject({ kind: 'email', userId: USER });
      expect(study(p)).toEqual(kept);
      expect(await p.accountSwitch.restore(() => undefined)).toMatchObject({ ok: true });
      await p.advance(SAVE_DEBOUNCE_MS);
      expect(p.server.tables.practice_answers.size).toBe(2);
      expect(p.sync.diagnostics()).toMatchObject({ pending: 0, failed: 0 });
      expect(othersRows(p, USER)).toEqual([]);
      // The configured project has now answered as this user (D78).
      expect(readRows(p.raw, 'SELECT project FROM sync_account')).toEqual([
        { project: 'backend.test' },
      ]);
    },
  );

  it('signing in again to the same account keeps everything and sends what was waiting', async () => {
    const p = await endedPhone();
    expect(p.account.getState().kind).toBe('session_ended');
    expect(p.accountSwitch.isOwnAccount(' Dana@Example.com ')).toBe(true);
    expect(p.accountSwitch.isOwnAccount('other@example.com')).toBe(false);
    const kept = study(p);

    expect(await p.account.sendSignInCode(EMAIL)).toEqual({ ok: true });
    expect(await p.accountSwitch.signIn(EMAIL, CODE)).toEqual({ ok: true });
    expect(p.account.getState()).toMatchObject({ kind: 'email', userId: USER });
    expect(study(p)).toEqual(kept);
    expect(await p.accountSwitch.restore(() => undefined)).toMatchObject({ ok: true });
    await p.advance(SAVE_DEBOUNCE_MS);
    expect(p.server.tables.practice_answers.size).toBe(2);
    expect(p.sync.diagnostics()).toMatchObject({ pending: 0, failed: 0 });

    // The mark is gone: the next start is an ordinary one.
    p.stop();
    p.server.setSessionLifetime(3600);
    expect((await reopen(p, kind('email'))).account.getState()).toMatchObject({
      kind: 'email',
      userId: USER,
    });
  });

  it('signing in to another account clears this phone, and sends none of it there', async () => {
    const p = await endedPhone();
    const other = p.server.addAccount('other@example.com');
    expect(await p.account.sendSignInCode('other@example.com')).toEqual({ ok: true });
    expect(await p.accountSwitch.signIn('other@example.com', CODE)).toEqual({ ok: true });
    expect(p.account.getState()).toMatchObject({ kind: 'email', userId: other });
    expect(count(p, 'practice_answers')).toBe(0);
    await p.advance(10 * MINUTE);
    expect(othersRows(p, USER, other).length).toBe(0);
    expect(
      [...p.server.tables.practice_answers.values()].filter((row) => row.user_id === other),
    ).toEqual([]);
  });

  it('"Start fresh" clears this phone and the next start is a new guest with nothing of it', async () => {
    const p = await endedPhone();
    const onServer = [...p.server.tables.practice_answers.values()];
    expect(await p.accountSwitch.startFresh()).toBe(true);
    for (const table of USER_DATA_TABLES) expect(count(p, getTableName(table))).toBe(0);
    p.stop();
    const next = await reopen(p, kind('guest'));
    const state = next.account.getState();
    expect(state.kind).toBe('guest');
    const guest = state.kind === 'guest' ? state.userId : '';
    // Nothing was sent after the user chose to start fresh, and nothing for the new guest.
    expect([...next.server.tables.practice_answers.values()]).toEqual(onServer);
    expect(onServer.every((row) => row.user_id === USER)).toBe(true);
    expect(guest).not.toBe(USER);
    expect(next.account.notice()).toBeNull();
  });
});

describe('a session that cannot be refreshed for another reason (D77 c)', () => {
  // supabase-js reports a failed refresh while starting up, depending on timing: a network failure or a
  // 502 to 504 as a warning, other errors as an error. Here that failure is the point of the test.
  beforeEach(() => {
    allowConsole('warn', /^AuthRetryableFetchError: /);
    allowConsole('error', /^AuthApiError: server text for unexpected_failure$/);
  });

  it.each([
    ['no connection', null],
    ['the sign-in server is unavailable', { status: 503, body: { msg: 'unavailable' } }],
    ['the sign-in server fails', authError(500, 'unexpected_failure')],
  ])('%s: nothing is cleared and no guest is made', async (_name, answer) => {
    const before = await emailPhoneWithWaitingChange(true);
    const kept = study(before);
    if (answer === null) before.server.setOffline(true);
    else before.server.override(TOKEN, answer);
    const p = await reopen(before);
    expect(study(p)).toEqual(kept);
    expect(p.server.count(SIGN_UP)).toBe(1);
    expect(p.restarts()).toBe(0);
    expect(['email', 'session_ended']).toContain(p.account.getState().kind);
    // Once the server answers again, a session that was kept goes on, and the waiting answer is sent.
    p.server.setOffline(false);
    p.server.override(TOKEN, null);
    await p.setActive(false);
    await p.setActive(true);
    await p.advance(MINUTE);
    if (p.account.getState().kind === 'email') {
      expect(p.server.tables.practice_answers.size).toBe(2);
    }
    expect(othersRows(p, USER)).toEqual([]);
  });
});

describe('an email account is never sent again as a new guest’s (D77 a)', () => {
  it('data from before migration 0010, whose owner is not known, is never taken for a guest’s', async () => {
    const p = await phone();
    answerQuestion(p, 1);
    await p.start();
    await p.advance(SAVE_DEBOUNCE_MS);
    expect(readRows(p.raw, 'SELECT owner_is_guest FROM sync_account')).toEqual([
      { owner_is_guest: 1 },
    ]);
    p.stop();
    p.raw.run('UPDATE sync_account SET owner_is_guest = NULL');
    const { database, server } = p;
    const next = await phone({ database, server, device: 1 });
    await next.start();
    await next.advance(MINUTE);
    expect(next.account.getState().kind).toBe('guest');
    expect(count(next, 'practice_answers')).toBe(0);
    expect(server.tables.practice_answers.size).toBe(1);
  });

  it('the sync fills in the owner kind, and a guest who adds an email becomes an email owner', async () => {
    const p = await emailPhoneWithWaitingChange(false);
    expect(readRows(p.raw, 'SELECT owner_is_guest FROM sync_account')).toEqual([
      { owner_is_guest: 0 },
    ]);
  });

  it('a phone that lost an email account’s session clears its data for the new guest', async () => {
    const before = await emailPhoneWithWaitingChange(true);
    // The stored session is gone (not refused): the phone makes a new guest.
    const { database, server } = before;
    const p = await phone({ database, server, device: 1 });
    await p.start();
    await p.advance(MINUTE);
    const state = p.account.getState();
    expect(state.kind).toBe('guest');
    const guest = state.kind === 'guest' ? state.userId : '';
    expect(count(p, 'practice_answers')).toBe(0);
    expect(othersRows(p, USER, guest)).toEqual([]);
    expect(
      [...p.server.tables.practice_answers.values()].filter((row) => row.user_id === guest),
    ).toEqual([]);
  });
});
