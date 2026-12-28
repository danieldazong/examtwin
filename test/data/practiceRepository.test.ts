import { describe, expect, it } from '@jest/globals';

import { createAttemptRepository } from '@/data/repositories/attemptRepository';
import { createOutboxRepository } from '@/data/repositories/outboxRepository';
import {
  createPracticeRepository,
  type PracticeAnswer,
} from '@/data/repositories/practiceRepository';

import { contentRepo, fakeBank, NOW } from './fixtures';
import { createTestDatabase, rows } from './testDb';

const HOUR = 3_600_000;
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const base: PracticeAnswer = {
  id: uuid(1),
  examId: 'ptce',
  questionId: 'PTCE-Q-0001',
  selectedIndex: 2,
  isCorrect: false,
  answeredAt: NOW,
  source: 'practice',
};

describe('practice answer log (PROMPT 015, 1a)', () => {
  it('stores a valid answer as given, with is_correct as 0 or 1', async () => {
    const { db, raw } = await createTestDatabase();
    const repo = createPracticeRepository({ db });
    expect(repo.insert(base)).toEqual({ ok: true });
    expect(repo.insert({ ...base, id: uuid(2), isCorrect: true, source: 'qotd' })).toEqual({
      ok: true,
    });
    expect(rows(raw, 'SELECT * FROM practice_answers ORDER BY rowid')).toEqual([
      {
        id: uuid(1),
        exam_id: 'ptce',
        question_id: 'PTCE-Q-0001',
        selected_index: 2,
        is_correct: 0,
        answered_at: NOW,
        source: 'practice',
      },
      {
        id: uuid(2),
        exam_id: 'ptce',
        question_id: 'PTCE-Q-0001',
        selected_index: 2,
        is_correct: 1,
        answered_at: NOW,
        source: 'qotd',
      },
    ]);
  });

  it('refuses invalid answers and writes nothing', async () => {
    const { db, raw } = await createTestDatabase();
    const repo = createPracticeRepository({ db });
    const invalid: unknown[] = [
      { ...base, id: 'not-a-uuid' },
      { ...base, examId: 'Not A Slug' },
      { ...base, selectedIndex: -1 },
      { ...base, selectedIndex: 1.5 },
      { ...base, answeredAt: -5 },
      { ...base, source: 'flashcard' },
      { ...base, stem: 'question text is never stored' },
    ];
    for (const answer of invalid) {
      expect(repo.insert(answer as PracticeAnswer)).toMatchObject({
        ok: false,
        error: { code: 'invalid_input' },
      });
    }
    // A duplicate id is a database error, with the fixed message (no driver text).
    expect(repo.insert(base).ok).toBe(true);
    expect(repo.insert(base)).toEqual({
      ok: false,
      error: { code: 'database_error', message: expect.stringContaining('nothing was written') },
    });
    expect(rows(raw, 'SELECT COUNT(*) AS n FROM practice_answers')).toEqual([{ n: 1 }]);
  });

  it('the table itself rejects a bad source, a negative option and a non-boolean result', async () => {
    const { raw } = await createTestDatabase();
    const insert = (source: string, selected: number, correct: number) => () =>
      raw.run(`INSERT INTO practice_answers VALUES ('x', 'ptce', 'Q', ?, ?, ${NOW}, ?)`, [
        selected,
        correct,
        source,
      ]);
    expect(insert('exam', 0, 0)).toThrow();
    expect(insert('practice', -1, 0)).toThrow();
    expect(insert('practice', 0, 2)).toThrow();
    expect(insert('practice', 0, 1)).not.toThrow();
  });

  it('counts answers in a time window, leaving a source out when asked', async () => {
    const { db } = await createTestDatabase();
    const repo = createPracticeRepository({ db });
    const add = (n: number, at: number, source: PracticeAnswer['source'], examId = 'ptce') =>
      expect(repo.insert({ ...base, id: uuid(n), answeredAt: at, source, examId }).ok).toBe(true);
    add(1, NOW - 1, 'practice'); // before the window
    add(2, NOW, 'practice'); // the start is inside
    add(3, NOW + HOUR, 'retake');
    add(4, NOW + HOUR, 'qotd');
    add(5, NOW + HOUR, 'practice', 'other');
    add(6, NOW + 2 * HOUR, 'domain'); // the end is outside
    const window = { from: NOW, to: NOW + 2 * HOUR };
    expect(repo.countAnswers('ptce', window)).toEqual({ ok: true, count: 3 });
    expect(repo.countAnswers('ptce', window, { excludeSource: 'qotd' })).toEqual({
      ok: true,
      count: 2,
    });
    expect(repo.countAnswers('ptce', { from: -1, to: NOW })).toMatchObject({
      ok: false,
      error: { code: 'invalid_input' },
    });
    expect(repo.firstAnswer('ptce', 'qotd', window)).toMatchObject({
      ok: true,
      answer: { id: uuid(4) },
    });
    expect(repo.firstAnswer('ptce', 'qotd', { from: NOW + 2 * HOUR, to: NOW + 3 * HOUR })).toEqual({
      ok: true,
      answer: null,
    });
  });

  it('folds stats per question; on equal times the later row sets the last result', async () => {
    const { db } = await createTestDatabase();
    const repo = createPracticeRepository({ db });
    const add = (n: number, questionId: string, isCorrect: boolean, at: number) =>
      expect(repo.insert({ ...base, id: uuid(n), questionId, isCorrect, answeredAt: at }).ok).toBe(
        true,
      );
    add(1, 'Q-A', true, NOW + HOUR);
    add(2, 'Q-A', false, NOW); // older, written later
    add(3, 'Q-B', true, NOW);
    add(4, 'Q-B', false, NOW); // same time, later row
    const read = repo.statsByQuestion('ptce');
    if (!read.ok) throw new Error(read.error.code);
    expect(Object.fromEntries(read.stats)).toEqual({
      'Q-A': { seen: 2, correct: 1, lastSeenAt: NOW + HOUR, lastCorrect: true },
      'Q-B': { seen: 2, correct: 1, lastSeenAt: NOW, lastCorrect: false },
    });
    expect(repo.statsByQuestion('other')).toEqual({ ok: true, stats: new Map() });
  });
});

describe('the practice.answer outbox event (PROMPT 015)', () => {
  const event = {
    eventType: 'practice.answer',
    eventVersion: 1,
    answerId: uuid(1),
    examId: 'ptce',
    questionId: 'PTCE-Q-0001',
    selectedIndex: 0,
    isCorrect: true,
    answeredAt: NOW,
    source: 'qotd',
  };

  it('is accepted with entity practice_answer, and refused with any extra or bad field', async () => {
    const { db, raw } = await createTestDatabase();
    const outbox = createOutboxRepository({ db });
    expect(outbox.enqueue(event, { now: NOW, id: uuid(10) })).toMatchObject({ ok: true });
    expect(rows(raw, 'SELECT entity, operation FROM outbox')).toEqual([
      { entity: 'practice_answer', operation: 'insert' },
    ]);
    for (const bad of [
      { ...event, stem: 'text' },
      { ...event, source: 'nope' },
      { ...event, selectedIndex: -1 },
      { ...event, answerId: 'x' },
    ]) {
      expect(outbox.enqueue(bad, { now: NOW, id: uuid(11) })).toMatchObject({
        ok: false,
        error: { code: 'invalid_event' },
      });
    }
  });
});

describe('content and attempt reads for practice (PROMPT 015)', () => {
  it('lists every question of an exam with its domain, subtopic and forms, sorted by id', async () => {
    const { db } = await createTestDatabase();
    const bank = fakeBank();
    expect(contentRepo(db).replaceExamContent('fake', bank, 1, 'free').ok).toBe(true);
    const read = contentRepo(db).listQuestionIndex('fake');
    if (!read.ok) throw new Error(read.error.code);
    expect(read.questions.map((q) => q.id)).toEqual(bank.questions.map((q) => q.id).sort());
    const first = bank.questions[0]!;
    expect(read.questions.find((q) => q.id === first.id)).toEqual({
      id: first.id,
      domainId: first.domain,
      subtopicId: first.subtopic,
      formIds: ['FAKE-FORM-1', 'FAKE-FORM-2'],
      retired: false,
    });
    expect(contentRepo(db).listQuestionIndex('ptce')).toEqual({ ok: true, questions: [] });
  });

  it('lists no scored results when there are none, and refuses a corrupt stored result', async () => {
    const { db, raw } = await createTestDatabase();
    const attempts = createAttemptRepository({ db });
    expect(attempts.listScoredResults('ptce')).toEqual({ ok: true, results: [] });
    raw.run(
      `INSERT INTO attempts (id, exam_id, form_id, mode, status, started_at, submitted_at, score_pct,
         session_json, schema_version, updated_at, result_json)
       VALUES (?, 'ptce', NULL, 'simulation', 'submitted', ?, ?, 500, '{}', 1, ?, '{"bad":true}')`,
      [uuid(1), NOW, NOW + HOUR, NOW + HOUR],
    );
    expect(attempts.listScoredResults('ptce')).toMatchObject({
      ok: false,
      error: { code: 'invalid_stored_data' },
    });
  });
});
