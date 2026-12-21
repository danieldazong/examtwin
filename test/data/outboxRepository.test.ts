import { describe, expect, it } from '@jest/globals';

import {
  attemptDedupeKey,
  attemptSnapshotEvent,
  backoffMs,
  createOutboxRepository,
  OUTBOX_MAX_ATTEMPTS,
  type AttemptSnapshotEvent,
} from '@/data/repositories/outboxRepository';
import { selectAnswer, startSession } from '@/engine';

import { fakeExamConfig } from '../fixtures/fakeExam.config';
import { buildValidForm, sessionOf, STEM_MARKER } from '../helpers/examBuilders';
import { NOW, sequentialUuids } from './fixtures';
import { createTestDatabase, rows } from './testDb';

const ATTEMPT = '11111111-1111-4111-8111-111111111111';
const OTHER_ATTEMPT = '22222222-2222-4222-8222-222222222222';
const SECOND = 1_000;
const MINUTE = 60 * SECOND;

function snapshot(attemptId = ATTEMPT, answeredAt: number | null = null): AttemptSnapshotEvent {
  return {
    eventType: 'attempt.snapshot',
    eventVersion: 1,
    attemptId,
    examId: 'fake',
    formId: 'FAKE-FORM-1',
    status: 'in_progress',
    startedAt: NOW,
    endsAt: NOW + 90 * MINUTE,
    submittedAt: null,
    abandonedAt: null,
    scorePct: null,
    answers: [
      { position: 1, questionId: 'FAKE-SYN-0001', selectedIndex: 2, flagged: false, answeredAt },
      {
        position: 2,
        questionId: 'FAKE-SYN-0002',
        selectedIndex: null,
        flagged: true,
        answeredAt: null,
      },
    ],
  };
}

async function setup() {
  const test = await createTestDatabase();
  const repo = createOutboxRepository({ db: test.db });
  const nextId = sequentialUuids();
  function enqueue(event: unknown, at = NOW, dedupeKey: string | null = attemptDedupeKey(ATTEMPT)) {
    return repo.enqueue(event, { dedupeKey, now: at, id: nextId() });
  }
  function stored() {
    return rows(test.raw, 'SELECT * FROM outbox ORDER BY created_at, id');
  }
  return { ...test, repo, nextId, enqueue, stored };
}

describe('outbox repository', () => {
  describe('enqueue', () => {
    it('writes a validated event as a pending row', async () => {
      const { enqueue, stored } = await setup();
      const result = enqueue(snapshot());
      expect(result).toEqual({
        ok: true,
        id: '00000000-0000-4000-8000-000000000001',
        coalesced: false,
      });
      expect(stored()).toEqual([
        {
          id: '00000000-0000-4000-8000-000000000001',
          entity: 'attempt',
          operation: 'snapshot',
          payload_json: JSON.stringify(snapshot()),
          created_at: NOW,
          attempt_count: 0,
          last_error: null,
          status: 'pending',
          dedupe_key: `attempt:${ATTEMPT}`,
          next_attempt_at: null,
          sent_at: null,
          revision: 1,
          failed_rounds: 0,
          failed_version: null,
        },
      ]);
    });

    it.each([
      ['an unknown event type', { ...snapshot(), eventType: 'attempt.deleted' }],
      ['another event version', { ...snapshot(), eventVersion: 2 }],
      ['an extra field (such as question text)', { ...snapshot(), stem: STEM_MARKER }],
      [
        'question text inside an answer',
        { ...snapshot(), answers: [{ ...snapshot().answers[0]!, stem: STEM_MARKER }] },
      ],
      ['a non-UUID attempt id', { ...snapshot(), attemptId: 'not-a-uuid' }],
      ['a score above 100%', { ...snapshot(), scorePct: 1001 }],
      ['a negative time', { ...snapshot(), startedAt: -1 }],
      ['a non-object', 'attempt.snapshot'],
    ])('rejects %s and writes nothing', async (_label, event) => {
      const { enqueue, stored } = await setup();
      const result = enqueue(event);
      expect(result.ok ? 'ok' : result.error.code).toBe('invalid_event');
      expect(stored()).toEqual([]);
      if (!result.ok) expect(JSON.stringify(result.error)).not.toContain(STEM_MARKER);
    });

    it.each([
      ['a bad dedupe key', { dedupeKey: 'no spaces allowed', now: NOW, id: ATTEMPT }],
      ['a bad id', { dedupeKey: null, now: NOW, id: 'x' }],
      ['a bad time', { dedupeKey: null, now: 1.5, id: ATTEMPT }],
    ])('rejects %s', async (_label, options) => {
      const { repo, stored } = await setup();
      const result = repo.enqueue(snapshot(), options);
      expect(result.ok ? 'ok' : result.error.code).toBe('invalid_input');
      expect(stored()).toEqual([]);
    });

    it('coalesces into the pending row with the same key, replacing its payload', async () => {
      const { enqueue, stored } = await setup();
      const first = enqueue(snapshot(ATTEMPT, null), NOW);
      const second = enqueue(snapshot(ATTEMPT, NOW + 5 * SECOND), NOW + 5 * SECOND);
      expect(second).toEqual({ ok: true, id: first.ok ? first.id : '', coalesced: true });
      const all = stored();
      expect(all).toHaveLength(1);
      expect(all[0]!.payload_json).toBe(JSON.stringify(snapshot(ATTEMPT, NOW + 5 * SECOND)));
      // The row keeps its place in the queue.
      expect(all[0]!.created_at).toBe(NOW);
    });

    it('keeps rows with different keys, or no key, apart', async () => {
      const { enqueue, stored } = await setup();
      enqueue(snapshot(ATTEMPT));
      enqueue(snapshot(OTHER_ATTEMPT), NOW, attemptDedupeKey(OTHER_ATTEMPT));
      enqueue(snapshot(ATTEMPT), NOW, null);
      enqueue(snapshot(ATTEMPT), NOW, null);
      expect(stored()).toHaveLength(4);
    });

    it('never coalesces into a sent row', async () => {
      const { repo, enqueue, stored } = await setup();
      const first = enqueue(snapshot(ATTEMPT, null));
      expect(first.ok && repo.markSent([{ id: first.id, revision: 1 }], NOW + SECOND).ok).toBe(
        true,
      );
      const second = enqueue(snapshot(ATTEMPT, NOW + 2 * SECOND), NOW + 2 * SECOND);
      expect(second.ok && second.coalesced).toBe(false);
      const all = stored();
      expect(all.map((r) => r.status)).toEqual(['sent', 'pending']);
      expect(all[0]!.payload_json).toBe(JSON.stringify(snapshot(ATTEMPT, null)));
    });

    it('never coalesces into a failed row', async () => {
      const { repo, enqueue, stored } = await setup();
      const first = enqueue(snapshot());
      if (!first.ok) throw new Error('enqueue failed');
      for (let i = 0; i < OUTBOX_MAX_ATTEMPTS; i += 1)
        repo.markFailed(first.id, 'network_error', NOW);
      expect(enqueue(snapshot()).ok).toBe(true);
      expect(stored().map((r) => r.status)).toEqual(['failed', 'pending']);
    });
  });

  describe('attemptSnapshotEvent', () => {
    it('copies ids, positions, indexes and times only, and validates', async () => {
      const { form, questionsById } = buildValidForm(fakeExamConfig);
      let session = sessionOf(
        startSession({ form, examConfig: fakeExamConfig, questionsById, now: NOW }),
      );
      session = sessionOf(selectAnswer(session, 2, 3, NOW + SECOND));
      const event = attemptSnapshotEvent(ATTEMPT, session, null);
      expect(event.answers[1]).toEqual({
        position: 2,
        questionId: session.items[1]!.questionId,
        selectedIndex: 3,
        flagged: false,
        answeredAt: NOW + SECOND,
      });
      expect(JSON.stringify(event)).not.toContain(STEM_MARKER);
      expect(JSON.stringify(event)).not.toContain(session.items[0]!.options[0]!);
      const { enqueue } = await setup();
      expect(enqueue(event).ok).toBe(true);
    });
  });

  describe('listDue', () => {
    it('returns due pending rows oldest first, honouring next_attempt_at', async () => {
      const { repo, enqueue } = await setup();
      const a = enqueue(snapshot(ATTEMPT), NOW + 2 * SECOND, null);
      const b = enqueue(snapshot(ATTEMPT), NOW, null);
      const c = enqueue(snapshot(ATTEMPT), NOW + SECOND, null);
      if (!a.ok || !b.ok || !c.ok) throw new Error('enqueue failed');
      // b fails once: not due until 30 s later.
      expect(repo.markFailed(b.id, 'network_error', NOW + 3 * SECOND).ok).toBe(true);
      const ids = (at: number) => {
        const due = repo.listDue(at, 10);
        return due.ok ? due.events.map((e) => e.id) : [];
      };
      expect(ids(NOW + 3 * SECOND)).toEqual([c.id, a.id]);
      expect(ids(NOW + 33 * SECOND - 1)).toEqual([c.id, a.id]);
      expect(ids(NOW + 33 * SECOND)).toEqual([b.id, c.id, a.id]);
    });

    it('returns validated events and respects the limit', async () => {
      const { repo, enqueue } = await setup();
      enqueue(snapshot(ATTEMPT), NOW, null);
      enqueue(snapshot(OTHER_ATTEMPT), NOW + 1, null);
      const due = repo.listDue(NOW, 1);
      expect(due.ok && due.events).toEqual([
        {
          id: '00000000-0000-4000-8000-000000000001',
          event: snapshot(ATTEMPT),
          dedupeKey: null,
          createdAt: NOW,
          attemptCount: 0,
        },
      ]);
    });

    it('leaves out sent and failed rows', async () => {
      const { repo, enqueue } = await setup();
      const sent = enqueue(snapshot(), NOW, null);
      const failed = enqueue(snapshot(), NOW, null);
      if (!sent.ok || !failed.ok) throw new Error('enqueue failed');
      repo.markSent([{ id: sent.id, revision: 1 }], NOW);
      for (let i = 0; i < OUTBOX_MAX_ATTEMPTS; i += 1)
        repo.markFailed(failed.id, 'network_error', NOW);
      const due = repo.listDue(NOW + 24 * 60 * MINUTE, 10);
      expect(due.ok && due.events).toEqual([]);
    });

    it('re-validates stored payloads and reports tampered rows separately', async () => {
      const { repo, enqueue, raw } = await setup();
      const good = enqueue(snapshot(ATTEMPT), NOW, null);
      const bad = enqueue(snapshot(ATTEMPT), NOW + 1, null);
      const broken = enqueue(snapshot(ATTEMPT), NOW + 2, null);
      if (!good.ok || !bad.ok || !broken.ok) throw new Error('enqueue failed');
      const tampered = JSON.stringify({ ...snapshot(), stem: STEM_MARKER });
      raw.run('UPDATE outbox SET payload_json = ? WHERE id = ?', [tampered, bad.id]);
      raw.run('UPDATE outbox SET payload_json = ? WHERE id = ?', ['{not json', broken.id]);
      const due = repo.listDue(NOW + 10, 10);
      expect(due.ok && due.events.map((e) => e.id)).toEqual([good.id]);
      expect(due.ok && due.invalid.map((r) => r.id)).toEqual([bad.id, broken.id]);
      expect(JSON.stringify(due)).not.toContain(STEM_MARKER);
    });

    it.each([0, 101, 1.5])('rejects a limit of %s', async (limit) => {
      const { repo } = await setup();
      const due = repo.listDue(NOW, limit);
      expect(due.ok ? 'ok' : due.error.code).toBe('invalid_input');
    });
  });

  describe('markSent', () => {
    it('marks pending rows sent with the time, and ignores unknown ids', async () => {
      const { repo, enqueue, stored } = await setup();
      const a = enqueue(snapshot(), NOW, null);
      if (!a.ok) throw new Error('enqueue failed');
      expect(
        repo.markSent(
          [
            { id: a.id, revision: 1 },
            { id: OTHER_ATTEMPT, revision: 1 },
          ],
          NOW + SECOND,
        ),
      ).toEqual({ ok: true });
      expect(stored()[0]).toMatchObject({ status: 'sent', sent_at: NOW + SECOND });
    });

    it('does not revive a failed row', async () => {
      const { repo, enqueue, stored } = await setup();
      const a = enqueue(snapshot(), NOW, null);
      if (!a.ok) throw new Error('enqueue failed');
      for (let i = 0; i < OUTBOX_MAX_ATTEMPTS; i += 1) repo.markFailed(a.id, 'network_error', NOW);
      repo.markSent([{ id: a.id, revision: 1 }], NOW);
      expect(stored()[0]).toMatchObject({ status: 'failed', sent_at: null });
    });

    it('rejects ids that are not UUIDs', async () => {
      const { repo } = await setup();
      const result = repo.markSent([{ id: 'nope', revision: 1 }], NOW);
      expect(result.ok ? 'ok' : result.error.code).toBe('invalid_input');
    });
  });

  describe('markFailed and backoff', () => {
    it('follows the exact backoff schedule, capped at 30 minutes', () => {
      expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 50].map(backoffMs)).toEqual([
        30 * SECOND,
        1 * MINUTE,
        2 * MINUTE,
        4 * MINUTE,
        8 * MINUTE,
        16 * MINUTE,
        30 * MINUTE,
        30 * MINUTE,
        30 * MINUTE,
        30 * MINUTE,
        30 * MINUTE,
      ]);
    });

    it('counts each failure, schedules the retry, and fails the row after 10 attempts', async () => {
      const { repo, enqueue, stored } = await setup();
      const a = enqueue(snapshot(), NOW, null);
      if (!a.ok) throw new Error('enqueue failed');
      const results = [];
      for (let i = 1; i <= OUTBOX_MAX_ATTEMPTS; i += 1) {
        results.push(repo.markFailed(a.id, 'network_error', NOW + i));
      }
      expect(results.slice(0, 9).map((r) => (r.ok ? r.nextAttemptAt : -1))).toEqual(
        [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => NOW + n + backoffMs(n)),
      );
      expect(results.map((r) => (r.ok ? r.status : 'error'))).toEqual([
        ...Array<string>(9).fill('pending'),
        'failed',
      ]);
      expect(stored()[0]).toMatchObject({
        status: 'failed',
        attempt_count: 10,
        last_error: 'network_error',
        next_attempt_at: null,
      });
      const after = repo.markFailed(a.id, 'network_error', NOW);
      expect(after.ok ? 'ok' : after.error.code).toBe('not_found');
    });

    it.each(['Network Error: socket closed', 'x'.repeat(65), ''])(
      'refuses an unsafe error code (%s)',
      async (code) => {
        const { repo, enqueue, stored } = await setup();
        const a = enqueue(snapshot(), NOW, null);
        if (!a.ok) throw new Error('enqueue failed');
        const result = repo.markFailed(a.id, code, NOW);
        expect(result.ok ? 'ok' : result.error.code).toBe('invalid_input');
        expect(stored()[0]).toMatchObject({ attempt_count: 0, last_error: null });
      },
    );

    it('reports an unknown row', async () => {
      const { repo } = await setup();
      const result = repo.markFailed(ATTEMPT, 'network_error', NOW);
      expect(result.ok ? 'ok' : result.error.code).toBe('not_found');
    });
  });

  describe('the revision guard (PROMPT 021)', () => {
    it('goes up with every coalesced payload, and earlier failures are forgotten', async () => {
      const { repo, enqueue, stored } = await setup();
      const first = enqueue(snapshot());
      if (!first.ok) throw new Error('enqueue failed');
      repo.markFailed(first.id, 'network_error', NOW);
      enqueue(snapshot(ATTEMPT, NOW + SECOND), NOW + SECOND);
      expect(stored()).toHaveLength(1);
      expect(stored()[0]).toMatchObject({
        revision: 2,
        attempt_count: 0,
        next_attempt_at: null,
        last_error: null,
      });
      enqueue(snapshot(ATTEMPT, NOW + 2 * SECOND), NOW + 2 * SECOND);
      expect(stored()[0]!.revision).toBe(3);
    });

    it('markSent leaves an event that changed after it was read, and marks the others', async () => {
      const { repo, enqueue, stored } = await setup();
      const changed = enqueue(snapshot());
      const other = enqueue(snapshot(OTHER_ATTEMPT), NOW + 1, attemptDedupeKey(OTHER_ATTEMPT));
      if (!changed.ok || !other.ok) throw new Error('enqueue failed');
      const read = [
        { id: changed.id, revision: 1 },
        { id: other.id, revision: 1 },
      ];
      enqueue(snapshot(ATTEMPT, NOW + SECOND), NOW + SECOND);
      expect(read.map(repo.isUnchanged)).toEqual([false, true]);
      expect(repo.markSent(read, NOW + 2 * SECOND)).toEqual({ ok: true });
      expect(stored().map((r) => r.status)).toEqual(['pending', 'sent']);
      expect(repo.markSent([{ id: changed.id, revision: 2 }], NOW + 3 * SECOND).ok).toBe(true);
      expect(stored().map((r) => r.status)).toEqual(['sent', 'sent']);
      // A sent row is not "unchanged and waiting" any more.
      expect(repo.isUnchanged({ id: changed.id, revision: 2 })).toBe(false);
    });

    it('markFailed with a revision does not count a refusal of an older payload', async () => {
      const { repo, enqueue, stored } = await setup();
      const event = enqueue(snapshot());
      if (!event.ok) throw new Error('enqueue failed');
      enqueue(snapshot(ATTEMPT, NOW + SECOND));
      const old = repo.markFailed(event.id, 'code_23514', NOW, { revision: 1 });
      expect(old.ok ? 'ok' : old.error.code).toBe('not_found');
      expect(stored()[0]!.attempt_count).toBe(0);
    });

    it('markFailed gives up after the given number of tries', async () => {
      const { repo, enqueue } = await setup();
      const event = enqueue(snapshot());
      if (!event.ok) throw new Error('enqueue failed');
      const results = [1, 2, 3].map((n) =>
        repo.markFailed(event.id, 'code_23514', NOW + n, { maxAttempts: 3, revision: 1 }),
      );
      expect(results.map((r) => (r.ok ? [r.status, r.nextAttemptAt] : null))).toEqual([
        ['pending', NOW + 1 + 30 * SECOND],
        ['pending', NOW + 2 + MINUTE],
        ['failed', null],
      ]);
    });
  });

  describe('rounds of tries for failed events (PROMPT 021.1, D69)', () => {
    /** One round of three refusals, starting at `at`. */
    const failRound = (
      repo: Awaited<ReturnType<typeof setup>>['repo'],
      id: string,
      at: number,
      appVersion = '1.0.0',
    ) => {
      for (let i = 0; i < 3; i += 1) {
        repo.markFailed(id, 'code_23514', at, { maxAttempts: 3, appVersion });
      }
    };

    it('plans the next round a day later, seven times, then only "all" gives a new one', async () => {
      const { repo, enqueue, stored } = await setup();
      const event = enqueue(snapshot());
      if (!event.ok) throw new Error('enqueue failed');
      let now = NOW;
      for (let round = 1; round <= 7; round += 1) {
        failRound(repo, event.id, now);
        expect(stored()[0]).toMatchObject({
          status: 'failed',
          failed_rounds: round,
          failed_version: '1.0.0',
          next_attempt_at: round < 7 ? now + 24 * 60 * MINUTE : null,
        });
        expect(repo.reviveFailed('due', now + 24 * 60 * MINUTE - 1, '1.0.0')).toEqual({
          ok: true,
          revived: 0,
        });
        now += 24 * 60 * MINUTE;
        expect(repo.reviveFailed('due', now, '1.0.0')).toEqual({
          ok: true,
          revived: round < 7 ? 1 : 0,
        });
      }
      // Kept, and not even a new app version tries it again by itself.
      expect(repo.reviveFailed('due', now, '2.0.0')).toEqual({ ok: true, revived: 0 });
      expect(repo.reviveFailed('all', now, '1.0.0')).toEqual({ ok: true, revived: 1 });
      expect(stored()[0]).toMatchObject({
        status: 'pending',
        attempt_count: 0,
        failed_rounds: 0,
        next_attempt_at: null,
        payload_json: JSON.stringify(snapshot()),
      });
    });

    it('another app version, or a clock that was set back, does not wait for the day', async () => {
      const { repo, enqueue } = await setup();
      const event = enqueue(snapshot());
      if (!event.ok) throw new Error('enqueue failed');
      failRound(repo, event.id, NOW);
      expect(repo.reviveFailed('due', NOW + SECOND, '1.0.1')).toEqual({ ok: true, revived: 1 });
      failRound(repo, event.id, NOW, '1.0.1');
      expect(repo.reviveFailed('due', NOW - 1, '1.0.1')).toEqual({ ok: true, revived: 1 });
    });

    it('a failed event that a newer one replaced is not sent again', async () => {
      const { repo, enqueue, stored } = await setup();
      const old = enqueue(snapshot());
      if (!old.ok) throw new Error('enqueue failed');
      failRound(repo, old.id, NOW);
      const newer = enqueue(snapshot(), NOW + SECOND);
      if (!newer.ok) throw new Error('enqueue failed');
      expect(newer.id).not.toBe(old.id);
      expect(repo.reviveFailed('all', NOW + MINUTE, '1.0.0')).toEqual({ ok: true, revived: 0 });
      expect(stored().map((r) => [r.id, r.status])).toEqual([[newer.id, 'pending']]);
    });

    it('lists failed events one by one, without their payload', async () => {
      const { repo, enqueue } = await setup();
      const event = enqueue(snapshot());
      if (!event.ok) throw new Error('enqueue failed');
      failRound(repo, event.id, NOW);
      expect(repo.failedChanges(10)).toEqual([
        {
          eventType: 'attempt.snapshot',
          code: 'code_23514',
          rounds: 1,
          nextRetryAt: NOW + 24 * 60 * MINUTE,
        },
      ]);
      expect(repo.failedChanges(0)).toEqual([]);
    });

    it('a waiting retry further away than any wait is due: the clock was set back', async () => {
      const { repo, enqueue } = await setup();
      const event = enqueue({ ...snapshot(), status: 'submitted', submittedAt: NOW });
      if (!event.ok) throw new Error('enqueue failed');
      const ahead = NOW + 10 * 24 * 60 * MINUTE;
      repo.markFailed(event.id, 'code_23514', ahead);
      const listed = repo.listSendable(NOW, 10);
      expect(listed.ok && listed.events.map((e) => e.id)).toEqual([event.id]);
      const early = repo.listSendable(ahead, 10);
      expect(early.ok && early.events).toEqual([]);
    });
  });

  describe('listSendable and counts (PROMPT 021)', () => {
    const finished = (attemptId: string, status: 'submitted' | 'abandoned') => ({
      ...snapshot(attemptId),
      status,
      submittedAt: status === 'submitted' ? NOW : null,
      abandonedAt: status === 'abandoned' ? NOW : null,
    });

    it('leaves out simulations in progress, also when they fill the first batch', async () => {
      const { repo, enqueue } = await setup();
      for (let i = 0; i < 3; i += 1) enqueue(snapshot(), NOW + i, null);
      const done = enqueue(finished(OTHER_ATTEMPT, 'submitted'), NOW + 10, null);
      const left = enqueue(finished(ATTEMPT, 'abandoned'), NOW + 11, null);
      if (!done.ok || !left.ok) throw new Error('enqueue failed');
      const sendable = repo.listSendable(NOW + 20, 2);
      expect(sendable.ok && sendable.events.map((e) => [e.id, e.revision])).toEqual([
        [done.id, 1],
        [left.id, 1],
      ]);
      expect(repo.counts()).toEqual({
        pending: 2,
        sent: 0,
        failed: 0,
        lastSentAt: null,
        nextAttemptAt: null,
      });
    });

    it('returns a payload that is not JSON as invalid, never as an event', async () => {
      const { repo, enqueue, raw } = await setup();
      const broken = enqueue(snapshot(), NOW, null);
      if (!broken.ok) throw new Error('enqueue failed');
      raw.run(`UPDATE outbox SET payload_json = '{not json'`);
      expect(repo.listSendable(NOW, 50)).toEqual({
        ok: true,
        events: [],
        invalid: [{ id: broken.id, revision: 1 }],
      });
      expect(repo.counts().pending).toBe(1);
    });

    it.each([0, 101])('rejects a limit of %s', async (limit) => {
      const { repo } = await setup();
      const result = repo.listSendable(NOW, limit);
      expect(result.ok ? 'ok' : result.error.code).toBe('invalid_input');
    });

    it('counts, the last send, the next retry, and the failures by type and code', async () => {
      const { repo, enqueue } = await setup();
      const add = (answerId: string) =>
        enqueue(
          {
            eventType: 'practice.answer',
            eventVersion: 1,
            answerId,
            examId: 'fake',
            questionId: 'FAKE-SYN-0001',
            selectedIndex: 0,
            isCorrect: true,
            answeredAt: NOW,
            source: 'practice',
          },
          NOW,
          null,
        );
      const made = [add(ATTEMPT), add(ATTEMPT), add(ATTEMPT), add(ATTEMPT), add(ATTEMPT)];
      const [a, b, c, d] = made.map((r) => (r.ok ? r.id : ''));
      repo.markSent([{ id: a!, revision: 1 }], NOW + SECOND);
      repo.markSent([{ id: b!, revision: 1 }], NOW + 2 * SECOND);
      repo.markFailed(c!, 'code_23514', NOW, { maxAttempts: 1 });
      repo.markFailed(d!, 'code_42501', NOW);
      expect(repo.counts()).toEqual({
        pending: 2,
        sent: 2,
        failed: 1,
        lastSentAt: NOW + 2 * SECOND,
        nextAttemptAt: NOW + 30 * SECOND,
      });
      expect(repo.failures()).toEqual([
        { eventType: 'practice.answer', code: 'code_23514', count: 1 },
      ]);
    });

    it('knows when a personal card was removed', async () => {
      const { repo, enqueue } = await setup();
      enqueue(
        {
          eventType: 'personal_card.remove',
          eventVersion: 1,
          cardId: ATTEMPT,
          examId: 'fake',
          removedAt: NOW + 5,
        },
        NOW,
        null,
      );
      expect(repo.cardRemovedAt(ATTEMPT)).toBe(NOW + 5);
      expect(repo.cardRemovedAt(OTHER_ATTEMPT)).toBeNull();
    });
  });

  describe('purgeSent', () => {
    it('deletes only sent rows sent before the cut-off', async () => {
      const { repo, enqueue, stored, raw } = await setup();
      const old = enqueue(snapshot(), NOW, null);
      const recent = enqueue(snapshot(), NOW, null);
      const pending = enqueue(snapshot(), NOW, null);
      const legacy = enqueue(snapshot(), NOW - MINUTE, null);
      if (!old.ok || !recent.ok || !pending.ok || !legacy.ok) throw new Error('enqueue failed');
      repo.markSent([{ id: old.id, revision: 1 }], NOW + SECOND);
      repo.markSent([{ id: recent.id, revision: 1 }], NOW + 10 * SECOND);
      // A row sent before migration 0001 has no sent_at; its creation time is used.
      raw.run(`UPDATE outbox SET status = 'sent', sent_at = NULL WHERE id = ?`, [legacy.id]);
      expect(repo.purgeSent(NOW + 5 * SECOND)).toEqual({ ok: true, deleted: 2 });
      expect(
        stored()
          .map((r) => r.id)
          .sort(),
      ).toEqual([pending.id, recent.id].sort());
      expect(repo.purgeSent(NOW + 5 * SECOND)).toEqual({ ok: true, deleted: 0 });
    });

    it('keeps the removal of a card while an "add" of the same card is still here', async () => {
      const { repo, enqueue, raw } = await setup();
      const card = (cardId: string, eventType: 'personal_card.add' | 'personal_card.remove') => {
        const more =
          eventType === 'personal_card.add'
            ? { questionId: 'FAKE-SYN-0001', createdAt: NOW }
            : { removedAt: NOW + 5 };
        const made = enqueue(
          { eventType, eventVersion: 1, cardId, examId: 'fake', ...more },
          NOW,
          null,
        );
        if (!made.ok) throw new Error(made.error.code);
        return made.id;
      };
      const failedAdd = card(ATTEMPT, 'personal_card.add');
      const itsRemoval = card(ATTEMPT, 'personal_card.remove');
      const otherRemoval = card(OTHER_ATTEMPT, 'personal_card.remove');
      raw.run(`UPDATE outbox SET status = 'failed' WHERE id = ?`, [failedAdd]);
      repo.markSent(
        [itsRemoval, otherRemoval].map((id) => ({ id, revision: 1 })),
        NOW,
      );
      expect(repo.purgeSent(NOW + MINUTE)).toEqual({ ok: true, deleted: 1 });
      expect(repo.cardRemovedAt(ATTEMPT)).toBe(NOW + 5);
      expect(repo.cardRemovedAt(OTHER_ATTEMPT)).toBeNull();
      // Once the "add" was sent too, both may go.
      raw.run(`UPDATE outbox SET status = 'sent', sent_at = ${NOW} WHERE id = ?`, [failedAdd]);
      expect(repo.purgeSent(NOW + MINUTE)).toEqual({ ok: true, deleted: 2 });
    });

    it('rejects a bad cut-off', async () => {
      const { repo } = await setup();
      const result = repo.purgeSent(-5);
      expect(result.ok ? 'ok' : result.error.code).toBe('invalid_input');
    });
  });
});
