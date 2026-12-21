import { afterEach, describe, expect, it, jest } from '@jest/globals';

import devFlashcards from '@exams/ptce/dev/dev-flashcards.json';
import devQuestions from '@exams/ptce/dev/dev-questions.json';
import { createUserExamRepository } from '@/data/repositories/userExamRepository';
import { SAVE_DEBOUNCE_MS } from '@/data/sync/syncService';

import { databaseError } from '../backend/fakeServer';
import { NOW } from './fixtures';
import {
  EXAM,
  FIELD,
  MINUTE,
  OTHER_EXAM,
  SECOND,
  settle,
  syncSetup,
  USER,
  type SyncPhone,
  type SyncSetupOptions,
} from './syncSetup';

/* PROMPT 021: from a tap in the app to a row on the (fake) server. See syncSetup.ts. */

const CARD = devFlashcards[0]!;
const DECK = { kind: 'domain', domainId: CARD.domain } as const;

const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const phones: SyncPhone[] = [];
async function phone(options?: SyncSetupOptions) {
  const made = await syncSetup(options);
  phones.push(made);
  return made;
}
afterEach(() => {
  for (const made of phones.splice(0)) made.stop();
});

/** One practice answer; every call uses another question. */
function answerQuestion(p: SyncPhone, seed = 1) {
  const set = p.data.practice.buildSet(EXAM, { kind: 'mixed' }, { size: 1, seed });
  if (!set.ok) throw new Error(set.error.code);
  const checked = p.data.practice.checkAnswer(EXAM, set.questions[0]!.id, 1, 'practice');
  if (!checked.ok) throw new Error(checked.error.code);
  return set.questions[0]!.id;
}

function addCard(p: SyncPhone) {
  const added = p.data.flashcards.addPersonalCard(EXAM, answerQuestion(p));
  if (!added.ok) throw new Error(added.error.code);
  return added.card;
}

function startSimulation(p: SyncPhone): string {
  const started = p.data.sessions.startSimulation(EXAM, 1);
  if (!started.ok) throw new Error(started.error.code);
  p.data.sessions.answer(started.attemptId, 1, 2);
  p.data.sessions.toggleFlag(started.attemptId, 2);
  return started.attemptId;
}

function submitted(p: SyncPhone): string {
  const id = startSimulation(p);
  const done = p.data.sessions.submit(id);
  if (!done.ok) throw new Error(done.error.code);
  return id;
}

const chooseExam = (p: SyncPhone, date: string | null = '2027-03-01', exam = EXAM) =>
  expect(p.data.userExams.saveExamSelection(exam, date, p.clock())).toEqual({ ok: true });

/** The only row of a server table. */
function only(p: SyncPhone, table: keyof SyncPhone['server']['tables']) {
  const stored = [...p.server.tables[table].values()];
  expect(stored).toHaveLength(1);
  return stored[0]!;
}

const statuses = (p: SyncPhone) => p.outbox().map((row) => row.status);
const iso = (ms: number) => new Date(ms).toISOString().replace('Z', '+00:00');

describe('what is sent, by event type', () => {
  it('practice answers and the Question of the Day', async () => {
    const p = await phone();
    const questionId = answerQuestion(p);
    const qotd = p.data.practice.questionOfTheDay(EXAM);
    if (!qotd.ok || qotd.today === null) throw new Error('no question of the day');
    p.setNow(NOW + SECOND);
    p.data.practice.answerQuestionOfTheDay(EXAM, qotd.today.question.id, 0);
    await p.start();
    const stored = [...p.server.tables.practice_answers.values()];
    expect(stored).toEqual([
      {
        id: expect.any(String),
        user_id: USER,
        exam_id: EXAM,
        question_id: questionId,
        selected_option: 'B',
        correct: expect.any(Boolean),
        answered_at: iso(NOW),
        source: 'practice',
      },
      expect.objectContaining({ selected_option: 'A', source: 'qotd' }),
    ]);
    expect(p.server.last('POST /rest/v1/practice_answers')?.headers.get('prefer')).toContain(
      'resolution=ignore-duplicates',
    );
    expect(statuses(p)).toEqual(['sent', 'sent']);
  });

  it('flashcard reviews', async () => {
    const p = await phone();
    expect(p.data.flashcards.rate(EXAM, DECK, CARD.id, 'good').ok).toBe(true);
    await p.start();
    expect(only(p, 'flashcard_reviews')).toEqual({
      id: expect.any(String),
      user_id: USER,
      exam_id: EXAM,
      card_id: CARD.id,
      rating: 'good',
      reviewed_at: iso(NOW),
      source: 'deck',
    });
  });

  it('every rating is its own row, also when a card is rated again in the same session', async () => {
    const p = await phone();
    await p.start();
    // Again, and a moment later Good; a third at the very same time as the second.
    p.data.flashcards.rate(EXAM, DECK, CARD.id, 'again');
    p.setNow(NOW + SECOND);
    p.data.flashcards.rate(EXAM, DECK, CARD.id, 'good');
    p.data.flashcards.rate(EXAM, DECK, CARD.id, 'good');
    expect(p.outbox()).toHaveLength(3);
    await p.advance(SAVE_DEBOUNCE_MS);
    const stored = [...p.server.tables.flashcard_reviews.values()];
    expect(stored.map((row) => [row.card_id, row.rating])).toEqual([
      [CARD.id, 'again'],
      [CARD.id, 'good'],
      [CARD.id, 'good'],
    ]);
    expect(new Set(stored.map((row) => row.id)).size).toBe(3);
    expect(statuses(p)).toEqual(['sent', 'sent', 'sent']);
  });

  it('a personal card, then its removal', async () => {
    const p = await phone();
    const card = addCard(p);
    await p.start();
    expect(only(p, 'personal_cards')).toEqual({
      id: card.id,
      user_id: USER,
      exam_id: EXAM,
      question_id: card.questionId,
      created_at: iso(NOW),
      deleted_at: null,
    });
    p.setNow(NOW + MINUTE);
    p.data.flashcards.removePersonalCard(EXAM, card.id);
    await p.advance(SAVE_DEBOUNCE_MS);
    expect(only(p, 'personal_cards')).toMatchObject({ id: card.id, deleted_at: iso(NOW + MINUTE) });
    expect(new Set(statuses(p))).toEqual(new Set(['sent']));
  });

  it('a removal wins over an add that arrives later, and an old removal is not moved', async () => {
    const p = await phone();
    const card = addCard(p);
    p.setNow(NOW + MINUTE);
    p.data.flashcards.removePersonalCard(EXAM, card.id);
    // The add is refused once, so the removal reaches the server first.
    p.server.refuse((table) => (table === 'personal_cards' ? databaseError(400, '23514') : null));
    await p.start();
    expect(p.server.tables.personal_cards.size).toBe(0);
    p.server.refuse(() => null);
    await p.advance(MINUTE);
    expect(only(p, 'personal_cards')).toMatchObject({ deleted_at: iso(NOW + MINUTE) });
    expect(new Set(statuses(p))).toEqual(new Set(['sent']));
  });

  it('a submitted simulation: revision, result and ended_at', async () => {
    const p = await phone();
    const id = startSimulation(p);
    p.setNow(NOW + 5 * MINUTE);
    const done = p.data.sessions.submit(id);
    if (!done.ok) throw new Error(done.error.code);
    await p.start();
    const row = only(p, 'attempts');
    expect(row).toMatchObject({
      id,
      user_id: USER,
      exam_id: EXAM,
      form_id: done.session.formId,
      simulation_number: 1,
      status: 'submitted',
      started_at: iso(NOW),
      submitted_at: iso(NOW + 5 * MINUTE),
      ended_at: iso(NOW + 5 * MINUTE),
      revision: 1,
    });
    const stored = p.data.sessions.getAttemptResult(id);
    expect(row.result).toEqual(stored.ok && stored.result);
    // D71: the answers say which form they have.
    const { schemaVersion, items: answers } = row.answers as {
      schemaVersion: number;
      items: Record<string, unknown>[];
    };
    expect(schemaVersion).toBe(2);
    expect(answers).toHaveLength(done.session.items.length);
    expect(answers[0]).toEqual({
      position: 1,
      questionId: done.session.items[0]!.questionId,
      selectedIndex: 2,
      flagged: false,
      answeredAt: NOW,
    });
    expect(answers[1]).toMatchObject({ selectedIndex: null, flagged: true });
  });

  it('an expired and an abandoned simulation', async () => {
    const p = await phone();
    const abandoned = startSimulation(p);
    p.setNow(NOW + MINUTE);
    expect(p.data.sessions.abandon(abandoned).ok).toBe(true);
    const expired = startSimulation(p);
    p.setNow(NOW + 600 * MINUTE);
    p.data.sessions.resumeActive(EXAM);
    await p.start();
    const { attempts } = p.server.tables;
    expect(attempts.get(abandoned)).toMatchObject({
      status: 'abandoned',
      submitted_at: null,
      ended_at: iso(NOW + MINUTE),
      result: null,
    });
    const row = attempts.get(expired)!;
    expect(row.status).toBe('expired_submitted');
    expect(row.ended_at).toBe(row.submitted_at);
    expect(row.result).toMatchObject({ timeRanOut: true });
  });

  it('a simulation in progress is never sent and never counted; it goes once it is finished', async () => {
    const p = await phone();
    const id = startSimulation(p);
    await p.start();
    await p.setActive(false);
    await p.setActive(true);
    await p.advance(MINUTE);
    expect(p.writes()).toEqual([]);
    expect(statuses(p)).toEqual(['pending']);
    // It was not even tried: no refusal is counted against it.
    expect(p.outbox()[0]).toMatchObject({ attempt_count: 0, last_error: null });
    expect(p.sync.getStatus()).toEqual({ kind: 'none' });
    p.data.sessions.submit(id);
    await p.advance(SAVE_DEBOUNCE_MS);
    expect(p.writes()).toEqual(['POST attempts']);
    expect(only(p, 'attempts').status).toBe('submitted');
    expect(statuses(p)).toEqual(['sent']);
  });

  it('the exam choice and its date, with revision + 1 on every change', async () => {
    const p = await phone();
    await p.start();
    expect(only(p, 'profiles')).toMatchObject({ revision: 1, current_exam_id: null });
    chooseExam(p, null);
    await p.advance(SAVE_DEBOUNCE_MS);
    expect(only(p, 'profiles')).toMatchObject({
      field_id: FIELD,
      current_exam_id: EXAM,
      exam_date: null,
      revision: 2,
    });
    p.data.userExams.setExamDate(EXAM, '2027-04-05', p.clock());
    await p.advance(SAVE_DEBOUNCE_MS);
    expect(only(p, 'profiles')).toMatchObject({ exam_date: '2027-04-05', revision: 3 });
    // Two changes before the next send travel as one, with the newest values.
    p.data.userExams.setExamDate(EXAM, null, p.clock());
    chooseExam(p, '2027-06-01', OTHER_EXAM);
    await p.advance(SAVE_DEBOUNCE_MS);
    expect(p.server.count('PATCH /rest/v1/profiles')).toBe(3);
    expect(only(p, 'profiles')).toMatchObject({
      current_exam_id: OTHER_EXAM,
      exam_date: '2027-06-01',
      revision: 5,
    });
  });

  it('an exam chosen before this version is sent once, without a new change', async () => {
    const p = await phone();
    // As PROMPT 020 saved it: no event.
    createUserExamRepository({ db: p.db }).saveExamSelection(EXAM, '2027-03-01', NOW);
    await p.start();
    expect(only(p, 'profiles')).toMatchObject({ current_exam_id: EXAM, revision: 2 });
    await p.setActive(true);
    expect(p.server.count('PATCH /rest/v1/profiles')).toBe(1);
  });
});

describe('no content text leaves the phone', () => {
  it('no request holds a question, an option, an explanation, card text or an email address', async () => {
    const p = await phone();
    chooseExam(p);
    addCard(p);
    p.data.flashcards.rate(EXAM, DECK, CARD.id, 'again');
    submitted(p);
    await p.start();
    expect(new Set(statuses(p))).toEqual(new Set(['sent']));
    const sent = JSON.stringify(p.server.requests.map((r) => [r.path, r.body]));
    for (const q of devQuestions) {
      expect(sent).not.toContain(q.stem);
      expect(sent).not.toContain(q.explanation);
      for (const option of q.options) {
        if (option.length > 12) expect(sent).not.toContain(option);
      }
    }
    for (const card of devFlashcards) expect(sent).not.toContain(card.front);
    expect(sent).not.toContain('@');
  });

  it('a payload that is not valid is never sent, fails after 3 tries and holds nothing up', async () => {
    const p = await phone();
    answerQuestion(p);
    p.setNow(NOW + 1);
    answerQuestion(p, 2);
    const [bad] = p.outbox();
    p.raw.run('UPDATE outbox SET payload_json = ? WHERE id = ?', [
      JSON.stringify({ ...bad!.payload, stem: 'What is this?' }),
      String(bad!.id),
    ]);
    await p.start();
    expect(statuses(p)).toEqual(['pending', 'sent']);
    await p.advance(2 * MINUTE);
    expect(p.outbox()[0]).toMatchObject({
      status: 'failed',
      attempt_count: 3,
      last_error: 'bad_payload',
    });
    expect(JSON.stringify(p.server.requests)).not.toContain('What is this?');
  });

  it('an option that has no letter is not sent', async () => {
    const p = await phone();
    answerQuestion(p);
    const [event] = p.outbox();
    p.raw.run('UPDATE outbox SET payload_json = ?', [
      JSON.stringify({ ...event!.payload, selectedIndex: 26 }),
    ]);
    await p.start();
    expect(p.writes()).toEqual([]);
    expect(p.outbox()[0]).toMatchObject({ attempt_count: 1, last_error: 'bad_payload' });
  });
});

describe('sending twice is harmless', () => {
  it('rows already on the server stay as they are, and the events are marked as sent', async () => {
    const p = await phone();
    chooseExam(p);
    addCard(p);
    p.data.flashcards.rate(EXAM, DECK, CARD.id, 'easy');
    submitted(p);
    await p.start();
    const before = JSON.stringify(
      Object.values(p.server.tables).map((table) => [...table.entries()]),
    );
    // As if the app was closed before it heard the answers.
    p.raw.run(`UPDATE outbox SET status = 'pending', sent_at = NULL`);
    await p.setActive(true);
    expect(new Set(statuses(p))).toEqual(new Set(['sent']));
    expect(
      JSON.stringify(Object.values(p.server.tables).map((table) => [...table.entries()])),
    ).toBe(before);
  });
});

describe('D61: when the server ignores a revision', () => {
  it('profile: a higher server revision replaces the local choice, with no new event', async () => {
    const p = await phone();
    await p.start();
    p.server.profiles.set(USER, {
      ...only(p, 'profiles'),
      current_exam_id: OTHER_EXAM,
      exam_date: '2027-09-09',
      revision: 7,
    });
    chooseExam(p);
    await p.advance(SAVE_DEBOUNCE_MS);
    const current = p.data.userExams.getCurrentExam();
    expect(current.ok && current.exam).toMatchObject({
      examId: OTHER_EXAM,
      examDate: '2027-09-09',
    });
    expect(p.outbox()).toHaveLength(1);
    expect(statuses(p)).toEqual(['sent']);
    expect(only(p, 'profiles')).toMatchObject({ revision: 7 });
    // The next change continues from the server's revision, so it counts.
    p.data.userExams.setExamDate(OTHER_EXAM, '2027-10-10', p.clock());
    await p.advance(SAVE_DEBOUNCE_MS);
    expect(only(p, 'profiles')).toMatchObject({ revision: 8, exam_date: '2027-10-10' });
  });

  it('profile: the same revision means it had arrived already', async () => {
    const p = await phone();
    chooseExam(p);
    await p.start();
    p.raw.run(`UPDATE outbox SET status = 'pending', sent_at = NULL`);
    await p.setActive(true);
    expect(p.server.last('GET /rest/v1/profiles')?.path).toContain('revision');
    expect(statuses(p)).toEqual(['sent']);
    const current = p.data.userExams.getCurrentExam();
    expect(current.ok && current.exam?.examId).toBe(EXAM);
  });

  it('profile: a server copy this app cannot use is not taken over and is counted as failed', async () => {
    const p = await phone();
    await p.start();
    p.server.profiles.set(USER, {
      ...only(p, 'profiles'),
      current_exam_id: 'unknown-exam',
      revision: 7,
    });
    chooseExam(p);
    await p.advance(SAVE_DEBOUNCE_MS);
    await p.advance(2 * MINUTE);
    expect(p.outbox()[0]).toMatchObject({
      status: 'failed',
      last_error: 'server_copy_unusable',
    });
    const current = p.data.userExams.getCurrentExam();
    expect(current.ok && current.exam?.examId).toBe(EXAM);
  });

  it.each([
    ['version 2, as this app sends it', (items: unknown[]) => ({ schemaVersion: 2, items })],
    ['version 1, the plain list of PROMPT 021', (items: unknown[]) => items],
  ])('attempt: a higher server revision replaces the local copy (%s)', async (_name, form) => {
    const p = await phone();
    const id = submitted(p);
    await p.start();
    const local = p.data.sessions.getAttemptResult(id);
    if (!local.ok) throw new Error(local.error.code);
    const row = only(p, 'attempts');
    const answers = form(
      (row.answers as { items: { position: number }[] }).items.map((a) =>
        a.position === 3 ? { ...a, selectedIndex: 1, answeredAt: NOW } : a,
      ),
    );
    const result = { ...local.result, answered: 2, unanswered: local.result.unanswered - 1 };
    p.server.tables.attempts.set(id, { ...row, answers, result, revision: 4 });
    p.raw.run(`UPDATE outbox SET status = 'pending', sent_at = NULL`);
    await p.setActive(true);
    expect(statuses(p)).toEqual(['sent']);
    const now = p.data.sessions.getAttemptResult(id);
    expect(now.ok && now.result.answered).toBe(2);
    const opened = p.data.sessions.openSimulation(id);
    expect(opened.ok && opened.session.answers[2]).toMatchObject({ selectedIndex: 1 });
    expect(p.raw.exec('SELECT revision FROM attempts')[0]!.values).toEqual([[4]]);
  });

  it('attempt: answers of a newer app version are left alone, and nothing looks broken', async () => {
    const p = await phone();
    const id = submitted(p);
    await p.start();
    const before = p.raw.exec('SELECT * FROM attempts')[0]!.values;
    p.server.tables.attempts.set(id, {
      ...only(p, 'attempts'),
      answers: { schemaVersion: 3, items: [{ something: 'else' }] },
      revision: 4,
    });
    p.raw.run(`UPDATE outbox SET status = 'pending', sent_at = NULL`);
    await p.setActive(true);
    expect(p.raw.exec('SELECT * FROM attempts')[0]!.values).toEqual(before);
    expect(p.sync.getStatus()).toEqual({ kind: 'backed_up', at: p.clock() });
    expect(only(p, 'attempts')).toMatchObject({ revision: 4, answers: { schemaVersion: 3 } });
  });

  it('attempt: the same revision is marked as sent and changes nothing', async () => {
    const p = await phone();
    const id = submitted(p);
    await p.start();
    const before = p.raw.exec('SELECT * FROM attempts')[0]!.values;
    p.raw.run(`UPDATE outbox SET status = 'pending', sent_at = NULL`);
    await p.setActive(true);
    const reads = p.server.requests.filter((r) => r.path.startsWith('/rest/v1/attempts?'));
    expect(reads.some((r) => r.method === 'GET' && r.path.includes(id))).toBe(true);
    expect(statuses(p)).toEqual(['sent']);
    expect(p.raw.exec('SELECT * FROM attempts')[0]!.values).toEqual(before);
  });

  it('attempt: a copy of another exam sitting is refused and the local one is kept', async () => {
    const p = await phone();
    const id = submitted(p);
    await p.start();
    const before = p.raw.exec('SELECT * FROM attempts')[0]!.values;
    p.server.tables.attempts.set(id, {
      ...only(p, 'attempts'),
      started_at: iso(NOW - MINUTE),
      revision: 4,
    });
    p.raw.run(`UPDATE outbox SET status = 'pending', sent_at = NULL`);
    await p.setActive(true);
    expect(p.outbox()[0]).toMatchObject({ last_error: 'server_copy_unusable' });
    expect(p.raw.exec('SELECT * FROM attempts')[0]!.values).toEqual(before);
  });
});

describe('the outbox revision guard', () => {
  it('an event that changes while it is being sent stays pending and is sent again', async () => {
    const p = await phone();
    await p.start();
    chooseExam(p, '2027-03-01');
    p.server.whileSending('PATCH /rest/v1/profiles', () => {
      expect(p.data.userExams.setExamDate(EXAM, '2027-05-05', p.clock()).ok).toBe(true);
    });
    await p.advance(SAVE_DEBOUNCE_MS);
    expect(p.server.count('PATCH /rest/v1/profiles')).toBe(2);
    expect(only(p, 'profiles')).toMatchObject({ exam_date: '2027-05-05', revision: 3 });
    expect(p.outbox()).toHaveLength(1);
    expect(p.outbox()[0]).toMatchObject({ status: 'sent', revision: 2 });
  });

  it('a server copy does not overwrite a choice made while the request was running', async () => {
    const p = await phone();
    await p.start();
    p.server.profiles.set(USER, {
      ...only(p, 'profiles'),
      current_exam_id: OTHER_EXAM,
      revision: 3,
    });
    chooseExam(p, '2027-03-01'); // revision 2: the server ignores it
    p.server.whileSending('GET /rest/v1/profiles', () => {
      // Revisions 3 and 4 on the phone.
      p.data.userExams.setExamDate(EXAM, '2027-05-05', p.clock());
      p.data.userExams.setExamDate(EXAM, '2027-06-06', p.clock());
    });
    await p.advance(SAVE_DEBOUNCE_MS);
    const current = p.data.userExams.getCurrentExam();
    expect(current.ok && current.exam).toMatchObject({ examId: EXAM, examDate: '2027-06-06' });
    expect(only(p, 'profiles')).toMatchObject({
      current_exam_id: EXAM,
      exam_date: '2027-06-06',
      revision: 4,
    });
  });
});

describe('batches, order and one sender', () => {
  it('sends 120 answers in batches of 50, oldest first', async () => {
    const p = await phone();
    answerQuestion(p);
    const [first] = p.outbox();
    for (let i = 1; i < 120; i += 1) {
      const id = `aaaaaaaa-0000-4000-8000-${String(1000 - i).padStart(12, '0')}`;
      p.raw.run(
        `INSERT INTO outbox (id, entity, operation, payload_json, created_at)
         VALUES (?, 'practice_answer', 'insert', ?, ?)`,
        [id, JSON.stringify({ ...first!.payload, answerId: id, answeredAt: NOW + i }), NOW + i],
      );
    }
    await p.start();
    const bodies = p.server.requests
      .filter((r) => r.method === 'POST' && r.path.startsWith('/rest/v1/practice_answers'))
      .map((r) => r.body as { answered_at: string }[]);
    expect(bodies.map((b) => b.length)).toEqual([50, 50, 20]);
    const times = bodies.flat().map((row) => Date.parse(row.answered_at));
    expect(times).toEqual(Array.from({ length: 120 }, (_, i) => NOW + i));
    expect(p.sync.diagnostics()).toMatchObject({ pending: 0, sent: 120, failed: 0 });
  });

  it('keeps the order between types: neighbours of one type share a request', async () => {
    const p = await phone();
    answerQuestion(p, 1);
    p.setNow(NOW + 1);
    answerQuestion(p, 2);
    p.setNow(NOW + 2);
    p.data.flashcards.rate(EXAM, DECK, CARD.id, 'good');
    p.setNow(NOW + 3);
    answerQuestion(p, 3);
    await p.start();
    expect(p.writes()).toEqual([
      'POST practice_answers',
      'POST flashcard_reviews',
      'POST practice_answers',
    ]);
  });

  it('waits 5 seconds after the last save, however many there were', async () => {
    const p = await phone();
    await p.start();
    answerQuestion(p, 1);
    await p.advance(4 * SECOND);
    answerQuestion(p, 2);
    await p.advance(SAVE_DEBOUNCE_MS - 1);
    expect(p.writes()).toEqual([]);
    await p.advance(1);
    expect(p.writes()).toEqual(['POST practice_answers']);
    expect(p.server.tables.practice_answers.size).toBe(2);
  });

  it('runs one send at a time; a save made meanwhile is sent right after it', async () => {
    const p = await phone();
    answerQuestion(p, 1);
    let release = () => undefined as void;
    p.server.whileSending(
      'POST /rest/v1/practice_answers',
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    await p.start();
    expect(p.server.count('POST /rest/v1/practice_answers')).toBe(1);
    answerQuestion(p, 2);
    await p.advance(SAVE_DEBOUNCE_MS);
    await p.setActive(true);
    await p.setActive(true);
    expect(p.server.count('POST /rest/v1/practice_answers')).toBe(1);
    release();
    await settle();
    expect(p.server.count('POST /rest/v1/practice_answers')).toBe(2);
    expect(statuses(p)).toEqual(['sent', 'sent']);
  });

  it('nothing to send: the foreground only asks what changed, and time alone asks nothing', async () => {
    const p = await phone();
    await p.start();
    const before = p.server.requests.length;
    await p.advance(10 * MINUTE);
    expect(p.server.requests).toHaveLength(before);
    // PROMPT 022: one read of each of the five tables, and no write.
    await p.setActive(true);
    const asked = p.server.requests.slice(before);
    expect(asked.map((r) => r.method)).toEqual(['GET', 'GET', 'GET', 'GET', 'GET']);
    await p.advance(10 * MINUTE);
    expect(p.server.requests).toHaveLength(before + 5);
  });
});

describe('when sending fails', () => {
  it('offline: nothing is lost or counted against the event; back in the foreground it is sent', async () => {
    const p = await phone();
    await p.start();
    p.server.setOffline(true);
    answerQuestion(p);
    expect(p.sync.getStatus()).toEqual({ kind: 'waiting', count: 1 });
    await p.advance(SAVE_DEBOUNCE_MS);
    expect(p.sync.getStatus()).toEqual({ kind: 'paused' });
    expect(p.outbox()[0]).toMatchObject({ status: 'pending', attempt_count: 0 });
    // Local use goes on.
    answerQuestion(p, 2);
    p.server.setOffline(false);
    await p.setActive(false);
    await p.setActive(true);
    expect(statuses(p)).toEqual(['sent', 'sent']);
    expect(p.sync.getStatus()).toEqual({ kind: 'backed_up', at: p.clock() });
  });

  it('started offline as a new user: everything is sent once the guest account exists', async () => {
    const p = await phone();
    p.server.setOffline(true);
    answerQuestion(p);
    await p.start();
    expect(p.sync.getStatus()).toEqual({ kind: 'paused' });
    p.server.setOffline(false);
    await p.advance(2 * MINUTE);
    expect(only(p, 'practice_answers')).toMatchObject({ user_id: USER });
  });

  it('a server error waits 30 s, then twice as long each time, up to 30 minutes', async () => {
    const p = await phone();
    await p.start();
    p.server.override('POST /rest/v1/practice_answers', databaseError(503, 'PGRST000'));
    answerQuestion(p);
    await p.advance(SAVE_DEBOUNCE_MS);
    const tries = () => p.server.count('POST /rest/v1/practice_answers');
    expect(tries()).toBe(1);
    expect(p.sync.getStatus()).toEqual({ kind: 'waiting', count: 1 });
    let expected = 1;
    for (const wait of [30, 60, 120, 240, 480, 960, 1800, 1800]) {
      await p.advance(wait * SECOND - 1);
      expect(tries()).toBe(expected);
      await p.advance(1);
      expected += 1;
      expect(tries()).toBe(expected);
    }
    expect(p.outbox()[0]).toMatchObject({ status: 'pending', attempt_count: 0 });
    // Neither a new save nor coming back to the app jumps the queue while the server struggles.
    answerQuestion(p, 2);
    await p.advance(SAVE_DEBOUNCE_MS);
    await p.setActive(true);
    expect(tries()).toBe(expected);
    p.server.override('POST /rest/v1/practice_answers', null);
    await p.advance(30 * MINUTE);
    expect(statuses(p)).toEqual(['sent', 'sent']);
  });

  it.each([
    [401, 'PGRST301'],
    [404, 'PGRST205'],
    [400, 'PGRST204'],
    [429, 'x'],
  ])('%s %s means later, not never', async (status, code) => {
    const p = await phone();
    p.server.override('POST /rest/v1/practice_answers', databaseError(status, code));
    answerQuestion(p);
    await p.start();
    await p.advance(10 * MINUTE);
    expect(p.outbox()[0]).toMatchObject({ status: 'pending', attempt_count: 0 });
    p.server.override('POST /rest/v1/practice_answers', null);
    await p.advance(30 * MINUTE);
    expect(statuses(p)).toEqual(['sent']);
  });

  it('one row the server refuses fails after 3 tries, and all the others are sent', async () => {
    const p = await phone();
    const questions = [1, 2, 3, 4].map((seed) => {
      p.setNow(NOW + seed);
      return answerQuestion(p, seed);
    });
    p.setNow(NOW + 5);
    p.data.flashcards.rate(EXAM, DECK, CARD.id, 'good');
    p.server.refuse((_table, row) =>
      row.question_id === questions[1] ? databaseError(400, '23514') : null,
    );
    await p.start();
    expect(statuses(p)).toEqual(['sent', 'pending', 'sent', 'sent', 'sent']);
    expect(p.server.tables.flashcard_reviews.size).toBe(1);
    expect(p.outbox()[1]).toMatchObject({ attempt_count: 1, last_error: 'code_23514' });
    await p.advance(30 * SECOND);
    expect(p.outbox()[1]).toMatchObject({ status: 'pending', attempt_count: 2 });
    await p.advance(MINUTE);
    expect(p.outbox()[1]).toMatchObject({ status: 'failed', attempt_count: 3 });
    expect(p.sync.getStatus()).toEqual({ kind: 'failed', count: 1 });
    const requests = p.server.requests.length;
    await p.advance(60 * MINUTE);
    expect(p.server.requests).toHaveLength(requests);
    expect(p.sync.diagnostics()).toEqual({
      pending: 0,
      sent: 4,
      failed: 1,
      lastSentAt: expect.any(Number),
      failures: [{ eventType: 'practice.answer', code: 'code_23514', count: 1 }],
      failedChanges: [
        {
          eventType: 'practice.answer',
          code: 'code_23514',
          rounds: 1,
          nextRetryAt: NOW + 5 + 90 * SECOND + DAY,
        },
      ],
      paused: null,
    });
    // It is kept on the phone.
    expect(p.outbox()[1]!.payload.questionId).toBe(questions[1]);
  });

  it('never logs a server message', async () => {
    const logs = (['log', 'warn', 'error'] as const).map((level) =>
      jest.spyOn(console, level).mockImplementation(() => undefined),
    );
    const p = await phone();
    p.server.refuse(() => databaseError(403, '42501'));
    answerQuestion(p);
    await p.start();
    for (const log of logs) {
      expect(log).not.toHaveBeenCalled();
      log.mockRestore();
    }
  });
});

describe('failed changes are never stuck (PROMPT 021.1, D69)', () => {
  const REFUSED = databaseError(400, '23514');
  const tries = (p: SyncPhone) => p.server.count('POST /rest/v1/practice_answers');
  const reopen = async (p: SyncPhone) => {
    await p.setActive(false);
    await p.setActive(true);
  };
  /** One answer that the server has refused for a whole round. */
  async function phoneWithFailure() {
    const p = await phone();
    p.server.refuse((table) => (table === 'practice_answers' ? REFUSED : null));
    answerQuestion(p);
    await p.start();
    await p.advance(90 * SECOND);
    expect(statuses(p)).toEqual(['failed']);
    expect(tries(p)).toBe(3);
    return p;
  }

  it('a day after its last try, the first foreground starts a new round, and it can succeed', async () => {
    const p = await phoneWithFailure();
    await p.advance(DAY - 1);
    await reopen(p);
    expect(tries(p)).toBe(3);
    // The day passes while the app is open: nothing happens until it comes to the foreground.
    await p.advance(HOUR);
    expect(tries(p)).toBe(3);
    p.server.refuse(() => null);
    await reopen(p);
    expect(tries(p)).toBe(4);
    expect(statuses(p)).toEqual(['sent']);
    expect(p.server.tables.practice_answers.size).toBe(1);
    expect(p.sync.getStatus()).toEqual({ kind: 'backed_up', at: p.clock() });
  });

  it('keeps 3 tries in each round, and stops by itself after 7 rounds', async () => {
    const p = await phoneWithFailure();
    for (let round = 2; round <= 7; round += 1) {
      await p.advance(DAY);
      await reopen(p);
      await p.advance(HOUR);
      expect(tries(p)).toBe(round * 3);
      expect(p.outbox()[0]).toMatchObject({ status: 'failed', failed_rounds: round });
    }
    await p.advance(30 * DAY);
    await reopen(p);
    expect(tries(p)).toBe(21);
    expect(p.sync.diagnostics().failedChanges).toEqual([
      { eventType: 'practice.answer', code: 'code_23514', rounds: 7, nextRetryAt: null },
    ]);
    expect(p.sync.getStatus()).toEqual({ kind: 'failed', count: 1 });

    // Kept: "Try again" still sends it.
    p.server.refuse(() => null);
    p.sync.retryFailed();
    await settle();
    expect(statuses(p)).toEqual(['sent']);
  });

  it('another app version tries again at once; the same version does not', async () => {
    const p = await phoneWithFailure();
    p.stop();
    const same = await phone({ database: p.database, now: p.clock() });
    await same.start();
    expect(statuses(same)).toEqual(['failed']);
    same.stop();
    const updated = await phone({ database: p.database, now: p.clock(), appVersion: '1.1.0' });
    await updated.start();
    expect(statuses(updated)).toEqual(['sent']);
  });

  it('"Try again" sends now, also while the sender waits after a server error', async () => {
    const p = await phoneWithFailure();
    p.server.refuse(() => null);
    p.server.override('POST /rest/v1/practice_answers', databaseError(503, 'PGRST000'));
    answerQuestion(p, 2);
    await p.advance(SAVE_DEBOUNCE_MS);
    p.server.override('POST /rest/v1/practice_answers', null);
    expect(statuses(p).sort()).toEqual(['failed', 'pending']);
    p.sync.retryFailed();
    expect(p.sync.getStatus()).toEqual({ kind: 'waiting', count: 2 });
    await settle();
    expect(statuses(p)).toEqual(['sent', 'sent']);
  });

  it('"Try again" that is refused again starts counting from the first round', async () => {
    const p = await phoneWithFailure();
    p.sync.retryFailed();
    await settle();
    await p.advance(90 * SECOND);
    expect(tries(p)).toBe(6);
    expect(p.outbox()[0]).toMatchObject({ status: 'failed', failed_rounds: 1 });
  });

  it.each([
    [404, 'PGRST205'],
    [400, 'PGRST204'],
    [404, '42P01'],
    [400, '42703'],
  ])(
    '%s %s: the server waits for its update, and nothing is counted as failed',
    async (status, code) => {
      const p = await phone();
      p.server.override('POST /rest/v1/practice_answers', databaseError(status, code));
      answerQuestion(p);
      await p.start();
      expect(p.sync.diagnostics().paused).toBe('server_update');
      // The waits of a server error: 30 s, 60 s, 120 s, 240 s.
      await p.advance(450 * SECOND);
      expect(tries(p)).toBe(5);
      expect(p.outbox()[0]).toMatchObject({
        status: 'pending',
        attempt_count: 0,
        failed_rounds: 0,
      });
      expect(p.sync.getStatus()).toEqual({ kind: 'waiting', count: 1 });
      p.server.override('POST /rest/v1/practice_answers', null);
      await p.advance(30 * MINUTE);
      expect(statuses(p)).toEqual(['sent']);
      expect(p.sync.diagnostics().paused).toBeNull();
    },
  );

  /** The server's own clock, and its rule against times more than a day ahead. */
  const refuseFuture = (p: SyncPhone, serverNow: () => number) =>
    p.server.refuse((_table, row) =>
      Date.parse(String(row.answered_at)) > serverNow() + DAY ? REFUSED : null,
    );

  it('an answer given with the clock 3 days ahead is sent on a later round', async () => {
    const ahead = 3 * DAY;
    const p = await phone({ now: NOW + ahead });
    refuseFuture(p, () => p.clock() - ahead);
    answerQuestion(p);
    await p.start();
    await p.advance(90 * SECOND);
    expect(statuses(p)).toEqual(['failed']);
    const rounds: unknown[] = [];
    for (let day = 1; day <= 3; day += 1) {
      await p.advance(DAY);
      await reopen(p);
      await p.advance(HOUR);
      rounds.push(statuses(p)[0]);
    }
    expect(rounds).toEqual(['failed', 'sent', 'sent']);
    expect(p.server.tables.practice_answers.size).toBe(1);
  });

  it('also when the clock is set right in between: no wait lasts until the wrong date', async () => {
    const p = await phone({ now: NOW + 3 * DAY });
    let serverNow = NOW;
    refuseFuture(p, () => serverNow);
    answerQuestion(p);
    await p.start();
    await p.advance(90 * SECOND);
    expect(statuses(p)).toEqual(['failed']);
    // The owner of the phone corrects the clock; two days later the answer is no longer ahead.
    serverNow = NOW + 2 * DAY + HOUR;
    p.setNow(serverNow);
    await reopen(p);
    expect(statuses(p)).toEqual(['sent']);
  });
});

describe('starting and stopping', () => {
  it('without a backend nothing is sent and there is no status', async () => {
    const p = await phone({ configured: false });
    answerQuestion(p);
    await p.start();
    await p.advance(MINUTE);
    expect(p.server.requests).toEqual([]);
    expect(p.sync.getStatus()).toEqual({ kind: 'none' });
  });

  it('after stop, the answer to a running request is not written to the database', async () => {
    const p = await phone();
    answerQuestion(p);
    p.server.whileSending('POST /rest/v1/practice_answers', () => p.sync.stop());
    await p.start();
    expect(statuses(p)).toEqual(['pending']);
    answerQuestion(p, 2);
    await p.advance(MINUTE);
    expect(p.server.count('POST /rest/v1/practice_answers')).toBe(1);
    // Started again, the repeat is harmless.
    p.sync.start();
    await settle();
    expect(statuses(p)).toEqual(['sent', 'sent']);
    expect(p.server.tables.practice_answers.size).toBe(2);
  });

  it('sends nothing while the app is in the background', async () => {
    const p = await phone();
    await p.start();
    p.server.override('POST /rest/v1/practice_answers', databaseError(500, 'x'));
    answerQuestion(p);
    await p.advance(SAVE_DEBOUNCE_MS);
    await p.setActive(false);
    await p.advance(60 * MINUTE);
    expect(p.server.count('POST /rest/v1/practice_answers')).toBe(1);
  });

  it('tells its listeners when the status changes', async () => {
    const p = await phone();
    await p.start();
    const seen: string[] = [];
    const unsubscribe = p.sync.subscribe(() => seen.push(p.sync.getStatus().kind));
    answerQuestion(p);
    await p.advance(SAVE_DEBOUNCE_MS);
    expect(seen[0]).toBe('waiting');
    expect(seen.at(-1)).toBe('backed_up');
    unsubscribe();
    const count = seen.length;
    answerQuestion(p, 2);
    expect(seen).toHaveLength(count);
    // The same object until something changes (React reads it on every render).
    expect(p.sync.getStatus()).toBe(p.sync.getStatus());
  });
});
