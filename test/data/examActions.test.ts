import { describe, expect, it } from '@jest/globals';

import type { ExamConfig } from '@/config/schemas/examConfig';
import {
  createExamSessionService,
  MAX_ACTIONS_PER_SAVE,
  type ExamAction,
} from '@/data/services/examSessionService';

import {
  contentRepo,
  EXAM_CONFIGS,
  fakeBank,
  getExamConfig,
  NOW,
  sequentialUuids,
} from './fixtures';
import { createTestDatabase, rows } from './testDb';

/*
 * The question screen's save path (D37): openSimulation and applyActions. Every batch is one
 * transaction; a navigation alone writes only the position column (no outbox event).
 */

const MINUTE = 60_000;
type Raw = Parameters<typeof rows>[0];

async function setup() {
  const test = await createTestDatabase();
  const bank = fakeBank();
  expect(contentRepo(test.db).replaceExamContent('fake', bank, 1, 'free').ok).toBe(true);
  const clock = { now: NOW };
  const service = createExamSessionService({
    db: test.db,
    clock: () => clock.now,
    newId: sequentialUuids(),
    getExamConfig,
  });
  const started = service.startSimulation('fake', 1);
  if (!started.ok) throw new Error('start failed');
  return { ...test, bank, clock, service, attemptId: started.attemptId, session: started.session };
}

const attempt = (raw: Raw, id: string) =>
  rows(
    raw,
    'SELECT status, current_position, updated_at, session_json FROM attempts WHERE id = ?',
    [id],
  )[0]!;
const outbox = (raw: Raw) =>
  rows(raw, 'SELECT dedupe_key, payload_json, status FROM outbox ORDER BY created_at, id');

function breakWrites(raw: Raw) {
  raw.run(
    `CREATE TRIGGER outbox_no_update BEFORE UPDATE ON outbox BEGIN SELECT RAISE(ABORT, 'x'); END;`,
  );
  raw.run(
    `CREATE TRIGGER outbox_no_insert BEFORE INSERT ON outbox BEGIN SELECT RAISE(ABORT, 'x'); END;`,
  );
  raw.run(
    `CREATE TRIGGER attempts_no_update BEFORE UPDATE ON attempts BEGIN SELECT RAISE(ABORT, 'x'); END;`,
  );
}
function repairWrites(raw: Raw) {
  for (const name of ['outbox_no_update', 'outbox_no_insert', 'attempts_no_update'])
    raw.run(`DROP TRIGGER ${name}`);
}

describe('openSimulation', () => {
  it('opens on question 1 with the stems only (no answers, explanations or unscored marks)', async () => {
    const { service, attemptId, bank } = await setup();
    const opened = service.openSimulation(attemptId);
    if (!opened.ok) throw new Error(opened.error.code);
    expect(opened.currentPosition).toBe(1);
    const byId = new Map(bank.questions.map((q) => [q.id, q] as const));
    for (const item of opened.session.items) {
      expect(opened.stems[item.questionId]).toBe(byId.get(item.questionId)!.stem);
    }
    const text = JSON.stringify({ stems: opened.stems });
    for (const question of bank.questions) {
      expect(text).not.toContain(question.explanation);
    }
    expect(Object.keys(opened)).toEqual(['ok', 'attemptId', 'session', 'currentPosition', 'stems']);
  });

  it('reopens on the question recorded last', async () => {
    const { service, attemptId } = await setup();
    expect(service.applyActions(attemptId, [{ type: 'goto', position: 7 }]).ok).toBe(true);
    const opened = service.openSimulation(attemptId);
    expect(opened.ok && opened.currentPosition).toBe(7);
  });

  it('submits an attempt whose time ran out while it was closed', async () => {
    const { service, raw, clock, attemptId, session } = await setup();
    clock.now = session.endsAt + MINUTE;
    const opened = service.openSimulation(attemptId);
    expect(opened.ok ? 'ok' : opened.error.code).toBe('time_expired_submitted');
    expect(attempt(raw, attemptId).status).toBe('expired_submitted');
    // Opening it again returns the finished attempt; it is never submitted twice.
    const again = service.openSimulation(attemptId);
    expect(again.ok && again.session.status).toBe('expired_submitted');
    expect(outbox(raw)).toHaveLength(1);
  });

  it('refuses an unknown or malformed attempt id', async () => {
    const { service } = await setup();
    const unknown = service.openSimulation('00000000-0000-4000-8000-0000000000ff');
    expect(unknown.ok ? 'ok' : unknown.error.code).toBe('not_found');
    const malformed = service.openSimulation('nope');
    expect(malformed.ok ? 'ok' : malformed.error.code).toBe('invalid_input');
  });
});

describe('applyActions', () => {
  it('applies a batch in order, saving the session, one coalesced snapshot and the position', async () => {
    const { service, raw, clock, attemptId } = await setup();
    clock.now = NOW + MINUTE;
    const actions: ExamAction[] = [
      { type: 'select', position: 1, optionIndex: 2 },
      { type: 'flag', position: 1, flagged: true },
      { type: 'goto', position: 2 },
      { type: 'select', position: 2, optionIndex: 0 },
      { type: 'clear', position: 2 },
      { type: 'goto', position: 3 },
    ];
    const saved = service.applyActions(attemptId, actions);
    if (!saved.ok) throw new Error(saved.error.code);
    expect(saved.currentPosition).toBe(3);
    expect(saved.session.answers.slice(0, 2)).toEqual([
      { selectedIndex: 2, flagged: true, answeredAt: NOW + MINUTE },
      { selectedIndex: null, flagged: false, answeredAt: null },
    ]);
    expect(attempt(raw, attemptId)).toMatchObject({
      current_position: 3,
      updated_at: NOW + MINUTE,
    });
    expect(JSON.parse(String(attempt(raw, attemptId).session_json))).toEqual(saved.session);
    // The start's snapshot and this one coalesce into one pending event (D23).
    expect(outbox(raw)).toHaveLength(1);
  });

  it('writes only the position when the session does not change (no outbox event)', async () => {
    const { service, raw, clock, attemptId } = await setup();
    const before = { row: attempt(raw, attemptId), queued: outbox(raw) };
    clock.now = NOW + MINUTE;
    expect(service.applyActions(attemptId, [{ type: 'goto', position: 5 }]).ok).toBe(true);
    expect(attempt(raw, attemptId)).toEqual({ ...before.row, current_position: 5 });
    expect(outbox(raw)).toEqual(before.queued);
  });

  it('sets a flag to the wanted state, so a retried batch never flips it back', async () => {
    const { service, attemptId } = await setup();
    const flag: ExamAction = { type: 'flag', position: 4, flagged: true };
    const once = service.applyActions(attemptId, [flag]);
    const twice = service.applyActions(attemptId, [flag, flag]);
    expect(once.ok && once.session.answers[3]!.flagged).toBe(true);
    expect(twice.ok && twice.session.answers[3]!.flagged).toBe(true);
  });

  it('writes nothing when any action in the batch is invalid', async () => {
    const { service, raw, attemptId } = await setup();
    const before = { row: attempt(raw, attemptId), queued: outbox(raw) };
    const examConfig = EXAM_CONFIGS.fake as ExamConfig;
    for (const bad of [
      [
        { type: 'select', position: 1, optionIndex: 0 },
        { type: 'goto', position: 0 },
      ],
      [{ type: 'select', position: 1, optionIndex: examConfig.optionsPerQuestion }],
      [{ type: 'goto', position: examConfig.totalQuestions + 1 }],
      [{ type: 'goto', position: 1.5 }],
    ] as ExamAction[][]) {
      const result = service.applyActions(attemptId, bad);
      expect(result.ok ? 'ok' : result.error.code).toBe('invalid_input');
    }
    expect(attempt(raw, attemptId)).toEqual(before.row);
    expect(outbox(raw)).toEqual(before.queued);
  });

  it('refuses an empty or oversized batch', async () => {
    const { service, attemptId } = await setup();
    const empty = service.applyActions(attemptId, []);
    expect(empty.ok ? 'ok' : empty.error.code).toBe('invalid_input');
    const huge = Array.from({ length: MAX_ACTIONS_PER_SAVE + 1 }, () => ({
      type: 'goto' as const,
      position: 1,
    }));
    const tooMany = service.applyActions(attemptId, huge);
    expect(tooMany.ok ? 'ok' : tooMany.error.code).toBe('invalid_input');
  });

  it('writes nothing when a save fails, and the same batch succeeds when retried', async () => {
    const { service, raw, clock, attemptId } = await setup();
    const before = attempt(raw, attemptId);
    breakWrites(raw);
    clock.now = NOW + MINUTE;
    const pending: ExamAction[] = [
      { type: 'select', position: 1, optionIndex: 1 },
      { type: 'goto', position: 2 },
    ];
    const failed = service.applyActions(attemptId, pending);
    expect(failed.ok ? 'ok' : failed.error.code).toBe('storage_error');
    expect(attempt(raw, attemptId)).toEqual(before);

    repairWrites(raw);
    clock.now = NOW + 2 * MINUTE;
    const retried = service.applyActions(attemptId, [
      ...pending,
      { type: 'flag', position: 2, flagged: true },
    ]);
    if (!retried.ok) throw new Error(retried.error.code);
    expect(retried.session.answers[0]!.selectedIndex).toBe(1);
    expect(retried.session.answers[1]!.flagged).toBe(true);
    expect(attempt(raw, attemptId).current_position).toBe(2);
  });

  it('submits instead when the time is up, and refuses a finished attempt', async () => {
    const { service, raw, clock, attemptId, session } = await setup();
    clock.now = session.endsAt;
    const late = service.applyActions(attemptId, [{ type: 'select', position: 1, optionIndex: 0 }]);
    expect(late.ok ? 'ok' : late.error.code).toBe('time_expired_submitted');
    expect(attempt(raw, attemptId).status).toBe('expired_submitted');
    const after = service.applyActions(attemptId, [{ type: 'goto', position: 2 }]);
    expect(after.ok ? 'ok' : after.error.code).toBe('not_in_progress');
  });
});
