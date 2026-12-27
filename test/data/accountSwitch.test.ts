import { afterEach, describe, expect, it, jest } from '@jest/globals';

import devFlashcards from '@exams/ptce/dev/dev-flashcards.json';
import { USER_DATA_TABLES } from '@/data/repositories/userDataRepository';
import { SAVE_DEBOUNCE_MS } from '@/data/sync/syncService';
import { getTableName } from 'drizzle-orm';

import { databaseError } from '../backend/fakeServer';
import { NOW } from './fixtures';
import {
  EXAM,
  MINUTE,
  OTHER_EXAM,
  SECOND,
  settle,
  syncSetup,
  USER,
  type SyncPhone,
  type SyncSetupOptions,
} from './syncSetup';
import { rows as readRows } from './testDb';

/* PROMPT 022: signing in to an existing account, signing out, and whose data the phone holds. */

const CARD = devFlashcards[0]!;
const DECK = { kind: 'domain', domainId: CARD.domain } as const;
const EMAIL = 'dana@example.com';
const CODE = '123456';
const CONTENT_TABLES = [
  'questions',
  'exam_forms',
  'exam_form_items',
  'flashcards',
  'content_versions',
];

const phones: SyncPhone[] = [];
async function phone(options?: SyncSetupOptions) {
  const made = await syncSetup(options);
  phones.push(made);
  return made;
}
afterEach(() => {
  for (const made of phones.splice(0)) made.stop();
});

function answerQuestion(p: SyncPhone, seed = 1) {
  const set = p.data.practice.buildSet(EXAM, { kind: 'mixed' }, { size: 1, seed });
  if (!set.ok) throw new Error(set.error.code);
  expect(p.data.practice.checkAnswer(EXAM, set.questions[0]!.id, 1, 'practice').ok).toBe(true);
  return set.questions[0]!.id;
}

function startSimulation(p: SyncPhone): string {
  const started = p.data.sessions.startSimulation(EXAM, 1);
  if (!started.ok) throw new Error(started.error.code);
  p.data.sessions.answer(started.attemptId, 1, 2);
  return started.attemptId;
}

function submitted(p: SyncPhone): string {
  const id = startSimulation(p);
  expect(p.data.sessions.submit(id).ok).toBe(true);
  return id;
}

/** One of everything the user can make. */
function makeProgress(p: SyncPhone, seed = 1) {
  p.data.userExams.saveExamSelection(EXAM, '2027-03-01', p.clock());
  const card = p.data.flashcards.addPersonalCard(EXAM, answerQuestion(p, seed));
  if (!card.ok) throw new Error(card.error.code);
  p.data.flashcards.rate(EXAM, DECK, CARD.id, 'good');
  p.data.flashcards.rate(EXAM, { kind: 'my-cards' }, card.card.id, 'again');
  return submitted(p);
}

/** One user's rows on the server. */
const ownRows = (
  server: SyncPhone['server'],
  table: 'personal_cards' | 'flashcard_reviews',
  userId: string,
) => [...server.tables[table].values()].filter((row) => row.user_id === userId);

const contents = (p: SyncPhone, tables: readonly string[]) =>
  Object.fromEntries(
    tables.map((name) => [name, readRows(p.raw, `SELECT * FROM ${name} ORDER BY rowid`)]),
  );
const count = (p: SyncPhone, table: string) => contents(p, [table])[table]!.length;

function currentExam(p: SyncPhone) {
  const read = p.data.userExams.getCurrentExam();
  return read.ok && read.exam !== null ? [read.exam.examId, read.exam.examDate] : null;
}

const nothing = () => undefined;

/** An account with an email and progress, made on another phone. */
async function accountWithProgress() {
  const a = await phone();
  makeProgress(a);
  await a.start();
  expect(await a.account.sendEmailCode(EMAIL)).toEqual({ ok: true });
  expect(await a.account.verifyEmailCode(EMAIL, CODE)).toEqual({ ok: true });
  return a;
}

describe('signing in to an existing account', () => {
  it('replaces the guest progress with the account’s, and sends nothing of the guest to it', async () => {
    const a = await accountWithProgress();
    const b = await phone({ server: a.server, device: 1 });
    b.server.setOffline(true); // the guest's progress is still waiting to be sent
    await b.start();
    answerQuestion(b, 5);
    answerQuestion(b, 6);
    startSimulation(b);
    b.data.userExams.saveExamSelection(OTHER_EXAM, null, b.clock());
    b.server.setOffline(false);
    const content = contents(b, CONTENT_TABLES);
    expect(b.accountSwitch.progress()).toEqual({
      simulations: 1,
      answers: 2,
      reviews: 0,
      cards: 0,
    });

    expect(await b.account.sendSignInCode(EMAIL)).toEqual({ ok: true });
    // The user agreed to the replace warning (D70) that Settings shows for this phone’s progress.
    expect(await b.accountSwitch.signIn(EMAIL, CODE, true)).toEqual({ ok: true });
    // Cleared already, and content is as it was.
    expect(b.accountSwitch.progress()).toEqual({
      simulations: 0,
      answers: 0,
      reviews: 0,
      cards: 0,
    });
    expect(contents(b, CONTENT_TABLES)).toEqual(content);

    const seen: number[] = [];
    const restored = await b.accountSwitch.restore((rows) => seen.push(rows));
    expect(restored).toEqual({
      ok: true,
      progress: { simulations: 1, answers: 1, reviews: 2, cards: 1 },
    });
    expect(seen.at(-1)).toBe(5);
    expect([...seen].sort((x, y) => x - y)).toEqual(seen);
    expect(b.account.getState()).toMatchObject({ kind: 'email', userId: USER });
    expect(currentExam(b)).toEqual([EXAM, '2027-03-01']);
    expect(b.outbox()).toEqual([]);
    await b.advance(10 * MINUTE);
    expect(a.server.tables.practice_answers.size).toBe(1);
    for (const table of ['practice_answers', 'attempts'] as const) {
      expect([...a.server.tables[table].values()].every((row) => row.user_id === USER)).toBe(true);
    }
  });

  it('a wrong code changes nothing, and the guest’s sync goes on', async () => {
    const a = await accountWithProgress();
    const b = await phone({ server: a.server, device: 1 });
    await b.start();
    answerQuestion(b);
    const before = contents(b, ['practice_answers', 'outbox']);
    expect(await b.accountSwitch.signIn(EMAIL, '654321')).toEqual({
      ok: false,
      code: 'wrong_code',
    });
    expect(b.account.getState().kind).toBe('guest');
    expect(contents(b, ['practice_answers'])).toEqual({
      practice_answers: before.practice_answers,
    });
    await settle();
    expect(b.outbox().map((row) => row.status)).toEqual(['sent']);
  });

  it('D79, D81: a guest with progress who did not agree: nothing cleared or sent; Cancel and the sync goes on', async () => {
    const a = await accountWithProgress();
    const b = await phone({ server: a.server, device: 1 });
    b.server.setOffline(true);
    await b.start();
    answerQuestion(b, 5);
    b.server.setOffline(false);
    // sync_account names the owner of this phone's data: the sign-in may note the guest there.
    const all = USER_DATA_TABLES.map(getTableName).filter((name) => name !== 'sync_account');
    const owner = () => readRows(b.raw, 'SELECT user_id FROM sync_account');
    const kept = contents(b, all);
    expect(await b.account.sendSignInCode(EMAIL)).toEqual({ ok: true });
    const guest = b.account.getState();
    expect(guest).toMatchObject({ kind: 'guest' });
    // D81: a guest is asked whether to add the progress, instead of the D79 warning.
    expect(await b.accountSwitch.signIn(EMAIL, CODE)).toEqual({
      ok: false,
      code: 'guest_progress',
    });
    expect(contents(b, all)).toEqual(kept);
    expect(owner()).toEqual([{ user_id: 'userId' in guest ? guest.userId : 'none' }]);
    expect(b.account.getState()).toEqual(guest);
    // While the user decides, nothing is sent: not as the guest, not as the account.
    const heard = b.server.requests.length;
    await b.advance(10 * MINUTE);
    expect(b.server.requests.slice(heard).filter((r) => r.path.startsWith('/rest/v1/'))).toEqual(
      [],
    );
    expect(contents(b, all)).toEqual(kept);

    await b.accountSwitch.cancelReplace();
    expect(b.account.getState()).toEqual(guest);
    await b.advance(SAVE_DEBOUNCE_MS);
    await b.advance(MINUTE);
    expect(b.outbox().map((row) => row.status)).toEqual(['sent']);
    expect(ownRows(a.server, 'flashcard_reviews', USER)).toHaveLength(2);
    expect(
      [...a.server.tables.practice_answers.values()].filter((row) => row.user_id === USER),
    ).toHaveLength(1);
  });

  it('D79: without progress on the phone there is nothing to lose, so no warning', async () => {
    const a = await accountWithProgress();
    const b = await phone({ server: a.server, device: 1 });
    await b.start();
    expect(await b.account.sendSignInCode(EMAIL)).toEqual({ ok: true });
    expect(await b.accountSwitch.signIn(EMAIL, CODE)).toEqual({ ok: true });
    expect(b.account.getState()).toMatchObject({ kind: 'email', userId: USER });
  });

  it('a restore that fails says why, can be repeated, and also goes on by itself', async () => {
    const a = await accountWithProgress();
    const b = await phone({ server: a.server, device: 1 });
    await b.start();
    await b.account.sendSignInCode(EMAIL);
    await b.accountSwitch.signIn(EMAIL, CODE);
    b.server.setOffline(true);
    expect(await b.accountSwitch.restore(nothing)).toEqual({ ok: false, problem: 'connection' });
    b.server.setOffline(false);
    b.server.override('GET /rest/v1/personal_cards', databaseError(503, 'PGRST000'));
    // At once: the user is waiting, so no waiting time counts.
    expect(await b.accountSwitch.restore(nothing)).toEqual({ ok: false, problem: 'server' });
    b.server.override('GET /rest/v1/personal_cards', null);
    await b.advance(MINUTE);
    expect(b.accountSwitch.progress()).toEqual({
      simulations: 1,
      answers: 1,
      reviews: 2,
      cards: 1,
    });
    expect(await b.accountSwitch.restore(nothing)).toMatchObject({ ok: true });
  });

  it.each([
    ['after the session changed, before the old data was cleared', true],
    ['and the guest had never been in contact with the server', false],
  ])(
    'the app closed %s: the next start clears it, and nothing is mixed',
    async (_name, contact) => {
      const a = await accountWithProgress();
      const b = await phone({ server: a.server, device: 1 });
      if (contact) await b.start();
      else {
        b.server.setOffline(true);
        await b.start();
        b.server.setOffline(false);
      }
      b.sync.stop();
      answerQuestion(b, 7);
      await b.account.sendSignInCode(EMAIL);
      // The phone's memory is gone before the data could be cleared.
      const clearing = jest.spyOn(b.data.downloadStore, 'startOver').mockImplementation(() => {
        throw new Error('closed');
      });
      // The user agreed to the replace warning (D70) that Settings shows for this phone’s progress.
      expect(await b.accountSwitch.signIn(EMAIL, CODE, true)).toEqual({ ok: true });
      expect(clearing).toHaveBeenCalled();
      clearing.mockRestore();
      expect(count(b, 'practice_answers')).toBe(1);
      b.stop();
      const { database, server, storage } = b;
      const again = await phone({ database, server, storage, device: 1 });
      await again.start();
      expect(a.server.tables.practice_answers.size).toBe(1);
      expect(again.accountSwitch.progress()).toMatchObject({ answers: 1, simulations: 1 });
      expect(again.outbox()).toEqual([]);
    },
  );
});

describe('signing out', () => {
  it('knows every table: each one is user data or content', async () => {
    const p = await phone();
    const all = readRows(
      p.raw,
      `SELECT name FROM sqlite_master WHERE type = 'table'
         AND name NOT LIKE 'sqlite_%' AND name <> '__drizzle_migrations'`,
    ).map((row) => String(row.name));
    expect(all.sort()).toEqual([...USER_DATA_TABLES.map(getTableName), ...CONTENT_TABLES].sort());
  });

  it('clears the user’s data, keeps content, ends the session and starts as a new guest', async () => {
    const p = await accountWithProgress();
    const content = contents(p, CONTENT_TABLES);
    expect(p.accountSwitch.atStake()).toEqual({ waiting: 0, simulationInProgress: false });
    expect(await p.accountSwitch.signOut()).toBe(true);
    expect(p.account.getState()).toEqual({ kind: 'signed_out' });
    for (const table of USER_DATA_TABLES) expect(count(p, getTableName(table))).toBe(0);
    expect(contents(p, CONTENT_TABLES)).toEqual(content);
    expect(p.server.last('POST /auth/v1/logout')?.path).toContain('scope=local');

    // The app starts again.
    p.stop();
    await p.start();
    const state = p.account.getState();
    expect(state).toMatchObject({ kind: 'guest' });
    const guest = state.kind === 'guest' ? state.userId : '';
    expect(guest).not.toBe(USER);
    expect(p.accountSwitch.progress()).toEqual({
      simulations: 0,
      answers: 0,
      reviews: 0,
      cards: 0,
    });
    // What this guest does goes to its own account, with a first choice of revision 2.
    p.data.userExams.saveExamSelection(OTHER_EXAM, '2027-07-07', p.clock());
    answerQuestion(p);
    await p.advance(SAVE_DEBOUNCE_MS);
    expect(p.server.profiles.get(guest)).toMatchObject({ exam_date: '2027-07-07', revision: 2 });
    const owners = [...p.server.tables.practice_answers.values()].map((row) => row.user_id);
    expect(owners.sort()).toEqual([USER, guest].sort());
    expect(p.server.profiles.get(USER)).toMatchObject({ exam_date: '2027-03-01' });

    // And signing in again brings everything back.
    expect(await p.account.sendSignInCode(EMAIL)).toEqual({ ok: true });
    // The user agreed to the replace warning (D70) that Settings shows for this phone’s progress.
    expect(await p.accountSwitch.signIn(EMAIL, CODE, true)).toEqual({ ok: true });
    expect(await p.accountSwitch.restore(nothing)).toEqual({
      ok: true,
      progress: { simulations: 1, answers: 1, reviews: 2, cards: 1 },
    });
    expect(currentExam(p)).toEqual([EXAM, '2027-03-01']);
  });

  it('counts what would be lost: waiting and refused changes, and a running simulation', async () => {
    const p = await accountWithProgress();
    p.server.refuse((table) => (table === 'practice_answers' ? databaseError(400, '23514') : null));
    answerQuestion(p, 2);
    await p.advance(SAVE_DEBOUNCE_MS);
    await p.advance(2 * MINUTE);
    expect(p.sync.diagnostics().failed).toBe(1);
    p.data.flashcards.rate(EXAM, DECK, CARD.id, 'easy');
    startSimulation(p);
    expect(p.accountSwitch.atStake()).toEqual({ waiting: 2, simulationInProgress: true });
    // "Back up now" tries the refused one again too.
    p.server.refuse(() => null);
    p.sync.retryFailed();
    await settle();
    expect(p.accountSwitch.atStake()).toEqual({ waiting: 0, simulationInProgress: true });
  });

  it('works without a connection: the session leaves the phone', async () => {
    const p = await accountWithProgress();
    p.server.setOffline(true);
    expect(await p.accountSwitch.signOut()).toBe(true);
    expect([...p.storage.plain.values.values()]).toEqual([]);
    expect(count(p, 'practice_answers')).toBe(0);
    p.server.setOffline(false);
    p.stop();
    await p.start();
    expect(p.account.getState().kind).toBe('guest');
  });

  it('when the session cannot be removed, the user is still signed in and everything comes back', async () => {
    const p = await accountWithProgress();
    const signOut = jest.spyOn(p.account, 'signOut').mockResolvedValue(false);
    expect(await p.accountSwitch.signOut()).toBe(false);
    signOut.mockRestore();
    await settle();
    expect(p.account.getState()).toMatchObject({ kind: 'email', userId: USER });
    expect(p.accountSwitch.progress()).toEqual({
      simulations: 1,
      answers: 1,
      reviews: 2,
      cards: 1,
    });
  });

  it('when the database refuses, nothing changes', async () => {
    const p = await accountWithProgress();
    const clear = jest.spyOn(p.data.downloadStore, 'clear').mockImplementation(() => {
      throw new Error('disk full');
    });
    expect(await p.accountSwitch.signOut()).toBe(false);
    clear.mockRestore();
    expect(p.account.getState().kind).toBe('email');
    expect(count(p, 'practice_answers')).toBe(1);
  });
});

describe('deleting the account (PROMPT 023, D74)', () => {
  const serverRows = (p: SyncPhone, userId: string) =>
    Object.entries(p.server.tables).flatMap(([table, stored]) =>
      [...stored.values()].filter((row) => row[table === 'profiles' ? 'id' : 'user_id'] === userId),
    ).length;
  const DELETE = 'POST /functions/v1/delete-account';
  const REQUEST = 'POST /rest/v1/deletion_requests';

  it.each([
    ['an account with an email', true],
    ['a guest', false],
  ])('%s: the server and this phone lose everything, and a new guest starts', async (_n, email) => {
    const p = await (email ? accountWithProgress() : phone());
    if (!email) {
      makeProgress(p);
      await p.start();
    }
    const content = contents(p, CONTENT_TABLES);
    expect(serverRows(p, USER)).toBeGreaterThan(4);
    expect(await p.accountSwitch.deleteAccount()).toBe('deleted');
    // The request is stored before the function is called.
    const order = p.server.requests.map((r) => `${r.method} ${r.path.split('?')[0]}`);
    expect(order.indexOf(REQUEST)).toBeGreaterThan(-1);
    expect(order.indexOf(REQUEST)).toBeLessThan(order.indexOf(DELETE));
    expect(serverRows(p, USER)).toBe(0);
    expect(p.server.deletionRequests.size).toBe(0);
    for (const table of USER_DATA_TABLES) expect(count(p, getTableName(table))).toBe(0);
    expect(contents(p, CONTENT_TABLES)).toEqual(content);
    expect(p.account.getState()).toEqual({ kind: 'signed_out' });

    p.stop();
    await p.start();
    await p.advance(10 * MINUTE);
    const state = p.account.getState();
    expect(state).toMatchObject({ kind: 'guest' });
    expect(state).not.toMatchObject({ userId: USER });
    expect(serverRows(p, USER)).toBe(0);
    expect(p.server.tables.practice_answers.size).toBe(0);
    expect(p.accountSwitch.deletionRequested()).toBe(false);
  });

  it('only the caller’s account is deleted', async () => {
    const a = await accountWithProgress();
    const b = await phone({ server: a.server, device: 1 });
    makeProgress(b, 3);
    await b.start();
    const rowsOfA = serverRows(a, USER);
    expect(await b.accountSwitch.deleteAccount()).toBe('deleted');
    expect(serverRows(a, USER)).toBe(rowsOfA);
    expect(a.server.tables.practice_answers.size).toBe(1);
  });

  it('when the request cannot be stored, nothing changes and the function is not called', async () => {
    const p = await accountWithProgress();
    // The study data. The sync's own notes may change: it starts again.
    const study = USER_DATA_TABLES.map(getTableName).filter((name) => !name.startsWith('sync_'));
    const before = contents(p, study);
    p.server.setOffline(true);
    expect(await p.accountSwitch.deleteAccount()).toBe('not_requested');
    p.server.setOffline(false);
    p.server.override(REQUEST, databaseError(500, 'XX000'));
    expect(await p.accountSwitch.deleteAccount()).toBe('not_requested');
    expect(p.server.count(DELETE)).toBe(0);
    expect(p.accountSwitch.deletionRequested()).toBe(false);
    expect(contents(p, study)).toEqual(before);
    // The sync goes on.
    answerQuestion(p, 9);
    await p.advance(SAVE_DEBOUNCE_MS);
    expect(p.server.tables.practice_answers.size).toBe(2);
  });

  it('when the function fails, the request stays, the phone keeps its data, and trying again works', async () => {
    const p = await accountWithProgress();
    p.server.override(DELETE, { status: 500, body: { error: 'delete_failed' } });
    expect(await p.accountSwitch.deleteAccount()).toBe('requested');
    expect([...p.server.deletionRequests]).toEqual([USER]);
    expect(p.accountSwitch.deletionRequested()).toBe(true);
    expect(p.account.getState()).toMatchObject({ kind: 'email', userId: USER });
    expect(count(p, 'practice_answers')).toBe(1);
    p.server.override(DELETE, null);
    expect(await p.accountSwitch.deleteAccount()).toBe('deleted');
    expect(serverRows(p, USER)).toBe(0);
    expect(count(p, 'practice_answers')).toBe(0);
  });

  it('when the answer gets lost, trying again finds the account gone and finishes', async () => {
    const p = await accountWithProgress();
    p.server.override(DELETE, { status: 504, body: {} });
    expect(await p.accountSwitch.deleteAccount()).toBe('requested');
    p.server.deleteUser(USER); // the server did it after all
    p.server.override(DELETE, null);
    expect(await p.accountSwitch.deleteAccount()).toBe('deleted');
    expect(count(p, 'practice_answers')).toBe(0);
  });

  it('an account deleted later by the owner is never sent again as a new guest’s', async () => {
    const p = await accountWithProgress();
    p.server.override(DELETE, { status: 500, body: {} });
    expect(await p.accountSwitch.deleteAccount()).toBe('requested');
    p.stop();
    p.server.deleteUser(USER);
    // The old session is no longer valid, so the next start makes a new guest.
    const { database, server } = p;
    const next = await phone({ database, server, device: 1, now: NOW + MINUTE });
    await next.start();
    await next.advance(10 * MINUTE);
    expect(next.account.getState().kind).toBe('guest');
    expect(count(next, 'practice_answers')).toBe(0);
    expect(count(next, 'attempts')).toBe(0);
    expect(server.tables.practice_answers.size).toBe(0);
    expect(server.tables.attempts.size).toBe(0);
    expect(next.accountSwitch.deletionRequested()).toBe(false);
  });

  it('the app closed after the account was deleted, before the phone was cleared: the next start clears it', async () => {
    const p = await accountWithProgress();
    const clear = jest.spyOn(p.data.downloadStore, 'clear').mockImplementation(() => {
      throw new Error('closed');
    });
    expect(await p.accountSwitch.deleteAccount()).toBe('deleted');
    clear.mockRestore();
    expect(count(p, 'practice_answers')).toBe(1);
    p.stop();
    await p.start();
    await p.advance(10 * MINUTE);
    expect(count(p, 'practice_answers')).toBe(0);
    expect(p.server.tables.practice_answers.size).toBe(0);
  });

  it('a phone whose database refuses asks for nothing', async () => {
    const p = await accountWithProgress();
    const claim = jest.spyOn(p.data.downloadStore, 'claim').mockImplementation(() => {
      throw new Error('disk full');
    });
    expect(await p.accountSwitch.deleteAccount()).toBe('not_requested');
    claim.mockRestore();
    expect(p.server.count(REQUEST)).toBe(0);
  });

  it('without an account there is nothing to delete', async () => {
    const p = await phone();
    expect(await p.accountSwitch.deleteAccount()).toBe('not_requested');
    expect(p.server.requests).toEqual([]);
  });
});

describe('the revision after a reset (PROMPT 021.1, note a)', () => {
  /** "Reset local data": a new database, the same account on the server at revision 7. */
  async function afterReset() {
    const old = await phone();
    old.data.userExams.saveExamSelection(EXAM, '2027-03-01', NOW);
    await old.start();
    old.server.profiles.set(USER, { ...old.server.profiles.get(USER), revision: 7 });
    old.stop();
    return { server: old.server, storage: old.storage, device: 1 };
  }

  it('a choice made before the first contact counts as the newer one', async () => {
    const p = await phone(await afterReset());
    p.data.userExams.saveExamSelection(OTHER_EXAM, '2027-09-09', NOW + SECOND);
    await p.start();
    expect(currentExam(p)).toEqual([OTHER_EXAM, '2027-09-09']);
    expect(p.server.profiles.get(USER)).toMatchObject({
      current_exam_id: OTHER_EXAM,
      exam_date: '2027-09-09',
      revision: 8,
    });
    expect(p.outbox().map((row) => row.status)).toEqual(['sent']);
  });

  it('without a choice the server’s is taken, and the next choice continues from it', async () => {
    const p = await phone(await afterReset());
    await p.start();
    expect(currentExam(p)).toEqual([EXAM, '2027-03-01']);
    expect(p.outbox()).toEqual([]);
    p.data.userExams.saveExamSelection(OTHER_EXAM, null, NOW + SECOND);
    await p.advance(SAVE_DEBOUNCE_MS);
    expect(p.server.profiles.get(USER)).toMatchObject({ current_exam_id: OTHER_EXAM, revision: 8 });
  });

  it('a choice made while the server cannot be read waits for the first look at it', async () => {
    const options = await afterReset();
    // Not setOffline: the library then tries this read again by itself, in real time.
    options.server.override('GET /rest/v1/profiles', databaseError(400, 'x'));
    const p = await phone(options);
    p.data.userExams.saveExamSelection(OTHER_EXAM, '2027-09-09', NOW + SECOND);
    await p.start();
    p.data.userExams.setExamDate(OTHER_EXAM, '2027-10-10', NOW + 2 * SECOND);
    expect(p.server.count('PATCH /rest/v1/profiles')).toBe(1); // from before the reset
    options.server.override('GET /rest/v1/profiles', null);
    await p.setActive(true);
    await p.advance(MINUTE);
    expect(p.server.profiles.get(USER)).toMatchObject({ exam_date: '2027-10-10', revision: 8 });
  });
});

describe('a lost guest account (PROMPT 021.1, note b)', () => {
  it('everything is sent again for the new guest, with new ids and once', async () => {
    const p = await phone();
    makeProgress(p);
    p.setNow(NOW + SECOND);
    const running = startSimulation(p);
    await p.start();
    const before = contents(p, ['practice_answers', 'flashcard_reviews', 'personal_cards']);
    p.stop();
    // The phone can no longer read its session, so the next start makes a new guest.
    const { database, server } = p;
    const next = await phone({ database, server, device: 1, now: NOW + MINUTE });
    await next.start();
    const state = next.account.getState();
    const guest = state.kind === 'guest' ? state.userId : '';
    expect(guest).not.toBe(USER);
    for (const table of [
      'practice_answers',
      'flashcard_reviews',
      'personal_cards',
      'attempts',
    ] as const) {
      const owners = [...server.tables[table].values()].map((row) => row.user_id);
      const each = table === 'flashcard_reviews' ? 2 : 1;
      expect({ table, own: owners.filter((id) => id === guest).length }).toEqual({
        table,
        own: each,
      });
      expect(owners).toHaveLength(2 * each);
    }
    expect(server.profiles.get(guest)).toMatchObject({ exam_date: '2027-03-01' });
    // The same data as before, under new ids; the review of the personal card still belongs to it.
    const after = contents(next, ['practice_answers', 'flashcard_reviews', 'personal_cards']);
    const withoutIds = (rows: Record<string, unknown>[]) =>
      rows.map(({ id: _id, card_id: _card, ...row }) => row);
    for (const [table, rows] of Object.entries(before)) {
      expect(withoutIds(after[table]!)).toEqual(withoutIds(rows));
    }
    const [card] = after.personal_cards!;
    expect(after.flashcard_reviews!.map((row) => row.card_id)).toEqual([CARD.id, card!.id]);
    // And so it does on the server: the new guest's review points to the new guest's card.
    const [oldCard] = before.personal_cards!;
    expect(card!.id).not.toBe(oldCard!.id);
    expect(ownRows(server, 'personal_cards', guest).map((row) => row.id)).toEqual([card!.id]);
    expect(
      ownRows(server, 'flashcard_reviews', guest)
        .map((row) => row.card_id)
        .sort(),
    ).toEqual([CARD.id, card!.id].sort());
    // The running simulation goes on where it was, and is sent when it is finished.
    expect(next.data.sessions.answer(running, 3, 1).ok).toBe(true);
    expect(next.data.sessions.submit(running).ok).toBe(true);
    await next.advance(SAVE_DEBOUNCE_MS);
    expect(server.tables.attempts.get(running)).toMatchObject({ user_id: guest });
    expect(next.sync.diagnostics()).toMatchObject({ pending: 0, failed: 0 });
  });

  it('reviews of a card removed before are sent with its old id, and still count', async () => {
    const p = await phone();
    makeProgress(p);
    const mine = p.data.flashcards.personalCards(EXAM);
    if (!mine.ok) throw new Error(mine.error.code);
    const removedId = mine.cards[0]!.id;
    await p.start();
    expect(p.data.flashcards.removePersonalCard(EXAM, removedId).ok).toBe(true);
    await p.advance(SAVE_DEBOUNCE_MS);
    /** All of Progress. The simulation's own id is left out: it gets a new one. */
    const history = (of: SyncPhone) => {
      const read = of.data.progress.progress(EXAM);
      if (!read.ok) throw new Error(read.error.code);
      const trend = read.progress.trend.map(({ attemptId: _id, ...point }) => point);
      return { ...read.progress, trend };
    };
    const before = history(p);
    expect(before.trend).toHaveLength(1);
    expect(before.activity.at(-1)!.flashcards).toBe(2);
    p.stop();

    const { database, server } = p;
    const next = await phone({ database, server, device: 1, now: NOW + MINUTE });
    await next.start();
    const state = next.account.getState();
    const guest = state.kind === 'guest' ? state.userId : '';
    expect(guest).not.toBe(USER);
    // The card is gone, so there is no new id to give its review (accepted, D73).
    expect(ownRows(server, 'personal_cards', guest)).toEqual([]);
    const cardIds = [CARD.id, removedId].sort();
    expect(
      ownRows(server, 'flashcard_reviews', guest)
        .map((row) => row.card_id)
        .sort(),
    ).toEqual(cardIds);
    expect(
      readRows(next.raw, 'SELECT card_id FROM flashcard_reviews ORDER BY card_id').map(
        (row) => row.card_id,
      ),
    ).toEqual(cardIds);
    // Nothing breaks: the history is the same as before, My cards is empty, nothing was refused.
    expect(history(next)).toEqual(before);
    expect(next.data.flashcards.personalCards(EXAM)).toMatchObject({ ok: true, cards: [] });
    expect(next.sync.diagnostics()).toMatchObject({ pending: 0, failed: 0 });
  });
});
