import { describe, expect, it } from '@jest/globals';

import type { ExamConfig } from '@/config/schemas/examConfig';
import { createAttemptRepository } from '@/data/repositories/attemptRepository';
import {
  abandon,
  selectAnswer,
  startSession,
  submit,
  toggleFlag,
  type ExamSession,
} from '@/engine';

import { fakeExamConfig } from '../fixtures/fakeExam.config';
import { sessionOf, STEM_MARKER } from '../helpers/examBuilders';
import {
  contentRepo,
  EXAM_CONFIGS,
  fakeBank,
  NOW,
  ptceDevBank,
  sequentialUuids,
  type Bank,
} from './fixtures';
import { createTestDatabase, rows } from './testDb';

const MINUTE = 60_000;

describe.each([
  ['fake', fakeBank],
  ['ptce', ptceDevBank],
] as const)('attempt repository (%s)', (examId, makeBank) => {
  const examConfig = EXAM_CONFIGS[examId] as ExamConfig;
  const durationMs = examConfig.minutes * MINUTE;

  async function setup() {
    const test = await createTestDatabase();
    const bank: Bank = makeBank();
    expect(contentRepo(test.db).replaceExamContent(examId, bank, 1, 'free').ok).toBe(true);
    const form = bank.forms[0]!;
    const questionsById = new Map(bank.questions.map((q) => [q.id, q] as const));
    const repo = createAttemptRepository({ db: test.db });
    const nextId = sequentialUuids();
    function start(at = NOW): ExamSession {
      return sessionOf(startSession({ form, examConfig, questionsById, now: at }));
    }
    function inProgress(at = NOW): ExamSession {
      let session = start(at);
      session = sessionOf(selectAnswer(session, 1, 1, at + 1_000));
      session = sessionOf(toggleFlag(session, 2, at + 2_000));
      return sessionOf(selectAnswer(session, 3, 0, at + 3_000));
    }
    return { ...test, repo, nextId, start, inProgress, form };
  }

  const read = { examConfig, now: NOW + 10_000 };

  describe('save and restore round trip', () => {
    const statuses: [string, (s: ExamSession) => ExamSession][] = [
      ['in_progress', (s) => s],
      ['submitted', (s) => sessionOf(submit(s, NOW + 4_000))],
      ['expired_submitted', (s) => sessionOf(submit(s, NOW + durationMs + 5_000))],
      ['abandoned', (s) => sessionOf(abandon(s, NOW + 4_000))],
    ];

    it.each(statuses)('restores an equal %s session', async (status, finish) => {
      const { repo, nextId, inProgress } = await setup();
      const session = finish(inProgress());
      expect(session.status).toBe(status);
      const id = nextId();
      expect(repo.saveSession(session, { id, now: NOW + 6_000 })).toEqual({ ok: true });
      const result = repo.getAttempt(id, read);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.session).toEqual(session);
        expect(result.mustAutoSubmit).toBe(false);
        expect(result.attempt.status).toBe(status);
      }
    });

    it.each(statuses)('stores summary columns that match a %s session', async (_status, finish) => {
      const { repo, raw, nextId, inProgress } = await setup();
      const session = finish(inProgress());
      const id = nextId();
      repo.saveSession(session, { id, now: NOW + 6_000 });
      expect(rows(raw, 'SELECT * FROM attempts')).toEqual([
        {
          id,
          exam_id: examId,
          form_id: session.formId,
          mode: 'simulation',
          status: session.status,
          started_at: session.startedAt,
          ends_at: session.endsAt,
          submitted_at: session.submittedAt,
          abandoned_at: session.abandonedAt,
          score_pct: null,
          session_json: JSON.stringify(session),
          schema_version: session.schemaVersion,
          updated_at: NOW + 6_000,
          current_position: null,
          result_json: null,
          revision: 1,
        },
      ]);
    });

    it('updates an in-progress attempt in place as answers change', async () => {
      const { repo, raw, nextId, inProgress } = await setup();
      const id = nextId();
      const first = inProgress();
      repo.saveSession(first, { id, now: NOW + 4_000 });
      const second = sessionOf(selectAnswer(first, 4, 2, NOW + 5_000));
      expect(repo.saveSession(second, { id, now: NOW + 5_000 })).toEqual({ ok: true });
      expect(rows(raw, 'SELECT COUNT(*) AS n, MAX(updated_at) AS u FROM attempts')).toEqual([
        { n: 1, u: NOW + 5_000 },
      ]);
      const result = repo.getAttempt(id, read);
      expect(result.ok && result.session).toEqual(second);
    });

    it('stores a score for a submitted session only', async () => {
      const { repo, raw, nextId, inProgress } = await setup();
      const submitted = sessionOf(submit(inProgress(), NOW + 4_000));
      const id = nextId();
      expect(repo.saveSession(submitted, { id, now: NOW + 4_000, scorePct: 750 })).toEqual({
        ok: true,
      });
      expect(rows(raw, 'SELECT score_pct FROM attempts')).toEqual([{ score_pct: 750 }]);
      const result = repo.getAttempt(id, read);
      expect(result.ok && result.attempt.scorePct).toBe(750);
      const progress = repo.saveSession(inProgress(), { id: nextId(), now: NOW, scorePct: 500 });
      expect(progress.ok ? 'ok' : progress.error.code).toBe('invalid_input');
      for (const scorePct of [-1, 1001, 74.5]) {
        const bad = repo.saveSession(submitted, { id: nextId(), now: NOW, scorePct });
        expect(bad.ok ? 'ok' : bad.error.code).toBe('invalid_input');
      }
    });
  });

  describe('active simulation', () => {
    it('returns null when there is none, and ignores finished attempts', async () => {
      const { repo, nextId, inProgress } = await setup();
      expect(repo.getActiveSimulation(examId, read)).toBeNull();
      repo.saveSession(sessionOf(submit(inProgress(), NOW + 4_000)), { id: nextId(), now: NOW });
      repo.saveSession(sessionOf(abandon(inProgress(), NOW + 4_000)), { id: nextId(), now: NOW });
      expect(repo.getActiveSimulation(examId, read)).toBeNull();
    });

    it('returns the latest in-progress simulation', async () => {
      const { repo, nextId, inProgress } = await setup();
      const older = inProgress(NOW - 60_000);
      const newer = inProgress(NOW);
      repo.saveSession(older, { id: nextId(), now: NOW });
      const newerId = nextId();
      repo.saveSession(newer, { id: newerId, now: NOW });
      const active = repo.getActiveSimulation(examId, read);
      expect(active?.ok && active.attempt.id).toBe(newerId);
      expect(active?.ok && active.session).toEqual(newer);
      expect(repo.getActiveSimulation('other', read)).toBeNull();
    });

    it('reports mustAutoSubmit for an in-progress simulation past endsAt', async () => {
      const { repo, nextId, inProgress } = await setup();
      const session = inProgress();
      repo.saveSession(session, { id: nextId(), now: NOW + 4_000 });
      const atEnd = repo.getActiveSimulation(examId, { examConfig, now: session.endsAt });
      expect(atEnd?.ok && atEnd.mustAutoSubmit).toBe(true);
      const before = repo.getActiveSimulation(examId, { examConfig, now: session.endsAt - 1 });
      expect(before?.ok && before.mustAutoSubmit).toBe(false);
    });
  });

  describe('summary reads', () => {
    it('getSummary returns the validated summary, or null for an unknown id', async () => {
      const { repo, nextId, inProgress } = await setup();
      const id = nextId();
      repo.saveSession(inProgress(), { id, now: NOW + 4_000 });
      const found = repo.getSummary(id);
      expect(found.ok && found.attempt).toMatchObject({
        id,
        examId,
        status: 'in_progress',
        updatedAt: NOW + 4_000,
      });
      expect(repo.getSummary(nextId())).toEqual({ ok: true, attempt: null });
      const bad = repo.getSummary('nope');
      expect(bad.ok ? 'ok' : bad.error.code).toBe('invalid_input');
    });

    it('getActiveSummary returns the latest in-progress attempt without restoring it', async () => {
      const { repo, nextId, inProgress, raw } = await setup();
      expect(repo.getActiveSummary(examId)).toEqual({ ok: true, attempt: null });
      const id = nextId();
      repo.saveSession(inProgress(), { id, now: NOW });
      // A broken session does not stop the summary read (the session is not restored).
      raw.run(`UPDATE attempts SET session_json = '{}'`);
      const active = repo.getActiveSummary(examId);
      expect(active.ok && active.attempt?.id).toBe(id);
    });

    it('getActiveSummary reports a tampered summary', async () => {
      const { repo, nextId, inProgress, raw } = await setup();
      repo.saveSession(inProgress(), { id: nextId(), now: NOW });
      raw.run(`UPDATE attempts SET started_at = -5`);
      const active = repo.getActiveSummary(examId);
      expect(active.ok ? 'ok' : active.error.code).toBe('invalid_stored_data');
    });
  });

  describe('stored data is untrusted', () => {
    async function saved() {
      const test = await setup();
      const session = test.inProgress();
      const id = test.nextId();
      test.repo.saveSession(session, { id, now: NOW + 4_000 });
      return { ...test, id, session };
    }

    function tamperJson(
      raw: Parameters<typeof rows>[0],
      id: string,
      change: (s: Record<string, unknown>) => unknown,
    ) {
      const [row] = rows(raw, 'SELECT session_json FROM attempts WHERE id = ?', [id]);
      const json = JSON.parse(String(row!.session_json)) as Record<string, unknown>;
      raw.run('UPDATE attempts SET session_json = ? WHERE id = ?', [
        JSON.stringify(change(json)),
        id,
      ]);
    }

    it('rejects a session_json with a tampered endsAt', async () => {
      const { raw, repo, id, session } = await saved();
      tamperJson(raw, id, (s) => ({ ...s, endsAt: session.endsAt + 3_600_000 }));
      const result = repo.getAttempt(id, read);
      expect(result.ok ? 'ok' : result.error.code).toBe('invalid_session');
      if (!result.ok) expect(result.restoreError?.code).toBe('invalid_timestamps');
    });

    it('rejects a session_json with an extra key', async () => {
      const { raw, repo, id } = await saved();
      tamperJson(raw, id, (s) => ({ ...s, revealAnswers: true }));
      const result = repo.getAttempt(id, read);
      expect(!result.ok && result.restoreError?.code).toBe('invalid_shape');
    });

    it('rejects a session_json that is not JSON', async () => {
      const { raw, repo, id } = await saved();
      raw.run(`UPDATE attempts SET session_json = '{broken' WHERE id = ?`, [id]);
      const result = repo.getAttempt(id, read);
      expect(!result.ok && result.restoreError?.code).toBe('invalid_json');
    });

    it('rejects summary columns that disagree with the session', async () => {
      const { raw, repo, id } = await saved();
      raw.run(`UPDATE attempts SET status = 'submitted', submitted_at = ? WHERE id = ?`, [
        NOW + 5_000,
        id,
      ]);
      const result = repo.getAttempt(id, read);
      expect(result.ok ? 'ok' : result.error.code).toBe('summary_mismatch');
    });

    it('rejects an invalid summary column', async () => {
      const { raw, repo, id } = await saved();
      raw.run(`UPDATE attempts SET status = 'paused' WHERE id = ?`, [id]);
      const result = repo.getAttempt(id, read);
      expect(result.ok ? 'ok' : result.error.code).toBe('invalid_stored_data');
    });

    it('reports missing content when the form is no longer installed', async () => {
      const { raw, repo, id } = await saved();
      raw.run('DELETE FROM exam_forms');
      const result = repo.getAttempt(id, read);
      expect(result.ok ? 'ok' : result.error.code).toBe('content_missing');
    });

    it('reports a corrupted stored question used by the attempt', async () => {
      const { raw, repo, id, form } = await saved();
      raw.run(`UPDATE questions SET options_json = 'x' WHERE id = ?`, [form.items[0]!.questionId]);
      const result = repo.getAttempt(id, read);
      expect(result.ok ? 'ok' : result.error.code).toBe('invalid_stored_data');
      expect(JSON.stringify(result)).not.toContain(STEM_MARKER);
    });

    it('rejects the attempt when read with another exam config', async () => {
      const { repo, id } = await saved();
      const other = examId === 'fake' ? EXAM_CONFIGS.ptce : fakeExamConfig;
      const result = repo.getAttempt(id, { examConfig: other, now: NOW });
      expect(result.ok ? 'ok' : result.error.code).toBe('invalid_session');
    });
  });
});

describe('attempt repository input checks (fake)', () => {
  async function setup() {
    const test = await createTestDatabase();
    const bank = fakeBank();
    contentRepo(test.db).replaceExamContent('fake', bank, 1, 'free');
    const form = bank.forms[0]!;
    const questionsById = new Map(bank.questions.map((q) => [q.id, q] as const));
    const session = sessionOf(
      startSession({ form, examConfig: fakeExamConfig, questionsById, now: NOW }),
    );
    return {
      ...test,
      repo: createAttemptRepository({ db: test.db }),
      session,
      nextId: sequentialUuids(),
    };
  }

  it('refuses to change a finished attempt', async () => {
    const { repo, session, nextId } = await setup();
    const id = nextId();
    const submitted = sessionOf(submit(session, NOW + 1_000));
    repo.saveSession(submitted, { id, now: NOW + 1_000 });
    const result = repo.saveSession(session, { id, now: NOW + 2_000 });
    expect(result.ok ? 'ok' : result.error.code).toBe('attempt_locked');
    expect(repo.saveSession(submitted, { id, now: NOW + 3_000 })).toEqual({ ok: true });
  });

  it('refuses to reuse an id for a different session', async () => {
    const { repo, session, nextId } = await setup();
    const id = nextId();
    repo.saveSession(session, { id, now: NOW });
    const other = { ...session, startedAt: NOW + 1, endsAt: session.endsAt + 1 };
    const result = repo.saveSession(other, { id, now: NOW + 1 });
    expect(result.ok ? 'ok' : result.error.code).toBe('attempt_conflict');
  });

  it.each([
    ['a non-UUID id', { id: 'attempt-1', now: NOW }],
    ['an invalid now', { id: '00000000-0000-4000-8000-000000000009', now: -1 }],
  ])('rejects %s', async (_label, options) => {
    const { repo, raw, session } = await setup();
    const result = repo.saveSession(session, options);
    expect(result.ok ? 'ok' : result.error.code).toBe('invalid_input');
    expect(rows(raw, 'SELECT COUNT(*) AS n FROM attempts')).toEqual([{ n: 0 }]);
  });

  it('rejects a session that is not plain JSON or not a valid session', async () => {
    const { repo, session, nextId } = await setup();
    const withDate = { ...session, startedAt: new Date(NOW) } as unknown as ExamSession;
    const withExtra = { ...session, extra: 1 } as unknown as ExamSession;
    for (const bad of [withDate, withExtra]) {
      const result = repo.saveSession(bad, { id: nextId(), now: NOW });
      expect(result.ok ? 'ok' : result.error.code).toBe('invalid_input');
    }
  });

  it('getAttempt reports an unknown or malformed id', async () => {
    const { repo } = await setup();
    const read = { examConfig: fakeExamConfig, now: NOW };
    const unknown = repo.getAttempt('00000000-0000-4000-8000-000000000999', read);
    expect(unknown.ok ? 'ok' : unknown.error.code).toBe('not_found');
    const malformed = repo.getAttempt("x' OR 1=1 --", read);
    expect(malformed.ok ? 'ok' : malformed.error.code).toBe('invalid_input');
  });

  it('lists summaries newest first, honours the limit and returns no session data', async () => {
    const { repo, session, nextId } = await setup();
    const ids: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const id = nextId();
      ids.push(id);
      const started = {
        ...session,
        startedAt: NOW + i * 1_000,
        endsAt: session.endsAt + i * 1_000,
      };
      repo.saveSession(started, { id, now: NOW + i });
    }
    const listed = repo.listAttempts('fake', { limit: 2 });
    expect(listed.ok).toBe(true);
    if (listed.ok) {
      expect(listed.attempts.map((a) => a.id)).toEqual([ids[2], ids[1]]);
      expect(Object.keys(listed.attempts[0]!).sort()).toEqual(
        [
          'abandonedAt',
          'currentPosition',
          'endsAt',
          'examId',
          'formId',
          'id',
          'mode',
          'scorePct',
          'startedAt',
          'status',
          'submittedAt',
          'updatedAt',
        ].sort(),
      );
    }
    expect(repo.listAttempts('ptce', { limit: 10 })).toEqual({ ok: true, attempts: [] });
    for (const limit of [0, 101, 1.5]) {
      const bad = repo.listAttempts('fake', { limit });
      expect(bad.ok ? 'ok' : bad.error.code).toBe('invalid_input');
    }
  });

  it('listAttempts reports a corrupted summary row', async () => {
    const { repo, raw, session, nextId } = await setup();
    repo.saveSession(session, { id: nextId(), now: NOW });
    raw.run(`UPDATE attempts SET started_at = -5`);
    const listed = repo.listAttempts('fake', { limit: 5 });
    expect(listed.ok ? 'ok' : listed.error.code).toBe('invalid_stored_data');
  });
});
