import { describe, expect, it } from '@jest/globals';

import type { ExamConfig } from '@/config/schemas/examConfig';
import type { Question } from '@/config/schemas/question';
import { createAttemptRepository } from '@/data/repositories/attemptRepository';
import type { AccessPolicy } from '@/data/services/accessPolicy';
import {
  attemptResultSchema,
  buildAttemptResult,
  parseStoredResult,
  type AttemptResult,
} from '@/data/services/attemptResult';
import { createExamSessionService, type ExamAction } from '@/data/services/examSessionService';
import { pctTenths, scoreSession } from '@/engine';

import {
  contentRepo,
  EXAM_CONFIGS,
  getExamConfig,
  NOW,
  ptceDevBank,
  sequentialUuids,
} from './fixtures';
import { createTestDatabase, rows } from './testDb';

/*
 * The stored result of a submitted simulation (PROMPT 013, step 1): built once at submit time from
 * the scored session, stored in attempts.result_json, never changed by later content edits, and
 * computed once on first read for attempts submitted before PROMPT 013.
 */

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const PTCE = EXAM_CONFIGS.ptce as ExamConfig;
const allowAll: AccessPolicy = {
  canStartForm: () => ({ allowed: true }),
  canAccessSimulation: () => ({ allowed: true }),
};

async function setup() {
  const test = await createTestDatabase();
  const bank = ptceDevBank();
  expect(contentRepo(test.db).replaceExamContent('ptce', bank, 1, 'free').ok).toBe(true);
  const clock = { now: NOW };
  const service = createExamSessionService({
    db: test.db,
    clock: () => clock.now,
    newId: sequentialUuids(),
    getExamConfig,
    accessPolicy: allowAll,
  });
  const byId = new Map(bank.questions.map((q) => [q.id, q] as const));
  const form = bank.forms[0]!;
  const repo = createAttemptRepository({ db: test.db });
  function start(): string {
    const started = service.startSimulation('ptce', 1);
    if (!started.ok) throw new Error(started.error.code);
    return started.attemptId;
  }
  function resultOf(attemptId: string): AttemptResult {
    const read = service.getAttemptResult(attemptId);
    if (!read.ok) throw new Error(read.error.code);
    return read.result;
  }
  function storedJson(attemptId: string): unknown {
    return rows(test.raw, 'SELECT result_json FROM attempts WHERE id = ?', [attemptId])[0]!
      .result_json;
  }
  /** Rewrites the installed content with one question's correct answer moved (a content edit). */
  function editCorrectAnswer(questionId: string): void {
    const edited: Question[] = bank.questions.map((q) =>
      q.id === questionId ? { ...q, correct_index: (q.correct_index + 1) % q.options.length } : q,
    );
    expect(
      contentRepo(test.db).replaceExamContent('ptce', { ...bank, questions: edited }, 2, 'free').ok,
    ).toBe(true);
  }
  return {
    ...test,
    bank,
    clock,
    service,
    byId,
    form,
    repo,
    start,
    resultOf,
    storedJson,
    editCorrectAnswer,
  };
}

type Setup = Awaited<ReturnType<typeof setup>>;

/**
 * Answers the simulation: every Medications question right, every other question wrong, except
 * the last `skip` positions (left unanswered); flags the given positions.
 *
 * All answers and flags are saved in ONE applyActions batch (one transaction), as the question
 * screen saves them (D37). Answering one by one wrote 90 transactions with outbox coalescing and
 * made these tests slow (PROMPT 015, step 0c); the stored session is the same either way.
 */
function answerKnown(t: Setup, attemptId: string, skip: number, flags: readonly number[]) {
  const items = t.form.items;
  const actions: ExamAction[] = [];
  for (const item of items.slice(0, items.length - skip)) {
    const question = t.byId.get(item.questionId)!;
    const right = question.domain === 'medications';
    const choice = right
      ? question.correct_index
      : (question.correct_index + 1) % question.options.length;
    actions.push({ type: 'select', position: item.position, optionIndex: choice });
  }
  for (const position of flags) actions.push({ type: 'flag', position, flagged: true });
  expect(t.service.applyActions(attemptId, actions).ok).toBe(true);
}

/** What answerKnown gives, worked out from the content directly. */
function expectedTallies(t: Setup, skip: number) {
  const items = t.form.items;
  const answeredPositions = new Set(items.slice(0, items.length - skip).map((i) => i.position));
  const scored = items.filter((item) => !item.isPretest);
  const correctOf = (item: (typeof items)[number]) =>
    answeredPositions.has(item.position) && t.byId.get(item.questionId)!.domain === 'medications';
  const domainTally = (domainId: string) => {
    const inDomain = scored.filter((i) => t.byId.get(i.questionId)!.domain === domainId);
    return { correct: inDomain.filter(correctOf).length, total: inDomain.length };
  };
  return {
    correct: scored.filter(correctOf).length,
    total: scored.length,
    domains: PTCE.domains.map((d) => ({ domainId: d.id, ...domainTally(d.id) })),
  };
}

describe('stored result at submit (PROMPT 013)', () => {
  it('stores known values: scored questions only, domains, counts and time', async () => {
    const t = await setup();
    const id = t.start();
    t.clock.now += 30 * MINUTE;
    answerKnown(t, id, 5, [3, 10, 88]);
    t.clock.now += 12 * MINUTE;
    const submitted = t.service.submit(id);
    if (!submitted.ok) throw new Error(submitted.error.code);

    const result = t.resultOf(id);
    const expected = expectedTallies(t, 5);
    expect(expected.total).toBe(PTCE.totalQuestions - PTCE.unscoredQuestions);
    expect(result).toMatchObject({
      version: 1,
      correct: expected.correct,
      total: expected.total,
      scoreTenths: pctTenths(expected.correct, expected.total),
      domains: expected.domains,
      answered: PTCE.totalQuestions - 5,
      unanswered: 5,
      flagged: 3,
      timeUsedMs: 42 * MINUTE,
      timeLimitMs: PTCE.minutes * MINUTE,
      timeRanOut: false,
    });
    expect(result.scoreTenths).toBe(submitted.scorePct);
    expect(result.readiness).toBe(submitted.score.readiness);
    expect(result.items).toHaveLength(PTCE.totalQuestions);
    expect(result.items.map((i) => i.position)).toEqual(t.form.items.map((i) => i.position));
    // Stored as JSON in the attempt row, the same as read back.
    expect(JSON.parse(String(t.storedJson(id)))).toEqual(result);
  });

  it('leaves unscored questions out of every count, and never marks them', async () => {
    const t = await setup();
    const id = t.start();
    // Answer only the unscored questions, all correctly.
    for (const item of t.form.items.filter((i) => i.isPretest)) {
      const question = t.byId.get(item.questionId)!;
      expect(t.service.answer(id, item.position, question.correct_index).ok).toBe(true);
    }
    expect(t.service.submit(id).ok).toBe(true);
    const result = t.resultOf(id);
    expect(result.correct).toBe(0);
    expect(result.scoreTenths).toBe(0);
    expect(result.domains.every((d) => d.correct === 0)).toBe(true);
    expect(result.subtopics.every((s) => s.correct === 0)).toBe(true);
    // They are still reviewed (answered and correct), with nothing that singles them out.
    expect(result.answered).toBe(PTCE.unscoredQuestions);
    expect(result.items.filter((i) => i.isCorrect)).toHaveLength(PTCE.unscoredQuestions);
    expect(JSON.stringify(result)).not.toMatch(/pretest|unscored/i);
  });

  it('counts subtopics from scored questions, in config order, adding up to each domain', async () => {
    const t = await setup();
    const id = t.start();
    answerKnown(t, id, 0, []);
    expect(t.service.submit(id).ok).toBe(true);
    const result = t.resultOf(id);
    const order = PTCE.domains.flatMap((d) => d.subtopics.map((s) => s.id));
    const ids = result.subtopics.map((s) => s.subtopicId);
    expect(ids).toEqual(order.filter((s) => ids.includes(s)));
    for (const domain of result.domains) {
      const inDomain = result.subtopics.filter((s) => s.domainId === domain.domainId);
      expect(inDomain.reduce((n, s) => n + s.total, 0)).toBe(domain.total);
      expect(inDomain.reduce((n, s) => n + s.correct, 0)).toBe(domain.correct);
    }
    const scoredItems = t.form.items.filter((i) => !i.isPretest);
    for (const subtopic of result.subtopics) {
      const total = scoredItems.filter(
        (i) => t.byId.get(i.questionId)!.subtopic === subtopic.subtopicId,
      ).length;
      expect(subtopic.total).toBe(total);
    }
  });

  it('caps the time used at the limit and records that time ran out', async () => {
    const t = await setup();
    const id = t.start();
    answerKnown(t, id, 80, []);
    // The app was closed; it is reopened a day after the end time and auto-submits.
    t.clock.now = NOW + DAY;
    const opened = t.service.openSimulation(id);
    expect(opened.ok === false && opened.error.code).toBe('time_expired_submitted');
    const result = t.resultOf(id);
    expect(result.timeRanOut).toBe(true);
    expect(result.timeUsedMs).toBe(PTCE.minutes * MINUTE);
    expect(result.timeUsedMs).toBe(result.timeLimitMs);
    expect(result.answered).toBe(10);
  });

  it('never changes after a content edit', async () => {
    const t = await setup();
    const id = t.start();
    answerKnown(t, id, 0, [1]);
    expect(t.service.submit(id).ok).toBe(true);
    const before = t.resultOf(id);
    const json = t.storedJson(id);
    // Move the correct answer of a scored Medications question the user got right.
    const scoredMed = t.form.items.find(
      (i) => !i.isPretest && t.byId.get(i.questionId)!.domain === 'medications',
    )!;
    t.editCorrectAnswer(scoredMed.questionId);
    expect(t.resultOf(id)).toEqual(before);
    expect(t.storedJson(id)).toBe(json);
  });

  it('has no result for an abandoned attempt, and an abandoned attempt never counts', async () => {
    const t = await setup();
    const id = t.start();
    answerKnown(t, id, 0, []);
    expect(t.service.abandon(id).ok).toBe(true);
    expect(t.service.getAttemptResult(id)).toMatchObject({
      ok: false,
      error: { code: 'not_scored' },
    });
    expect(t.storedJson(id)).toBeNull();
    expect(t.repo.recentScored('ptce', { limit: 3 })).toEqual({ ok: true, attempts: [] });
    const scored = t.repo.latestScoredByForm('ptce');
    expect(scored.ok && scored.countByForm.size).toBe(0);
  });

  it('refuses an attempt in progress, an unknown id and an invalid id', async () => {
    const t = await setup();
    const id = t.start();
    expect(t.service.getAttemptResult(id)).toMatchObject({ error: { code: 'not_in_progress' } });
    expect(t.storedJson(id)).toBeNull();
    expect(t.service.getAttemptResult('00000000-0000-4000-8000-0000000000ff')).toMatchObject({
      error: { code: 'not_found' },
    });
    expect(t.service.getAttemptResult('nope')).toMatchObject({ error: { code: 'invalid_input' } });
  });
});

describe('result of an attempt submitted before PROMPT 013 (computed once)', () => {
  /** A submitted attempt whose row has no result, as one saved before migration 0003. */
  async function olderAttempt() {
    const t = await setup();
    const id = t.start();
    answerKnown(t, id, 3, [2]);
    expect(t.service.submit(id).ok).toBe(true);
    const expected = t.resultOf(id);
    t.raw.run('UPDATE attempts SET result_json = NULL WHERE id = ?', [id]);
    return { t, id, expected };
  }

  it('computes it on the first read, stores it, and equals what submit stores', async () => {
    const { t, id, expected } = await olderAttempt();
    expect(t.storedJson(id)).toBeNull();
    expect(t.resultOf(id)).toEqual(expected);
    expect(JSON.parse(String(t.storedJson(id)))).toEqual(expected);
  });

  it('runs once: a later content edit does not change it', async () => {
    const { t, id, expected } = await olderAttempt();
    const first = t.resultOf(id);
    const outbox = rows(t.raw, 'SELECT * FROM outbox ORDER BY rowid');
    const med = t.form.items.find(
      (i) => !i.isPretest && t.byId.get(i.questionId)!.domain === 'medications',
    )!;
    t.editCorrectAnswer(med.questionId);
    expect(t.resultOf(id)).toEqual(first);
    expect(first).toEqual(expected);
    // Computing it wrote no outbox event (only the result column changes).
    expect(rows(t.raw, 'SELECT * FROM outbox ORDER BY rowid')).toEqual(outbox);
  });

  it('gives content_missing when a question is no longer on the device', async () => {
    const { t, id } = await olderAttempt();
    // One question removed (foreign keys off, as a partial content removal would leave it).
    t.raw.run('PRAGMA foreign_keys = OFF');
    t.raw.run('DELETE FROM questions WHERE id = ?', [t.form.items[4]!.questionId]);
    t.raw.run('PRAGMA foreign_keys = ON');
    expect(t.service.getAttemptResult(id)).toMatchObject({
      ok: false,
      error: { code: 'content_missing' },
    });
    expect(t.storedJson(id)).toBeNull();
  });

  it('refuses when the content now scores differently from the stored score', async () => {
    const { t, id } = await olderAttempt();
    const med = t.form.items.find(
      (i) => !i.isPretest && t.byId.get(i.questionId)!.domain === 'medications',
    )!;
    t.editCorrectAnswer(med.questionId);
    expect(t.service.getAttemptResult(id)).toMatchObject({ error: { code: 'score_mismatch' } });
    expect(t.storedJson(id)).toBeNull();
  });

  it('keeps a stored result as it is: the first read of an already stored one does not compute', async () => {
    const t = await setup();
    const id = t.start();
    answerKnown(t, id, 0, []);
    expect(t.service.submit(id).ok).toBe(true);
    const stored = t.resultOf(id);
    // With the content gone, a computation would fail; the stored result is still returned.
    t.raw.run('DELETE FROM exam_form_items');
    t.raw.run('DELETE FROM exam_forms');
    t.raw.run('DELETE FROM questions');
    expect(t.resultOf(id)).toEqual(stored);
  });
});

describe('attempt repository: stored results', () => {
  async function submitted() {
    const t = await setup();
    const id = t.start();
    answerKnown(t, id, 0, []);
    expect(t.service.submit(id).ok).toBe(true);
    return { t, id, result: t.resultOf(id) };
  }

  it('never replaces or removes a stored result on a later save', async () => {
    const { t, id, result } = await submitted();
    const read = t.repo.getAttempt(id, { examConfig: PTCE, now: t.clock.now });
    if (!read.ok) throw new Error(read.error.code);
    const options = { id, now: t.clock.now, scorePct: result.scoreTenths };
    // Saving the same session again without a result keeps the stored one.
    expect(t.repo.saveSession(read.session, options).ok).toBe(true);
    expect(t.resultOf(id)).toEqual(result);
    // A different result is refused.
    const other = { ...result, flagged: result.flagged + 1 };
    expect(t.repo.saveSession(read.session, { ...options, result: other })).toMatchObject({
      ok: false,
      error: { code: 'attempt_locked' },
    });
    // saveResult only fills an empty result.
    expect(t.repo.saveResult(id, result)).toMatchObject({
      ok: false,
      error: { code: 'not_found' },
    });
    expect(t.resultOf(id)).toEqual(result);
  });

  it('refuses a result for a session that is not submitted, or with another score', async () => {
    const { t, result } = await submitted();
    const id = t.start();
    const read = t.repo.getAttempt(id, { examConfig: PTCE, now: t.clock.now });
    if (!read.ok) throw new Error(read.error.code);
    expect(t.repo.saveSession(read.session, { id, now: t.clock.now, result })).toMatchObject({
      ok: false,
      error: { code: 'invalid_input' },
    });
    const other = await submitted();
    const done = other.t.repo.getAttempt(other.id, { examConfig: PTCE, now: other.t.clock.now });
    if (!done.ok) throw new Error(done.error.code);
    expect(
      other.t.repo.saveSession(done.session, {
        id: other.id,
        now: other.t.clock.now,
        scorePct: 0,
        result,
      }),
    ).toMatchObject({ ok: false, error: { code: 'invalid_input' } });
  });

  it('refuses an invalid result and reports unreadable or mismatched stored results', async () => {
    const { t, id, result } = await submitted();
    t.raw.run('UPDATE attempts SET result_json = NULL WHERE id = ?', [id]);
    expect(t.repo.saveResult(id, { ...result, scoreTenths: 1 })).toMatchObject({
      error: { code: 'invalid_input' },
    });
    expect(t.repo.saveResult('nope', result)).toMatchObject({ error: { code: 'invalid_input' } });
    t.raw.run('UPDATE attempts SET result_json = ? WHERE id = ?', ['{not json', id]);
    expect(t.repo.getStoredResult(id)).toMatchObject({ error: { code: 'invalid_stored_data' } });
    t.raw.run('UPDATE attempts SET result_json = ? WHERE id = ?', [
      JSON.stringify({ ...result, version: 2 }),
      id,
    ]);
    expect(t.repo.getStoredResult(id)).toMatchObject({ error: { code: 'invalid_stored_data' } });
    t.raw.run('UPDATE attempts SET result_json = ?, score_pct = ? WHERE id = ?', [
      JSON.stringify(result),
      result.scoreTenths + 1,
      id,
    ]);
    expect(t.repo.getStoredResult(id)).toMatchObject({ error: { code: 'summary_mismatch' } });
    expect(t.repo.getStoredResult('00000000-0000-4000-8000-0000000000ff')).toEqual({
      ok: true,
      attempt: null,
      result: null,
    });
  });

  it('lists recent scored simulations newest first, and counts attempts per form', async () => {
    const t = await setup();
    const ids: string[] = [];
    for (let n = 0; n < 4; n += 1) {
      const id = t.start();
      answerKnown(t, id, n * 10, []);
      t.clock.now += MINUTE;
      expect(t.service.submit(id).ok).toBe(true);
      ids.push(id);
      t.clock.now += MINUTE;
    }
    const abandoned = t.start();
    expect(t.service.abandon(abandoned).ok).toBe(true);
    const recent = t.repo.recentScored('ptce', { limit: 3 });
    expect(recent.ok && recent.attempts.map((a) => a.id)).toEqual([ids[3], ids[2], ids[1]]);
    expect(t.repo.recentScored('ptce', { limit: 0 })).toMatchObject({
      error: { code: 'invalid_input' },
    });
    const scored = t.repo.latestScoredByForm('ptce');
    expect(scored.ok && scored.countByForm.get('PTCE-DEV-1')).toBe(4);
    expect(scored.ok && scored.byForm.get('PTCE-DEV-1')?.id).toBe(ids[3]);
  });
});

describe('buildAttemptResult and parseStoredResult (pure)', () => {
  it('builds the same result the service stores, and refuses a missing question', async () => {
    const t = await setup();
    const id = t.start();
    answerKnown(t, id, 2, [5]);
    expect(t.service.submit(id).ok).toBe(true);
    const read = t.repo.getAttempt(id, { examConfig: PTCE, now: t.clock.now });
    if (!read.ok) throw new Error(read.error.code);
    const scored = scoreSession(read.session, PTCE, t.byId);
    if (!scored.ok) throw new Error(scored.error.code);
    const built = buildAttemptResult(read.session, scored.report, PTCE, t.byId);
    expect(built).toEqual({ ok: true, result: t.resultOf(id) });
    const missing = new Map(t.byId);
    missing.delete(t.form.items[0]!.questionId);
    expect(buildAttemptResult(read.session, scored.report, PTCE, missing).ok).toBe(false);
  });

  it('rejects results whose numbers do not agree', async () => {
    const t = await setup();
    const id = t.start();
    answerKnown(t, id, 0, []);
    expect(t.service.submit(id).ok).toBe(true);
    const good = t.resultOf(id);
    expect(attemptResultSchema.safeParse(good).success).toBe(true);
    const bad: unknown[] = [
      { ...good, correct: good.total + 1 },
      { ...good, scoreTenths: good.scoreTenths + 1 },
      { ...good, answered: good.answered + 1 },
      { ...good, timeUsedMs: good.timeLimitMs + 1 },
      { ...good, items: [...good.items].reverse() },
    ];
    for (const value of bad) expect(attemptResultSchema.safeParse(value).success).toBe(false);
    expect(parseStoredResult(null)).toEqual({ ok: true, result: null });
    expect(parseStoredResult('[')).toEqual({ ok: false });
  });
});
