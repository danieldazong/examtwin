import { afterEach, describe, expect, it, jest } from '@jest/globals';

import devFlashcards from '@exams/ptce/dev/dev-flashcards.json';
import { PAGE_SIZE } from '@/data/sync/download';
import { SyncStorageError } from '@/data/sync/syncStore';

import { databaseError } from '../backend/fakeServer';
import { NOW } from './fixtures';
import {
  EXAM,
  MINUTE,
  OTHER_EXAM,
  SECOND,
  syncSetup,
  USER,
  type SyncPhone,
  type SyncSetupOptions,
} from './syncSetup';
import { rows as readRows } from './testDb';

/*
 * PROMPT 024.1 (D81): adding this phone's guest progress to an existing account, or not. Real data layer,
 * real account service and Supabase library; only the server is a fake.
 */

const CARD = devFlashcards[0]!;
const DECK = { kind: 'domain', domainId: CARD.domain } as const;
const EMAIL = 'dana@example.com';
const CODE = '123456';
const TABLES = ['practice_answers', 'flashcard_reviews', 'personal_cards', 'attempts'] as const;
type Table = (typeof TABLES)[number];

const phones: SyncPhone[] = [];
async function phone(options?: SyncSetupOptions) {
  const made = await syncSetup(options);
  phones.push(made);
  return made;
}
afterEach(() => {
  jest.restoreAllMocks();
  for (const made of phones.splice(0)) made.stop();
});

function answerQuestion(p: SyncPhone, seed = 1): string {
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

function addCard(p: SyncPhone, questionId: string): string {
  const card = p.data.flashcards.addPersonalCard(EXAM, questionId);
  if (!card.ok) throw new Error(card.error.code);
  return card.card.id;
}

/** The account, made on another phone: an exam choice, an answer, a card, two reviews, a simulation. */
async function accountWithProgress() {
  const a = await phone();
  a.data.userExams.saveExamSelection(EXAM, '2027-03-01', a.clock());
  const card = addCard(a, answerQuestion(a, 1));
  a.data.flashcards.rate(EXAM, DECK, CARD.id, 'good');
  a.data.flashcards.rate(EXAM, { kind: 'my-cards' }, card, 'again');
  const sim = startSimulation(a);
  expect(a.data.sessions.submit(sim).ok).toBe(true);
  await a.start();
  expect(await a.account.sendEmailCode(EMAIL)).toEqual({ ok: true });
  expect(await a.account.verifyEmailCode(EMAIL, CODE)).toEqual({ ok: true });
  return { a, accountCard: card };
}

/**
 * The guest phone: a card for the question the account has a card for (with a review), two answers, a
 * finished simulation, one still running, and another exam choice. Backed up to the guest first.
 */
async function guestWithProgress(server: SyncPhone['server'], options: SyncSetupOptions = {}) {
  const b = await phone({ server, device: 1, ...options });
  await b.start();
  const state = b.account.getState();
  const guest = state.kind === 'guest' ? state.userId : '';
  expect(guest).not.toBe('');
  b.data.userExams.saveExamSelection(OTHER_EXAM, null, b.clock());
  const twin = addCard(b, answerQuestion(b, 1));
  b.data.flashcards.rate(EXAM, { kind: 'my-cards' }, twin, 'easy');
  answerQuestion(b, 5);
  const finished = startSimulation(b);
  expect(b.data.sessions.submit(finished).ok).toBe(true);
  b.setNow(NOW + SECOND);
  const running = startSimulation(b);
  await b.advance(MINUTE);
  expect(owned(server, 'practice_answers', guest)).toHaveLength(2);
  return { b, guest, twin, running };
}

const owned = (server: SyncPhone['server'], table: Table, userId: string) =>
  [...server.tables[table].values()].filter((row) => row.user_id === userId);

const counts = (server: SyncPhone['server'], userId: string) =>
  Object.fromEntries(TABLES.map((table) => [table, owned(server, table, userId).length]));

const local = (p: SyncPhone, table: string) => readRows(p.raw, `SELECT * FROM ${table}`);

const mark = (p: SyncPhone) =>
  readRows(p.raw, 'SELECT user_id, merge_into, merge_cards, owner_is_guest FROM sync_account');

function currentExam(p: SyncPhone) {
  const read = p.data.userExams.getCurrentExam();
  return read.ok && read.exam !== null ? [read.exam.examId, read.exam.examDate] : null;
}

const deletions = (server: SyncPhone['server']) =>
  server.requests
    .filter((r) => r.method === 'POST' && r.path === '/functions/v1/delete-account')
    .map((r) => server.userOf(r.headers.get('authorization')));

/** The account's rows once the guest's were added: its own, and the guest's but the twin card. */
const MERGED = { practice_answers: 3, flashcard_reviews: 3, personal_cards: 1, attempts: 2 };
const ACCOUNT_ONLY = { practice_answers: 1, flashcard_reviews: 2, personal_cards: 1, attempts: 1 };

/** Up to the question, after the code was checked. */
async function asked(b: SyncPhone) {
  expect(await b.account.sendSignInCode(EMAIL)).toEqual({ ok: true });
  expect(await b.accountSwitch.signIn(EMAIL, CODE)).toEqual({
    ok: false,
    code: 'guest_progress',
  });
}

/** The phone opened again with the same database and stored session. */
async function reopen(b: SyncPhone, now = NOW + 10 * MINUTE) {
  b.stop();
  const c = await phone({
    database: b.database,
    storage: b.storage,
    server: b.server,
    device: 2,
    now,
  });
  await c.start();
  await c.advance(MINUTE);
  return c;
}

describe('"Add my progress" (D81)', () => {
  it('adds every guest row to the account once, keeps the account’s card and exam, and deletes the guest', async () => {
    const { a, accountCard } = await accountWithProgress();
    const { b, guest, twin, running } = await guestWithProgress(a.server);
    await asked(b);
    expect(await b.accountSwitch.addGuestProgress()).toEqual({ ok: true });
    expect(b.account.getState()).toMatchObject({ kind: 'email', userId: USER });
    // Before anything is downloaded: what came from this phone.
    expect(b.accountSwitch.added()).toEqual({ simulations: 2, answers: 2, reviews: 1, cards: 0 });

    const restored = await b.accountSwitch.restore(() => undefined);
    expect(restored).toMatchObject({ ok: true });
    await b.advance(MINUTE);

    expect(counts(a.server, USER)).toEqual(MERGED);
    // The guest's card for the account's question is gone; its review now belongs to the account's card.
    expect(local(b, 'personal_cards').map((row) => row.id)).toEqual([accountCard]);
    expect(owned(a.server, 'personal_cards', USER).map((row) => row.id)).toEqual([accountCard]);
    expect(local(b, 'flashcard_reviews').filter((row) => row.card_id === twin)).toEqual([]);
    const easy = owned(a.server, 'flashcard_reviews', USER).filter((r) => r.rating === 'easy');
    expect(easy.map((row) => row.card_id)).toEqual([accountCard]);
    // The account's exam choice wins, here and on the server.
    expect(currentExam(b)).toEqual([EXAM, '2027-03-01']);
    expect(a.server.profiles.get(USER)).toMatchObject({ current_exam_id: EXAM });
    expect(b.outbox().filter((row) => row.status !== 'sent')).toHaveLength(1); // the running one

    // A: every merged row is on the server, so the old guest is deleted with its own token.
    expect(deletions(a.server)).toEqual([guest]);
    expect(counts(a.server, guest)).toEqual({
      practice_answers: 0,
      flashcard_reviews: 0,
      personal_cards: 0,
      attempts: 0,
    });
    // That deletion never touched the session or this phone's data.
    expect(b.account.getState()).toMatchObject({ kind: 'email', userId: USER });
    expect(local(b, 'practice_answers')).toHaveLength(3);

    // The running simulation goes on in the account.
    expect(b.data.sessions.answer(running, 3, 1).ok).toBe(true);
    expect(b.data.sessions.submit(running).ok).toBe(true);
    await b.advance(MINUTE);
    expect(owned(a.server, 'attempts', USER)).toHaveLength(3);
    expect(b.outbox().filter((row) => row.status !== 'sent')).toEqual([]);
  });

  it('takes the guest’s exam choice only when the account has none, above the server’s revision', async () => {
    const a = await phone();
    answerQuestion(a, 2);
    await a.start();
    expect(await a.account.sendEmailCode(EMAIL)).toEqual({ ok: true });
    expect(await a.account.verifyEmailCode(EMAIL, CODE)).toEqual({ ok: true });
    a.server.profiles.set(USER, { ...a.server.profiles.get(USER), revision: 4 });
    const { b } = await guestWithProgress(a.server);
    await asked(b);
    expect(await b.accountSwitch.addGuestProgress()).toEqual({ ok: true });
    await b.accountSwitch.restore(() => undefined);
    await b.advance(MINUTE);
    expect(currentExam(b)).toEqual([OTHER_EXAM, null]);
    expect(a.server.profiles.get(USER)).toMatchObject({ current_exam_id: OTHER_EXAM, revision: 5 });
  });

  it('C: reads every page of the account’s cards, so a twin on a later page is found too', async () => {
    const { a } = await accountWithProgress();
    const { b, twin } = await guestWithProgress(a.server);
    const questionId = String(local(b, 'personal_cards')[0]!.question_id);
    // More than a page of the account's cards; the one for the guest's question is the newest.
    const at = (n: number) => new Date(NOW - 3_600_000 + n * SECOND).toISOString();
    for (let n = 0; n < PAGE_SIZE + 20; n += 1) {
      const id = `cccccccc-0000-4000-8000-${String(n).padStart(12, '0')}`;
      a.server.tables.personal_cards.set(id, {
        id,
        user_id: USER,
        exam_id: EXAM,
        question_id: `PTCE-PAGE-${n}`,
        created_at: at(n),
        deleted_at: null,
      });
      a.server.setChangedAt('personal_cards', id, at(n).replace('Z', '000+00:00'));
    }
    const late = 'dddddddd-0000-4000-8000-000000000001';
    a.server.tables.personal_cards.set(late, {
      id: late,
      user_id: USER,
      exam_id: EXAM,
      question_id: questionId,
      created_at: at(0),
      deleted_at: null,
    });
    a.server.setChangedAt('personal_cards', late, at(PAGE_SIZE + 30).replace('Z', '000+00:00'));
    // The account's own card for this question is newer, so the older one (\`late\`) stays.
    const own = owned(a.server, 'personal_cards', USER).find((r) => r.question_id === questionId);
    expect(own).toBeDefined();

    await asked(b);
    const from = a.server.requests.length;
    expect(await b.accountSwitch.addGuestProgress()).toEqual({ ok: true });
    const pages = a.server.requests
      .slice(from)
      .filter((r) => r.method === 'GET' && r.path.startsWith('/rest/v1/personal_cards'));
    expect(pages).toHaveLength(2);
    expect(JSON.parse(String(mark(b)[0]?.merge_cards ?? 'null'))).toBeNull(); // cleared by the merge
    expect(local(b, 'personal_cards').map((row) => row.id)).toEqual([]);
    expect(local(b, 'flashcard_reviews').find((row) => row.rating === 'easy')).toMatchObject({
      card_id: late,
    });
    expect(local(b, 'flashcard_reviews').some((row) => row.card_id === twin)).toBe(false);
  });

  it('without a connection to read the account’s cards: says offline, nothing changes, the question stays', async () => {
    const { a } = await accountWithProgress();
    const { b, guest } = await guestWithProgress(a.server);
    const before = local(b, 'practice_answers');
    await asked(b);
    a.server.override('GET /rest/v1/personal_cards', databaseError(503, 'x'));
    expect(await b.accountSwitch.addGuestProgress()).toEqual({ ok: false, code: 'offline' });
    expect(b.account.getState()).toEqual({ kind: 'guest', userId: guest });
    expect(local(b, 'practice_answers')).toEqual(before);
    expect(mark(b)).toEqual([
      { user_id: guest, merge_into: null, merge_cards: null, owner_is_guest: 1 },
    ]);
    a.server.override('GET /rest/v1/personal_cards', null);
    expect(await b.accountSwitch.addGuestProgress()).toEqual({ ok: true });
    await b.accountSwitch.restore(() => undefined);
    await b.advance(MINUTE);
    expect(counts(a.server, USER)).toEqual(MERGED);
  });

  it('Cancel: only the new session ends, the mark is not written, and the guest’s sync goes on', async () => {
    const { a } = await accountWithProgress();
    const { b, guest } = await guestWithProgress(a.server);
    await asked(b);
    await b.accountSwitch.cancelReplace();
    expect(b.account.getState()).toEqual({ kind: 'guest', userId: guest });
    expect(mark(b)[0]).toMatchObject({ merge_into: null });
    expect(await b.accountSwitch.addGuestProgress()).toEqual({ ok: false, code: 'unknown' });
    b.data.flashcards.rate(EXAM, DECK, CARD.id, 'good');
    await b.advance(MINUTE);
    expect(owned(a.server, 'flashcard_reviews', guest)).toHaveLength(2);
    expect(counts(a.server, USER)).toEqual(ACCOUNT_ONLY);
    expect(deletions(a.server)).toEqual([]);
  });
});

describe('"Don’t add it" (D81)', () => {
  it('replaces this phone’s progress with the account’s, then deletes the old guest', async () => {
    const { a } = await accountWithProgress();
    const { b, guest } = await guestWithProgress(a.server);
    await asked(b);
    expect(await b.accountSwitch.confirmReplace()).toEqual({ ok: true });
    await b.accountSwitch.restore(() => undefined);
    await b.advance(MINUTE);
    expect(counts(a.server, USER)).toEqual(ACCOUNT_ONLY);
    expect(local(b, 'practice_answers')).toHaveLength(1);
    expect(deletions(a.server)).toEqual([guest]);
    expect(counts(a.server, guest)).toEqual({
      practice_answers: 0,
      flashcard_reviews: 0,
      personal_cards: 0,
      attempts: 0,
    });
    expect(b.account.getState()).toMatchObject({ kind: 'email', userId: USER });
  });

  it('when the replacement did not finish, the guest is not deleted', async () => {
    const { a } = await accountWithProgress();
    const { b } = await guestWithProgress(a.server);
    await asked(b);
    jest.spyOn(b.data.downloadStore, 'startOver').mockImplementationOnce(() => {
      throw new SyncStorageError('refused');
    });
    expect(await b.accountSwitch.confirmReplace()).toEqual({ ok: true });
    await b.accountSwitch.restore(() => undefined);
    await b.advance(MINUTE);
    expect(deletions(a.server)).toEqual([]);
    // The sync cleared the guest's data before anything else.
    expect(counts(a.server, USER)).toEqual(ACCOUNT_ONLY);
  });
});

describe('A: the old guest waits until the server has every merged row', () => {
  it('merged rows waiting to upload survive the account download, and the guest stays until they are sent', async () => {
    const { a } = await accountWithProgress();
    const { b, guest } = await guestWithProgress(a.server);
    let refusing = true;
    a.server.refuse((table, row) =>
      refusing && table === 'practice_answers' && row.user_id === USER
        ? databaseError(400, '23514')
        : null,
    );
    await asked(b);
    expect(await b.accountSwitch.addGuestProgress()).toEqual({ ok: true });
    expect(await b.accountSwitch.restore(() => undefined)).toMatchObject({ ok: true });
    // Downloaded, and the guest's two answers are still here, waiting.
    expect(local(b, 'practice_answers')).toHaveLength(3);
    const waiting = b.outbox().filter((row) => row.payload.eventType === 'practice.answer');
    expect(waiting.map((row) => row.status)).toEqual(['pending', 'pending']);
    expect(deletions(a.server)).toEqual([]);

    refusing = false;
    await b.advance(10 * MINUTE);
    expect(counts(a.server, USER)).toEqual(MERGED);
    expect(deletions(a.server)).toEqual([guest]);
  });

  it('a merged row the server refuses for good: the guest is never deleted', async () => {
    const { a } = await accountWithProgress();
    const { b, guest } = await guestWithProgress(a.server);
    a.server.refuse((table, row) =>
      table === 'practice_answers' && row.user_id === USER ? databaseError(400, '23514') : null,
    );
    await asked(b);
    expect(await b.accountSwitch.addGuestProgress()).toEqual({ ok: true });
    await b.accountSwitch.restore(() => undefined);
    for (let i = 0; i < 6; i += 1) await b.advance(30 * MINUTE);
    expect(b.outbox().some((row) => row.status === 'failed')).toBe(true);
    a.server.refuse(() => null);
    b.sync.retryFailed();
    await b.advance(MINUTE);
    expect(counts(a.server, USER)).toEqual(MERGED);
    expect(deletions(a.server)).toEqual([]);
    expect(owned(a.server, 'practice_answers', guest)).toHaveLength(2);
  });

  it('a token past its time: the server refuses the deletion and the guest stays, signed in as before', async () => {
    const { a } = await accountWithProgress();
    const { b, guest } = await guestWithProgress(a.server);
    await asked(b);
    expect(await b.accountSwitch.addGuestProgress()).toEqual({ ok: true });
    // The guest's token runs out while the merged rows are being sent.
    a.server.whileSending('POST /rest/v1/practice_answers', () => a.server.expireAccessTokens());
    await b.accountSwitch.restore(() => undefined);
    await b.advance(MINUTE);
    expect(counts(a.server, USER)).toEqual(MERGED);
    expect(deletions(a.server)).toEqual([guest]);
    expect(owned(a.server, 'practice_answers', guest)).toHaveLength(2);
    expect(b.account.getState()).toMatchObject({ kind: 'email', userId: USER });
  });

  it('signed out before the rows were sent: the guest is not deleted', async () => {
    const { a } = await accountWithProgress();
    const { b } = await guestWithProgress(a.server);
    await asked(b);
    a.server.setOffline(false);
    expect(await b.accountSwitch.addGuestProgress()).toEqual({ ok: true });
    expect(await b.accountSwitch.signOut()).toBe(true);
    await b.advance(MINUTE);
    expect(deletions(a.server)).toEqual([]);
  });
});

describe('a phone closed at every step loses nothing and adds nothing twice (D81)', () => {
  it('after the question: still the guest, with all of its progress', async () => {
    const { a } = await accountWithProgress();
    const { b, guest } = await guestWithProgress(a.server);
    await asked(b);
    const c = await reopen(b);
    expect(c.account.getState()).toEqual({ kind: 'guest', userId: guest });
    expect(local(c, 'practice_answers')).toHaveLength(2);
    expect(counts(a.server, USER)).toEqual(ACCOUNT_ONLY);
    expect(owned(a.server, 'practice_answers', guest)).toHaveLength(2);
  });

  it('after the mark, before the session changed: the mark is dropped and the guest keeps everything', async () => {
    const { a } = await accountWithProgress();
    const { b, guest } = await guestWithProgress(a.server);
    await asked(b);
    // As addGuestProgress does before adopting the session.
    expect(b.data.downloadStore.markMerge(guest, USER, [])).toBe(true);
    expect(mark(b)[0]).toMatchObject({ merge_into: USER });
    const c = await reopen(b);
    expect(c.account.getState()).toEqual({ kind: 'guest', userId: guest });
    expect(mark(c)).toEqual([
      { user_id: guest, merge_into: null, merge_cards: null, owner_is_guest: 1 },
    ]);
    expect(local(c, 'practice_answers')).toHaveLength(2);
    expect(counts(a.server, USER)).toEqual(ACCOUNT_ONLY);
  });

  it('after the session changed, before the rows moved: the next start moves them (the mark)', async () => {
    const { a } = await accountWithProgress();
    const { b, guest } = await guestWithProgress(a.server);
    await asked(b);
    jest.spyOn(b.data.downloadStore, 'completeMerge').mockImplementationOnce(() => {
      throw new SyncStorageError('closed');
    });
    expect(await b.accountSwitch.addGuestProgress()).toEqual({ ok: true });
    expect(mark(b)[0]).toMatchObject({ user_id: guest, merge_into: USER });
    const c = await reopen(b);
    expect(c.account.getState()).toMatchObject({ kind: 'email', userId: USER });
    expect(counts(a.server, USER)).toEqual(MERGED);
    expect(local(c, 'practice_answers')).toHaveLength(3);
    expect(local(c, 'personal_cards')).toHaveLength(1);
    expect(mark(c)).toEqual([
      { user_id: USER, merge_into: null, merge_cards: null, owner_is_guest: 0 },
    ]);
    // The token was in memory only: the guest stays for the cleanup (M10).
    expect(deletions(a.server)).toEqual([]);
  });

  it('after the rows moved, before any was sent: the next start sends each once', async () => {
    const { a } = await accountWithProgress();
    const { b } = await guestWithProgress(a.server);
    await asked(b);
    expect(await b.accountSwitch.addGuestProgress()).toEqual({ ok: true });
    const c = await reopen(b);
    expect(counts(a.server, USER)).toEqual(MERGED);
    expect(local(c, 'practice_answers')).toHaveLength(3);
    await c.advance(10 * MINUTE);
    expect(counts(a.server, USER)).toEqual(MERGED);
    expect(deletions(a.server)).toEqual([]);
  });

  it('while the rows were being sent: the next start sends the rest, and nothing twice', async () => {
    const { a } = await accountWithProgress();
    const { b } = await guestWithProgress(a.server);
    await asked(b);
    expect(await b.accountSwitch.addGuestProgress()).toEqual({ ok: true });
    a.server.whileSending('POST /rest/v1/practice_answers', () => b.stop());
    await b.accountSwitch.restore(() => undefined);
    const c = await reopen(b);
    expect(counts(a.server, USER)).toEqual(MERGED);
    expect(local(c, 'practice_answers')).toHaveLength(3);
    expect(c.outbox().filter((row) => row.status !== 'sent')).toHaveLength(1); // the running one
  });
});

describe('only a guest’s progress is added (D81)', () => {
  it('an email account’s data is never merged: no mark, and a mark found anyway clears it', async () => {
    const { a } = await accountWithProgress();
    // The sync notes that the data is an email account's now.
    await a.setActive(false);
    await a.setActive(true);
    const store = a.data.downloadStore;
    expect(mark(a)[0]).toMatchObject({ user_id: USER, owner_is_guest: 0 });
    expect(store.holdsGuest(USER)).toBe(false);
    const other = '99999999-9999-4999-8999-999999999999';
    expect(store.markMerge(USER, other, [])).toBe(false);
    a.raw.run(`UPDATE sync_account SET merge_into = '${other}'`);
    a.stop();
    expect(store.claim(other, false, NOW)).toBe(true);
    expect(local(a, 'practice_answers')).toEqual([]);
    expect(store.completeMerge(other, NOW)).toBeNull();
  });

  it('a guest whose deletion was asked for is never merged', async () => {
    const p = await phone();
    answerQuestion(p);
    await p.start();
    const state = p.account.getState();
    const guest = state.kind === 'guest' ? state.userId : '';
    const account = '88888888-8888-4888-8888-888888888888';
    expect(p.data.downloadStore.holdsGuest(guest)).toBe(true);
    p.data.downloadStore.markDeletionRequested(NOW);
    expect(p.data.downloadStore.holdsGuest(guest)).toBe(false);
    expect(p.data.downloadStore.markMerge(guest, account, [])).toBe(false);
  });

  it('a guest whose deletion is under way is not asked: its data is replaced, never added, and no D79 text', async () => {
    const { a } = await accountWithProgress();
    const { b, guest } = await guestWithProgress(a.server);
    a.server.override('POST /functions/v1/delete-account', { status: 503, body: null });
    expect(await b.accountSwitch.deleteAccount()).toBe('requested');
    a.server.override('POST /functions/v1/delete-account', null);
    // That deletion was asked once with the guest's session and failed.
    expect(deletions(a.server)).toEqual([guest]);
    expect(b.accountSwitch.asksAfterCode()).toBe(false);
    expect(await b.account.sendSignInCode(EMAIL)).toEqual({ ok: true });
    expect(await b.accountSwitch.signIn(EMAIL, CODE)).toEqual({ ok: true });
    await b.accountSwitch.restore(() => undefined);
    await b.advance(MINUTE);
    // The user asked for this guest's data to be deleted: none of it goes to the account.
    expect(counts(a.server, USER)).toEqual(ACCOUNT_ONLY);
    expect(local(b, 'practice_answers')).toHaveLength(1);
    // And once more after the sign-in, with the kept token (rules A and B).
    expect(deletions(a.server)).toEqual([guest, guest]);
    expect(a.server.profiles.get(guest)).toBeUndefined();
  });

  it('a mark for another account than the one signed in is not used: that data is cleared', async () => {
    const p = await phone();
    answerQuestion(p);
    await p.start();
    const state = p.account.getState();
    const guest = state.kind === 'guest' ? state.userId : '';
    const account = '88888888-8888-4888-8888-888888888888';
    expect(p.data.downloadStore.markMerge(guest, account, [])).toBe(true);
    p.stop();
    const someoneElse = '99999999-9999-4999-8999-999999999999';
    expect(p.data.downloadStore.claim(someoneElse, false, NOW)).toBe(true);
    expect(local(p, 'practice_answers')).toEqual([]);
  });
});

describe('D: the guest and the account both answered today’s Question of the Day', () => {
  it('both answers are kept and sent once; the merge neither fails nor repeats, and today shows the first', async () => {
    const a = await phone();
    const today = a.data.practice.questionOfTheDay(EXAM);
    if (!today.ok || today.today === null) throw new Error('no question of the day');
    const questionId = today.today.question.id;
    expect(a.data.practice.answerQuestionOfTheDay(EXAM, questionId, 1).ok).toBe(true);
    await a.start();
    expect(await a.account.sendEmailCode(EMAIL)).toEqual({ ok: true });
    expect(await a.account.verifyEmailCode(EMAIL, CODE)).toEqual({ ok: true });

    const b = await phone({ server: a.server, device: 1, now: NOW + MINUTE });
    await b.start();
    expect(b.data.practice.answerQuestionOfTheDay(EXAM, questionId, 2).ok).toBe(true);
    await b.advance(MINUTE);
    await asked(b);
    expect(await b.accountSwitch.addGuestProgress()).toEqual({ ok: true });
    expect(await b.accountSwitch.restore(() => undefined)).toMatchObject({ ok: true });
    await b.advance(MINUTE);

    const qotd = local(b, 'practice_answers').filter((row) => row.source === 'qotd');
    expect(qotd).toHaveLength(2);
    expect(owned(a.server, 'practice_answers', USER)).toHaveLength(2);
    expect(b.outbox().filter((row) => row.status !== 'sent')).toEqual([]);
    // Today shows the account's answer, the first of the day; another can't be given.
    const shown = b.data.practice.questionOfTheDay(EXAM);
    expect(shown.ok && shown.today?.answer).toMatchObject({ answeredAt: NOW, selectedIndex: 1 });
    expect(b.data.practice.answerQuestionOfTheDay(EXAM, questionId, 0)).toMatchObject({
      ok: false,
    });
    // Nothing more is sent, however long the sync goes on.
    const writes = b.writes().length;
    await b.setActive(false);
    await b.setActive(true);
    await b.advance(30 * MINUTE);
    expect(b.writes()).toHaveLength(writes);
    expect(owned(a.server, 'practice_answers', USER)).toHaveLength(2);
  });
});

describe('a guest with nothing to lose signs in with no question and no warning (PROMPT 024.1.1)', () => {
  /** An account made on another phone, with or without an exam choice, and an answer. */
  async function account(withExam: boolean) {
    const a = await phone();
    if (withExam) a.data.userExams.saveExamSelection(EXAM, '2027-03-01', a.clock());
    answerQuestion(a, 2);
    await a.start();
    expect(await a.account.sendEmailCode(EMAIL)).toEqual({ ok: true });
    expect(await a.account.verifyEmailCode(EMAIL, CODE)).toEqual({ ok: true });
    a.server.profiles.set(USER, { ...a.server.profiles.get(USER), revision: 4 });
    return a;
  }

  /** A new phone: the guest only chose an exam, still waiting to upload or already sent. */
  async function newGuest(server: SyncPhone['server'], sent: boolean) {
    const b = await phone({ server, device: 1 });
    await b.start();
    const state = b.account.getState();
    const guest = state.kind === 'guest' ? state.userId : '';
    b.data.userExams.saveExamSelection(OTHER_EXAM, '2027-06-30', b.clock());
    if (sent) await b.advance(MINUTE);
    const unsent = b.outbox().filter((row) => row.status !== 'sent');
    expect(unsent.map((row) => row.payload.eventType)).toEqual(sent ? [] : ['profile.update']);
    expect(b.accountSwitch.progress()).toEqual({
      simulations: 0,
      answers: 0,
      reviews: 0,
      cards: 0,
    });
    return { b, guest };
  }

  it.each([
    ['still waiting to upload', false],
    ['already sent', true],
  ])(
    'the exam choice %s, the account has one: it wins, and the guest is deleted',
    async (_name, sent) => {
      const a = await account(true);
      const { b, guest } = await newGuest(a.server, sent);
      expect(b.accountSwitch.asksAfterCode()).toBe(false);
      expect(await b.account.sendSignInCode(EMAIL)).toEqual({ ok: true });
      expect(await b.accountSwitch.signIn(EMAIL, CODE)).toEqual({ ok: true });
      expect(b.account.getState()).toMatchObject({ kind: 'email', userId: USER });
      expect(await b.accountSwitch.restore(() => undefined)).toMatchObject({ ok: true });
      await b.advance(MINUTE);
      expect(currentExam(b)).toEqual([EXAM, '2027-03-01']);
      expect(a.server.profiles.get(USER)).toMatchObject({
        current_exam_id: EXAM,
        exam_date: '2027-03-01',
        revision: 4,
      });
      expect(owned(a.server, 'practice_answers', USER)).toHaveLength(1);
      expect(deletions(a.server)).toEqual([guest]);
      expect(a.server.profiles.get(guest)).toBeUndefined();
    },
  );

  it.each([
    ['still waiting to upload', false],
    ['already sent', true],
  ])(
    'the exam choice %s, the account has none: the guest’s is kept and sent above the server’s revision',
    async (_name, sent) => {
      const a = await account(false);
      const { b, guest } = await newGuest(a.server, sent);
      expect(await b.account.sendSignInCode(EMAIL)).toEqual({ ok: true });
      expect(await b.accountSwitch.signIn(EMAIL, CODE)).toEqual({ ok: true });
      await b.accountSwitch.restore(() => undefined);
      await b.advance(MINUTE);
      expect(currentExam(b)).toEqual([OTHER_EXAM, '2027-06-30']);
      expect(a.server.profiles.get(USER)).toMatchObject({
        current_exam_id: OTHER_EXAM,
        exam_date: '2027-06-30',
        revision: 5,
      });
      expect(deletions(a.server)).toEqual([guest]);
    },
  );

  it('a card added and removed, still waiting to upload: nothing to lose, no question', async () => {
    const a = await account(true);
    const b = await phone({ server: a.server, device: 1 });
    await b.start();
    const set = b.data.practice.buildSet(EXAM, { kind: 'mixed' }, { size: 1, seed: 3 });
    if (!set.ok) throw new Error(set.error.code);
    const card = addCard(b, set.questions[0]!.id);
    expect(b.data.flashcards.removePersonalCard(EXAM, card).ok).toBe(true);
    expect(b.outbox().filter((row) => row.status !== 'sent').length).toBeGreaterThan(0);
    expect(await b.account.sendSignInCode(EMAIL)).toEqual({ ok: true });
    expect(await b.accountSwitch.signIn(EMAIL, CODE)).toEqual({ ok: true });
    await b.accountSwitch.restore(() => undefined);
    await b.advance(MINUTE);
    expect(owned(a.server, 'personal_cards', USER)).toEqual([]);
    expect(b.outbox().filter((row) => row.status !== 'sent')).toEqual([]);
  });

  it('this phone’s data cannot be read: nothing cleared or sent, the new session ended, the old one still works', async () => {
    const { a } = await accountWithProgress();
    const { b, guest } = await guestWithProgress(a.server);
    const all = ['practice_answers', 'flashcard_reviews', 'personal_cards', 'attempts', 'outbox'];
    const before = Object.fromEntries(all.map((table) => [table, local(b, table)]));
    expect(await b.account.sendSignInCode(EMAIL)).toEqual({ ok: true });
    const heard = a.server.requests.length;
    jest.spyOn(b.data.downloadStore, 'progress').mockImplementation(() => {
      throw new SyncStorageError('cannot read');
    });
    expect(await b.accountSwitch.signIn(EMAIL, CODE)).toEqual({
      ok: false,
      code: 'progress_unreadable',
    });
    jest.restoreAllMocks();
    // Nothing cleared.
    expect(Object.fromEntries(all.map((table) => [table, local(b, table)]))).toEqual(before);
    expect(mark(b)[0]).toMatchObject({ user_id: guest, merge_into: null });
    // The new session is ended: nothing can adopt or read with it any more.
    expect(b.account.checkedPort()).toBeNull();
    expect(await b.account.adoptSignIn()).toEqual({ ok: false, code: 'unknown' });
    expect(await b.accountSwitch.addGuestProgress()).toEqual({ ok: false, code: 'unknown' });
    expect(await b.accountSwitch.confirmReplace()).toEqual({ ok: false, code: 'unknown' });
    expect(b.account.getState()).toEqual({ kind: 'guest', userId: guest });
    // Nothing was sent as the account, and the old guest was not deleted.
    const asAccount = () =>
      a.server.requests
        .slice(heard)
        .filter(
          (r) =>
            r.path.startsWith('/rest/v1/') &&
            a.server.userOf(r.headers.get('authorization')) === USER,
        );
    expect(asAccount()).toEqual([]);
    expect(deletions(a.server)).toEqual([]);
    // The old session still works: a new change reaches the guest.
    b.data.flashcards.rate(EXAM, DECK, CARD.id, 'good');
    await b.advance(MINUTE);
    expect(owned(a.server, 'flashcard_reviews', guest)).toHaveLength(2);
    expect(counts(a.server, USER)).toEqual(ACCOUNT_ONLY);
    expect(asAccount()).toEqual([]);
  });

  it('an email account’s data still gets the D79 warning', async () => {
    const { a } = await accountWithProgress();
    await a.setActive(false);
    await a.setActive(true);
    const other = 'other@example.com';
    a.server.addAccount(other);
    expect(await a.account.sendSignInCode(other)).toEqual({ ok: true });
    expect(await a.accountSwitch.signIn(other, CODE)).toEqual({
      ok: false,
      code: 'different_account',
    });
    expect(a.accountSwitch.asksAfterCode()).toBe(false);
    await a.accountSwitch.cancelReplace();
    expect(a.account.getState()).toMatchObject({ kind: 'email', userId: USER });
  });
});
