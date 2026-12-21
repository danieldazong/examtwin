import { afterEach, describe, expect, it } from '@jest/globals';

import devFlashcards from '@exams/ptce/dev/dev-flashcards.json';
import devForm from '@exams/ptce/dev/dev-form-1.json';
import devQuestions from '@exams/ptce/dev/dev-questions.json';
import { createDevContentService } from '@/data/devContent';
import { OVERLAP_MS, PAGE_SIZE } from '@/data/sync/download';
import { SAVE_DEBOUNCE_MS } from '@/data/sync/syncService';

import { databaseError } from '../backend/fakeServer';
import { getExamConfig, NOW } from './fixtures';
import {
  EXAM,
  FIELD,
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
 * PROMPT 022: from rows on the (fake) server to the phone. The two-phone tests use one server and two
 * complete phones, each with its own database, storage, clock and Supabase client.
 */

const CARD = devFlashcards[0]!;
const DECK = { kind: 'domain', domainId: CARD.domain } as const;
const EMAIL = 'dana@example.com';
const CODE = '123456';
const DAY = 24 * 60 * MINUTE;

const phones: SyncPhone[] = [];
async function phone(options?: SyncSetupOptions) {
  const made = await syncSetup(options);
  phones.push(made);
  return made;
}
afterEach(() => {
  for (const made of phones.splice(0)) made.stop();
});

const iso = (ms: number) => new Date(ms).toISOString().replace('Z', '+00:00');
const uuid = (n: number) => `cccccccc-0000-4000-8000-${String(n).padStart(12, '0')}`;

function answerQuestion(p: SyncPhone, seed = 1) {
  const set = p.data.practice.buildSet(EXAM, { kind: 'mixed' }, { size: 1, seed });
  if (!set.ok) throw new Error(set.error.code);
  const checked = p.data.practice.checkAnswer(EXAM, set.questions[0]!.id, 1, 'practice');
  if (!checked.ok) throw new Error(checked.error.code);
  return set.questions[0]!.id;
}

function submitted(p: SyncPhone): string {
  const started = p.data.sessions.startSimulation(EXAM, 1);
  if (!started.ok) throw new Error(started.error.code);
  p.data.sessions.answer(started.attemptId, 1, 2);
  p.data.sessions.toggleFlag(started.attemptId, 2);
  const done = p.data.sessions.submit(started.attemptId);
  if (!done.ok) throw new Error(done.error.code);
  return started.attemptId;
}

const chooseExam = (p: SyncPhone, date: string | null, exam = EXAM) =>
  expect(p.data.userExams.saveExamSelection(exam, date, p.clock())).toEqual({ ok: true });

function currentExam(p: SyncPhone) {
  const read = p.data.userExams.getCurrentExam();
  return read.ok && read.exam !== null ? [read.exam.examId, read.exam.examDate] : null;
}

/** A practice answer as the server returns it. */
const answerRow = (n: number, more: Record<string, unknown> = {}) => ({
  id: uuid(n),
  user_id: USER,
  exam_id: EXAM,
  question_id: devQuestions[n % devQuestions.length]!.id,
  selected_option: 'B',
  correct: true,
  answered_at: iso(NOW - DAY + n),
  source: 'practice',
  ...more,
});

const cardRow = (n: number, more: Record<string, unknown> = {}) => ({
  id: uuid(n),
  user_id: USER,
  exam_id: EXAM,
  question_id: devQuestions[n]!.id,
  created_at: iso(NOW - DAY),
  deleted_at: null,
  ...more,
});

const put = (
  p: SyncPhone,
  table: keyof SyncPhone['server']['tables'],
  row: Record<string, unknown> & { id: string },
) => p.server.tables[table].set(row.id, row);

const count = (p: SyncPhone, table: string) =>
  Number(readRows(p.raw, `SELECT count(*) AS n FROM ${table}`)[0]!.n);

const reopen = async (p: SyncPhone) => {
  await p.setActive(false);
  await p.setActive(true);
};

const table = (p: SyncPhone, name: string) =>
  p.sync.downloadDiagnostics().tables.find((t) => t.table === name);

/** Requests for a page of a table, without the server's address. */
const pages = (p: SyncPhone, name: string) =>
  p.server.requests
    .filter((r) => r.method === 'GET' && r.path.startsWith(`/rest/v1/${name}?`))
    .map((r) => new URL(r.path, 'https://x.test').searchParams)
    .filter((query) => query.has('order'));

describe('the full download', () => {
  it('reads every page in the order of changed_at and id, also when many rows share a time', async () => {
    const p = await phone();
    const total = PAGE_SIZE * 2 + 7;
    for (let n = 0; n < total; n += 1) put(p, 'practice_answers', answerRow(n));
    await p.start();
    expect(count(p, 'practice_answers')).toBe(total);
    const asked = pages(p, 'practice_answers');
    expect(asked).toHaveLength(3);
    for (const query of asked) {
      expect(query.get('limit')).toBe('500');
      expect(query.get('order')).toBe('changed_at.asc,id.asc');
      expect(query.get('user_id')).toBe(`eq.${USER}`);
    }
    expect(asked[0]!.has('or')).toBe(false);
    expect(asked[1]!.get('or')).toContain(`id.gt.${uuid(PAGE_SIZE - 1)}`);
    expect(table(p, 'practice_answers')).toMatchObject({ rows: total, skipped: 0 });
    expect(p.outbox()).toEqual([]);
  });

  it('a page that ends exactly at the limit is followed by one more, empty one', async () => {
    const p = await phone();
    for (let n = 0; n < PAGE_SIZE; n += 1) put(p, 'practice_answers', answerRow(n));
    await p.start();
    expect(count(p, 'practice_answers')).toBe(PAGE_SIZE);
    expect(pages(p, 'practice_answers')).toHaveLength(2);
  });

  it('keeps every value of an answer, a review and a card', async () => {
    const p = await phone();
    put(p, 'practice_answers', answerRow(1, { source: 'qotd', selected_option: 'D' }));
    put(p, 'personal_cards', cardRow(2));
    const review = { exam_id: EXAM, user_id: USER, rating: 'again', reviewed_at: iso(NOW - 5) };
    put(p, 'flashcard_reviews', { ...review, id: uuid(3), card_id: CARD.id, source: 'deck' });
    put(p, 'flashcard_reviews', { ...review, id: uuid(4), card_id: uuid(2), source: 'my-cards' });
    await p.start();
    expect(readRows(p.raw, 'SELECT * FROM practice_answers')).toEqual([
      {
        id: uuid(1),
        exam_id: EXAM,
        question_id: devQuestions[1]!.id,
        selected_index: 3,
        is_correct: 1,
        answered_at: NOW - DAY + 1,
        source: 'qotd',
      },
    ]);
    expect(readRows(p.raw, 'SELECT card_id, source, reviewed_at FROM flashcard_reviews')).toEqual([
      { card_id: CARD.id, source: 'deck', reviewed_at: NOW - 5 },
      { card_id: uuid(2), source: 'my-cards', reviewed_at: NOW - 5 },
    ]);
    expect(readRows(p.raw, 'SELECT * FROM personal_cards')).toEqual([
      { id: uuid(2), exam_id: EXAM, question_id: devQuestions[2]!.id, created_at: NOW - DAY },
    ]);
    expect(p.outbox()).toEqual([]);
  });

  it('skips and counts rows that are not valid, and keeps all the others', async () => {
    const p = await phone();
    put(p, 'practice_answers', answerRow(1));
    put(p, 'practice_answers', answerRow(2, { selected_option: 'bb' }));
    put(p, 'practice_answers', answerRow(3, { answered_at: 'yesterday' }));
    put(p, 'practice_answers', answerRow(4, { source: 'telepathy' }));
    put(p, 'practice_answers', answerRow(5));
    put(p, 'personal_cards', cardRow(6, { question_id: 'not an id' }));
    put(p, 'attempts', { id: uuid(7), user_id: USER, status: 'submitted' });
    await p.start();
    expect(count(p, 'practice_answers')).toBe(2);
    expect(count(p, 'personal_cards')).toBe(0);
    expect(count(p, 'attempts')).toBe(0);
    expect(table(p, 'practice_answers')).toMatchObject({ rows: 5, skipped: 3 });
    expect(table(p, 'personal_cards')).toMatchObject({ rows: 1, skipped: 1 });
    expect(table(p, 'attempts')).toMatchObject({ rows: 1, skipped: 1 });
    expect(p.sync.downloadDiagnostics().lastFullAt).toBe(NOW);
    // Nothing looks broken: these rows are on the server, not here.
    expect(p.sync.getStatus()).toEqual({ kind: 'none' });
  });

  it('a newer app version downloads everything once more when rows were left out', async () => {
    const p = await phone();
    put(p, 'practice_answers', answerRow(1, { source: 'telepathy' }));
    await p.start();
    expect(count(p, 'practice_answers')).toBe(0);
    p.stop();
    const { database, server, storage } = p;
    // Opened again as the same version: only what is new.
    const same = await phone({ database, server, storage, now: NOW + DAY });
    await same.start();
    expect(pages(same, 'practice_answers').at(-1)!.has('changed_at')).toBe(true);
    same.stop();
    // The updated app starts from the beginning, and here it can read the row.
    put(p, 'practice_answers', answerRow(1));
    p.server.setChangedAt('practice_answers', uuid(1), iso(NOW - DAY));
    const later = NOW + 2 * DAY;
    const updated = await phone({ database, server, storage, now: later, appVersion: '1.1.0' });
    await updated.start();
    expect(pages(updated, 'practice_answers').at(-1)!.has('changed_at')).toBe(false);
    expect(count(updated, 'practice_answers')).toBe(1);
    expect(updated.sync.downloadDiagnostics().lastFullAt).toBe(later);
    await reopen(updated);
    expect(pages(updated, 'practice_answers').at(-1)!.has('changed_at')).toBe(true);
  });

  it('starts over when it was interrupted, without repeating what is already here', async () => {
    const p = await phone();
    for (let n = 0; n < 3; n += 1) put(p, 'practice_answers', answerRow(n));
    put(p, 'personal_cards', cardRow(9));
    p.server.override('GET /rest/v1/flashcard_reviews', databaseError(503, 'PGRST000'));
    await p.start();
    expect(count(p, 'practice_answers')).toBe(3);
    expect(count(p, 'personal_cards')).toBe(0);
    expect(p.sync.downloadDiagnostics().lastFullAt).toBeNull();
    expect(p.sync.diagnostics().paused).toBe('server');
    p.server.override('GET /rest/v1/flashcard_reviews', null);
    await p.advance(MINUTE);
    expect(count(p, 'practice_answers')).toBe(3);
    expect(count(p, 'personal_cards')).toBe(1);
    expect(p.sync.downloadDiagnostics().lastFullAt).not.toBeNull();
    expect(p.sync.diagnostics().paused).toBeNull();
  });

  it('stops at once when the sync is stopped: a late page is not saved', async () => {
    const p = await phone();
    put(p, 'practice_answers', answerRow(1));
    p.server.whileSending('GET /rest/v1/practice_answers', () => p.sync.stop());
    await p.start();
    expect(count(p, 'practice_answers')).toBe(0);
  });
});

describe('a downloaded simulation', () => {
  /** Two phones on one account; the second one has no content yet when `content` is false. */
  async function downloadedTo(content: boolean) {
    const a = await phone();
    const id = submitted(a);
    const local = a.data.sessions.getAttemptResult(id);
    if (!local.ok) throw new Error(local.error.code);
    await a.start();
    await linkEmail(a);
    const b = await phone({ server: a.server, device: 1, content });
    await signInOn(b);
    return { a, b, id, result: local.result };
  }

  it('opens for review like on the phone where it was made, and counts in Progress', async () => {
    const { a, b, id, result } = await downloadedTo(true);
    const read = b.data.sessions.getAttemptResult(id);
    expect(read.ok && read.result).toEqual(result);
    const there = a.data.sessions.getResult(id);
    const here = b.data.sessions.getResult(id);
    expect(here).toEqual(there);
    expect(here.ok && here.session.items[0]!.options.length).toBeGreaterThan(0);
    const progress = (p: SyncPhone) => {
      const read = p.data.progress.progress(EXAM);
      return read.ok && read.progress.domains;
    };
    expect(progress(b)).toEqual(progress(a));
    // Unscored questions are left out on both, which only the installed form can tell.
    const listed = b.data.attempts.listScoredSimulations(EXAM);
    const own = a.data.attempts.listScoredSimulations(EXAM);
    expect(listed.ok && listed.simulations[0]!.unscoredPositions).toEqual(
      own.ok && own.simulations[0]!.unscoredPositions,
    );
  });

  it('is kept and shown without its content, and opens once the content is there', async () => {
    const { a, b, id, result } = await downloadedTo(false);
    expect(count(b, 'attempts')).toBe(1);
    const stored = b.data.sessions.getAttemptResult(id);
    expect(stored.ok && stored.result).toEqual(result);
    // The answer review says that the questions are not here (the existing message).
    const opened = b.data.sessions.getResult(id);
    expect(!opened.ok && opened.error.code).toBe('content_missing');
    const without = b.data.progress.progress(EXAM);
    if (!without.ok) throw new Error(without.error.code);
    expect(without.progress.domains.every((d) => d.answered === 0)).toBe(true);
    const listed = b.data.attempts.listScoredSimulations(EXAM);
    expect(listed.ok && listed.simulations[0]!.unscoredPositions).toBeNull();

    createDevContentService({
      db: b.db,
      clock: () => NOW,
      getExamConfig,
      isDev: true,
      bundle: { ptce: { questions: devQuestions, forms: [devForm], flashcards: devFlashcards } },
    }).load();
    expect(b.data.sessions.getResult(id)).toEqual(a.data.sessions.getResult(id));
    const withContent = b.data.progress.progress(EXAM);
    const own = a.data.progress.progress(EXAM);
    expect(withContent.ok && withContent.progress.domains).toEqual(own.ok && own.progress.domains);
  });

  it('an abandoned one is kept too, and one in progress never leaves the phone', async () => {
    const a = await phone();
    const started = a.data.sessions.startSimulation(EXAM, 1);
    if (!started.ok) throw new Error(started.error.code);
    a.setNow(NOW + MINUTE);
    a.data.sessions.abandon(started.attemptId);
    a.data.sessions.startSimulation(EXAM, 1);
    await a.start();
    await linkEmail(a);
    const b = await phone({ server: a.server, device: 1 });
    await signInOn(b);
    const summary = b.data.attempts.getSummary(started.attemptId);
    expect(summary.ok && summary.attempt).toMatchObject({
      status: 'abandoned',
      scorePct: null,
      abandonedAt: NOW + MINUTE,
    });
    expect(count(b, 'attempts')).toBe(1);
  });

  it('answers of a later app version are left out, and a plain list (version 1) is read', async () => {
    const p = await phone();
    const id = submitted(p);
    await p.start();
    const row = p.server.tables.attempts.get(id)!;
    const { items } = row.answers as { items: unknown[] };
    p.stop();
    p.server.tables.attempts.set(uuid(1), {
      ...row,
      id: uuid(1),
      answers: { schemaVersion: 3, items: [] },
    });
    p.server.tables.attempts.set(uuid(2), { ...row, id: uuid(2), answers: items });
    // Fits none of the rules: the result belongs to other answers.
    p.server.tables.attempts.set(uuid(3), {
      ...row,
      id: uuid(3),
      answers: { schemaVersion: 2, items: items.slice(1) },
    });
    p.raw.run('DELETE FROM sync_account');
    p.sync.start();
    await p.advance(0);
    expect(table(p, 'attempts')).toMatchObject({ rows: 4, skipped: 2 });
    expect(readRows(p.raw, 'SELECT id FROM attempts ORDER BY id').map((r) => r.id)).toEqual(
      [id, uuid(2)].sort(),
    );
    expect(p.data.sessions.getResult(uuid(2)).ok).toBe(true);
  });
});

/** Adds an email to this phone's guest account. */
async function linkEmail(p: SyncPhone) {
  expect(await p.account.sendEmailCode(EMAIL)).toEqual({ ok: true });
  expect(await p.account.verifyEmailCode(EMAIL, CODE)).toEqual({ ok: true });
}

/** Signs in to the account with that email on another phone and restores it. */
async function signInOn(p: SyncPhone) {
  await p.start();
  expect(await p.account.sendSignInCode(EMAIL)).toEqual({ ok: true });
  expect(await p.accountSwitch.signIn(EMAIL, CODE)).toEqual({ ok: true });
  const restored = await p.accountSwitch.restore(() => undefined);
  if (!restored.ok) throw new Error(restored.problem);
  return restored.progress;
}

describe('the incremental download', () => {
  it('asks from 5 minutes before the last row, by the server’s time, and repeats change nothing', async () => {
    const p = await phone();
    put(p, 'practice_answers', answerRow(1));
    await p.start();
    const cursor = p.server.changedAt('practice_answers', uuid(1))!;
    expect(table(p, 'practice_answers')?.cursor).toBe(cursor);

    // Stored by a slow request: its time is before the last row's.
    put(p, 'practice_answers', answerRow(2));
    p.server.setChangedAt('practice_answers', uuid(2), iso(NOW - OVERLAP_MS + SECOND));
    // Too old for the overlap: it would have been in the first download.
    put(p, 'practice_answers', answerRow(3));
    p.server.setChangedAt('practice_answers', uuid(3), iso(NOW - OVERLAP_MS - SECOND));
    p.setNow(NOW + 30 * DAY);
    await reopen(p);
    expect(pages(p, 'practice_answers').at(-1)!.get('changed_at')).toBe(
      `gte.${new Date(NOW - OVERLAP_MS).toISOString()}`,
    );
    expect(readRows(p.raw, 'SELECT id FROM practice_answers ORDER BY id').map((r) => r.id)).toEqual(
      [uuid(1), uuid(2)],
    );
    expect(table(p, 'practice_answers')).toMatchObject({ rows: 2, skipped: 0, cursor });
    expect(p.sync.downloadDiagnostics()).toMatchObject({
      lastFullAt: NOW,
      lastIncrementalAt: NOW + 30 * DAY,
    });
    expect(p.outbox()).toEqual([]);
  });

  it('keeps its place when nothing is new', async () => {
    const p = await phone();
    put(p, 'practice_answers', answerRow(1));
    await p.start();
    const cursor = table(p, 'practice_answers')?.cursor;
    p.server.tables.practice_answers.clear();
    await reopen(p);
    expect(table(p, 'practice_answers')).toMatchObject({ rows: 0, cursor });
  });

  it('runs in the foreground and after each send, not after time alone', async () => {
    const p = await phone();
    await p.start();
    const asked = () => pages(p, 'practice_answers').length;
    expect(asked()).toBe(1);
    await p.advance(DAY);
    expect(asked()).toBe(1);
    answerQuestion(p);
    await p.advance(SAVE_DEBOUNCE_MS);
    expect(asked()).toBe(2);
    await reopen(p);
    expect(asked()).toBe(3);
  });

  it('tells the screens only when something changed', async () => {
    const p = await phone();
    await p.start();
    let told = 0;
    const stop = p.sync.onDownloaded(() => {
      told += 1;
    });
    await reopen(p);
    expect(told).toBe(0);
    put(p, 'practice_answers', answerRow(1));
    await reopen(p);
    expect(told).toBe(1);
    stop();
    put(p, 'practice_answers', answerRow(2));
    await reopen(p);
    expect(told).toBe(1);
  });

  it('a failed download does not hide that everything was sent, and is tried again', async () => {
    const p = await phone();
    await p.start();
    p.server.override('GET /rest/v1/attempts', databaseError(503, 'PGRST000'));
    answerQuestion(p);
    put(p, 'practice_answers', answerRow(1));
    await p.advance(SAVE_DEBOUNCE_MS);
    expect(p.sync.getStatus()).toEqual({ kind: 'backed_up', at: p.clock() });
    expect(count(p, 'practice_answers')).toBe(1);
    p.server.override('GET /rest/v1/attempts', null);
    await p.advance(MINUTE);
    expect(count(p, 'practice_answers')).toBe(2);
  });
});

describe('the profile: the higher revision wins', () => {
  const serverProfile = (p: SyncPhone, more: Record<string, unknown>) =>
    p.server.profiles.set(USER, {
      id: USER,
      field_id: FIELD,
      current_exam_id: EXAM,
      exam_date: '2027-01-01',
      ...more,
    });

  async function withChoice() {
    const p = await phone();
    chooseExam(p, '2027-03-01');
    await p.start();
    expect(p.server.profiles.get(USER)).toMatchObject({ revision: 2 });
    return p;
  }

  it('takes over a higher one, without an event, and continues from its revision', async () => {
    const p = await withChoice();
    serverProfile(p, { current_exam_id: OTHER_EXAM, revision: 6 });
    await reopen(p);
    expect(currentExam(p)).toEqual([OTHER_EXAM, '2027-01-01']);
    expect(p.outbox()).toHaveLength(1);
    p.data.userExams.setExamDate(OTHER_EXAM, '2027-02-02', p.clock());
    await p.advance(SAVE_DEBOUNCE_MS);
    expect(p.server.profiles.get(USER)).toMatchObject({ revision: 7, exam_date: '2027-02-02' });
  });

  it('ignores a lower one', async () => {
    const p = await withChoice();
    serverProfile(p, { revision: 1 });
    await reopen(p);
    expect(currentExam(p)).toEqual([EXAM, '2027-03-01']);
  });

  it('does not touch a choice still waiting to be sent', async () => {
    const p = await withChoice();
    p.server.override('PATCH /rest/v1/profiles', databaseError(400, '23514'));
    chooseExam(p, '2027-08-08');
    serverProfile(p, { revision: 2 });
    await reopen(p);
    expect(currentExam(p)).toEqual([EXAM, '2027-08-08']);
  });

  it('a profile of another field or an unknown exam is left out and counted', async () => {
    const p = await withChoice();
    serverProfile(p, { field_id: 'otherfield', revision: 6 });
    await reopen(p);
    expect(table(p, 'profiles')).toMatchObject({ rows: 1, skipped: 1 });
    serverProfile(p, { current_exam_id: 'unknown-exam', revision: 6 });
    await reopen(p);
    expect(table(p, 'profiles')).toMatchObject({ rows: 1, skipped: 1 });
    expect(currentExam(p)).toEqual([EXAM, '2027-03-01']);
  });
});

describe('two phones on one account stay in step', () => {
  async function twoPhones() {
    const a = await phone();
    chooseExam(a, '2027-03-01');
    await a.start();
    await linkEmail(a);
    const b = await phone({ server: a.server, device: 1 });
    await signInOn(b);
    return { a, b };
  }

  it('answers, ratings, simulations and the exam date reach the other phone, both ways', async () => {
    const { a, b } = await twoPhones();
    expect(currentExam(b)).toEqual([EXAM, '2027-03-01']);
    answerQuestion(a);
    a.data.flashcards.rate(EXAM, DECK, CARD.id, 'again');
    const id = submitted(a);
    a.data.userExams.setExamDate(EXAM, '2027-04-04', a.clock());
    await a.advance(SAVE_DEBOUNCE_MS);
    answerQuestion(b, 2);
    b.data.flashcards.rate(EXAM, DECK, CARD.id, 'good');
    await b.advance(SAVE_DEBOUNCE_MS);
    await reopen(a);
    const all = (p: SyncPhone) => [
      readRows(p.raw, 'SELECT * FROM practice_answers ORDER BY id'),
      readRows(p.raw, 'SELECT * FROM flashcard_reviews ORDER BY id'),
      currentExam(p),
      p.data.sessions.getResult(id),
    ];
    expect(all(b)).toEqual(all(a));
    expect(count(a, 'practice_answers')).toBe(2);
    expect(count(a, 'flashcard_reviews')).toBe(2);
    expect(currentExam(a)).toEqual([EXAM, '2027-04-04']);
    // Nothing that came from the other phone was sent back.
    expect(a.server.tables.practice_answers.size).toBe(2);
    expect(b.outbox().every((row) => row.status === 'sent')).toBe(true);
    expect(b.outbox()).toHaveLength(2);
  });

  it('dates changed on both at once: both phones end with the same one', async () => {
    const { a, b } = await twoPhones();
    a.data.userExams.setExamDate(EXAM, '2027-04-04', a.clock());
    b.data.userExams.setExamDate(EXAM, '2027-05-05', b.clock());
    await a.advance(SAVE_DEBOUNCE_MS);
    await b.advance(SAVE_DEBOUNCE_MS);
    await reopen(a);
    await reopen(b);
    expect(currentExam(a)).toEqual([EXAM, '2027-04-04']);
    expect(currentExam(b)).toEqual([EXAM, '2027-04-04']);
  });

  it('a card removed on one phone goes from the other, and never comes back', async () => {
    const { a, b } = await twoPhones();
    const added = a.data.flashcards.addPersonalCard(EXAM, answerQuestion(a));
    if (!added.ok) throw new Error(added.error.code);
    await a.advance(SAVE_DEBOUNCE_MS);
    await reopen(b);
    expect(count(b, 'personal_cards')).toBe(1);
    // Removed on B while B is offline; A still has it and stays in step later.
    b.server.setOffline(true);
    b.data.flashcards.removePersonalCard(EXAM, added.card.id);
    await b.advance(SAVE_DEBOUNCE_MS);
    b.server.setOffline(false);
    await reopen(a);
    expect(count(a, 'personal_cards')).toBe(1);
    await reopen(b);
    await reopen(a);
    await reopen(b);
    expect([count(a, 'personal_cards'), count(b, 'personal_cards')]).toEqual([0, 0]);
    expect(a.server.tables.personal_cards.get(added.card.id)?.deleted_at).not.toBeNull();
  });

  it('a removal here that the server refuses is still a removal here', async () => {
    const { a, b } = await twoPhones();
    const added = a.data.flashcards.addPersonalCard(EXAM, answerQuestion(a));
    if (!added.ok) throw new Error(added.error.code);
    await a.advance(SAVE_DEBOUNCE_MS);
    await reopen(b);
    b.server.override('PATCH /rest/v1/personal_cards', databaseError(400, '23514'));
    b.data.flashcards.removePersonalCard(EXAM, added.card.id);
    await b.advance(SAVE_DEBOUNCE_MS);
    await reopen(b);
    expect(count(b, 'personal_cards')).toBe(0);
  });

  it('the same question added on both: one card stays, the same on both phones and the server', async () => {
    const { a, b } = await twoPhones();
    const questionId = devQuestions[3]!.id;
    const add = (p: SyncPhone) => {
      const added = p.data.flashcards.addPersonalCard(EXAM, questionId);
      if (!added.ok) throw new Error(added.error.code);
      return added.card.id;
    };
    const older = add(a);
    b.setNow(NOW + SECOND);
    const newer = add(b);
    await a.advance(SAVE_DEBOUNCE_MS);
    await b.advance(SAVE_DEBOUNCE_MS);
    await reopen(a);
    await reopen(b);
    const ids = (p: SyncPhone) => readRows(p.raw, 'SELECT id FROM personal_cards').map((r) => r.id);
    expect(ids(a)).toEqual([older]);
    expect(ids(b)).toEqual([older]);
    const { personal_cards: cards } = a.server.tables;
    expect(cards.get(older)?.deleted_at).toBeNull();
    expect(cards.get(newer)?.deleted_at).not.toBeNull();
    for (const p of [a, b]) {
      expect(p.outbox().every((row) => row.status === 'sent')).toBe(true);
    }
  });
});
