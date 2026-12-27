import { afterEach, describe, expect, it, jest } from '@jest/globals';

import { DUPLICATE_CODE, REPORT_LIMIT_CODE, serverAnswer } from '@/data/backend/serverPort';
import { createOutboxRepository, OUTBOX_EVENT_VERSION } from '@/data/repositories/outboxRepository';
import { moveToNewAccount } from '@/data/repositories/userDataRepository';
import { REPORT_WINDOW_MS, REPORTS_PER_DAY } from '@/data/services/reportService';
import { questionReportRowOf } from '@/data/sync/serverRows';
import { MAX_REFUSALS, REPORT_LIMIT_WAIT_MS } from '@/data/sync/syncStore';

import { databaseError, FAKE_REPORT_LIMIT } from '../backend/fakeServer';
import { NOW } from './fixtures';
import { EXAM, MINUTE, SECOND, syncSetup, USER, type SyncPhone } from './syncSetup';

/*
 * PROMPT 024.2 (D82): "Report a problem". A report is an outbox event, sent by the sync like any other
 * change. Real data layer, account service and Supabase library; only the server is a fake, which keeps
 * the real table's rules (test/backend/fakeServer.ts; the rules themselves are tested in
 * supabase/tests/database/10_question_reports.test.sql).
 */

const EMAIL = 'dana@example.com';
const CODE = '123456';
const HOUR = 60 * MINUTE;

const phones: SyncPhone[] = [];
async function phone(options?: Parameters<typeof syncSetup>[0]) {
  const made = await syncSetup(options);
  phones.push(made);
  return made;
}
afterEach(() => {
  jest.restoreAllMocks();
  for (const made of phones.splice(0)) made.stop();
});

/** Answers one practice question and returns its id: a question that may be reported. */
function answered(p: SyncPhone, seed = 1): string {
  const set = p.data.practice.buildSet(EXAM, { kind: 'mixed' }, { size: 1, seed });
  if (!set.ok) throw new Error(set.error.code);
  const id = set.questions[0]!.id;
  expect(p.data.practice.checkAnswer(EXAM, id, 1, 'practice').ok).toBe(true);
  return id;
}

function report(p: SyncPhone, questionId: string, comment = 'The answer key says B.') {
  const sent = p.data.reports.send(EXAM, questionId, 'wrong_answer', comment);
  expect(sent).toEqual({ ok: true });
}

const reportRows = (p: SyncPhone) =>
  p.outbox().filter((row) => row.payload.eventType === 'question_report.add');

/** Reports the server already holds for a user, as if sent from another phone just now. */
function fillServer(p: SyncPhone, userId: string, count: number, at = p.clock()) {
  for (let n = 0; n < count; n += 1) {
    const id = `eeeeeeee-${String(n).padStart(4, '0')}-4000-8000-${userId.slice(0, 8)}0000`;
    p.server.reports.set(id, {
      id,
      user_id: userId,
      created_at: at,
      exam_id: EXAM,
      question_id: 'PTCE-Q-OTHER',
      reason: 'typo',
    });
  }
}

const ownReports = (p: SyncPhone, userId: string) =>
  [...p.server.reports.values()].filter((r) => r.user_id === userId);

const reportPosts = (p: SyncPhone) =>
  p.server.requests.filter(
    (r) => r.method === 'POST' && r.path.startsWith('/rest/v1/question_reports'),
  );

async function signedInWithEmail(p: SyncPhone) {
  await p.start();
  expect(await p.account.sendEmailCode(EMAIL)).toEqual({ ok: true });
  expect(await p.account.verifyEmailCode(EMAIL, CODE)).toEqual({ ok: true });
}

describe('the report event and the row sent (D82)', () => {
  it('holds the question, a reason, the comment and the version: never the option chosen', async () => {
    const p = await phone();
    const questionId = answered(p);
    report(p, questionId);
    const [row] = reportRows(p);
    const question = p.data.content.getQuestionsByIds([questionId]).questions[0]!;
    expect(row?.payload).toEqual({
      eventType: 'question_report.add',
      eventVersion: OUTBOX_EVENT_VERSION,
      reportId: expect.any(String),
      examId: EXAM,
      questionId,
      reason: 'wrong_answer',
      comment: 'The answer key says B.',
      contentVersion: String(question.version),
      createdAt: NOW,
    });
    expect(row).toMatchObject({
      entity: 'question_report',
      operation: 'insert',
      status: 'pending',
    });
  });

  it.each([
    ['the option chosen', { selectedIndex: 1 }],
    ['a user id', { userId: USER }],
    ['a comment of 501 characters', { comment: 'x'.repeat(501) }],
    ['an empty comment', { comment: '' }],
    ['a NUL in the comment', { comment: 'a\u0000b' }],
    ['an unknown reason', { reason: 'rude' }],
    ['a version that is not a short code', { contentVersion: 'version 3' }],
  ])('the outbox refuses an event with %s', async (_name, change) => {
    const p = await phone();
    const event = {
      eventType: 'question_report.add',
      eventVersion: OUTBOX_EVENT_VERSION,
      reportId: '0b000000-0000-4000-8000-000000000001',
      examId: EXAM,
      questionId: 'PTCE-Q001',
      reason: 'typo',
      comment: null,
      contentVersion: '1',
      createdAt: NOW,
    };
    const outbox = createOutboxRepository({ db: p.db });
    expect(outbox.enqueue(event, { now: NOW, id: '0c000000-0000-4000-8000-000000000001' }).ok).toBe(
      true,
    );
    const refused = outbox.enqueue(
      { ...event, ...change },
      { now: NOW, id: '0c000000-0000-4000-8000-000000000002' },
    );
    expect(refused).toMatchObject({ ok: false, error: { code: 'invalid_event' } });
  });

  it('the server row has the report’s own columns only: no user id and no time', () => {
    const event = {
      eventType: 'question_report.add',
      eventVersion: OUTBOX_EVENT_VERSION,
      reportId: '0b000000-0000-4000-8000-000000000001',
      examId: EXAM,
      questionId: 'PTCE-Q001',
      reason: 'other',
      comment: 'Line one\nline two',
      contentVersion: '2',
      createdAt: NOW,
    } as const;
    expect(questionReportRowOf(event)).toEqual({
      id: event.reportId,
      exam_id: EXAM,
      question_id: 'PTCE-Q001',
      reason: 'other',
      comment: 'Line one\nline two',
      content_version: '2',
    });
    expect(questionReportRowOf({ ...event, questionId: 'FAKE-Q001' })).toBeNull();
  });
});

describe('saving a report', () => {
  it('trims the comment; an empty one is no comment; 500 characters are kept, 501 are not', async () => {
    const p = await phone();
    const questionId = answered(p);
    for (const comment of ['  spaced out \n', '   ', 'é'.repeat(500), 'nul\u0000here']) {
      report(p, questionId, comment);
      p.setNow(p.clock() + SECOND);
    }
    expect(p.data.reports.send(EXAM, questionId, 'typo', 'x'.repeat(501))).toMatchObject({
      ok: false,
      error: { code: 'invalid_input' },
    });
    expect(reportRows(p).map((row) => row.payload.comment)).toEqual([
      'spaced out',
      null,
      'é'.repeat(500),
      'nulhere',
    ]);
  });

  it('refuses a question in the simulation in progress, one not on this phone and a bad reason', async () => {
    const p = await phone();
    const questionId = answered(p);
    expect(
      p.data.reports.send(EXAM, questionId, 'rude' as unknown as 'typo', 'a comment'),
    ).toMatchObject({ error: { code: 'invalid_input' } });
    expect(p.data.reports.canReport(EXAM, questionId)).toBe(true);
    const started = p.data.sessions.startSimulation(EXAM, 1);
    if (!started.ok) throw new Error(started.error.code);
    const eligible = p.data.practice.eligibleQuestions(EXAM);
    if (!eligible.ok) throw new Error(eligible.error.code);
    const running = [...eligible.excluded][0]!;
    expect(p.data.reports.canReport(EXAM, running)).toBe(false);
    expect(p.data.reports.send(EXAM, running, 'typo', '')).toMatchObject({
      error: { code: 'not_eligible' },
    });
    expect(p.data.reports.canReport(EXAM, 'PTCE-NOT-HERE')).toBe(false);
    expect(p.data.reports.send(EXAM, 'PTCE-NOT-HERE', 'typo', '')).toMatchObject({
      error: { code: 'not_eligible' },
    });
    expect(reportRows(p)).toEqual([]);
  });

  it(`keeps to ${REPORTS_PER_DAY} in any 24 hours on this phone, sent or not`, async () => {
    const p = await phone();
    const questionId = answered(p);
    for (let n = 0; n < REPORTS_PER_DAY; n += 1) {
      expect(p.data.reports.limitReached()).toBe(false);
      report(p, questionId, `report ${n}`);
      p.setNow(p.clock() + MINUTE);
    }
    expect(p.data.reports.limitReached()).toBe(true);
    expect(p.data.reports.send(EXAM, questionId, 'typo', '')).toMatchObject({
      ok: false,
      error: { code: 'limit_reached' },
    });
    expect(reportRows(p)).toHaveLength(REPORTS_PER_DAY);
    // The first one leaves the window 24 hours after it was made.
    p.setNow(NOW + REPORT_WINDOW_MS - 1);
    expect(p.data.reports.limitReached()).toBe(true);
    p.setNow(NOW + REPORT_WINDOW_MS + 1);
    expect(p.data.reports.limitReached()).toBe(false);
    report(p, questionId);
  });

  it('says when this question was last reported here, and only this question', async () => {
    const p = await phone();
    const first = answered(p, 1);
    const second = answered(p, 7);
    expect(first).not.toBe(second);
    expect(p.data.reports.reportedAt(EXAM, first)).toBeNull();
    report(p, first);
    p.setNow(NOW + MINUTE);
    report(p, first);
    expect(p.data.reports.reportedAt(EXAM, first)).toBe(NOW + MINUTE);
    expect(p.data.reports.reportedAt(EXAM, second)).toBeNull();
  });
});

describe('sending reports', () => {
  it('sends a report as this phone’s user, with no user id or time in the request', async () => {
    const p = await phone();
    const questionId = answered(p);
    report(p, questionId);
    await p.start();
    await p.advance(MINUTE);
    const [post] = reportPosts(p);
    expect(p.server.userOf(post!.headers.get('authorization'))).toBe(USER);
    expect(new URL(post!.path, 'https://x.test').searchParams.has('select')).toBe(false);
    const [sentRow] = post!.body as Record<string, unknown>[];
    expect(Object.keys(sentRow!).sort()).toEqual(
      ['comment', 'content_version', 'exam_id', 'id', 'question_id', 'reason'].sort(),
    );
    expect(ownReports(p, USER)).toHaveLength(1);
    expect(reportRows(p).map((row) => row.status)).toEqual(['sent']);
  });

  it('B: a report the server already has is taken as sent, and stored once', async () => {
    const p = await phone();
    const questionId = answered(p);
    report(p, questionId);
    const reportId = String(reportRows(p)[0]!.payload.reportId);
    // Stored before, but the answer never reached the phone.
    p.server.reports.set(reportId, { id: reportId, user_id: USER, created_at: NOW });
    await p.start();
    await p.advance(MINUTE);
    expect(reportPosts(p)).toHaveLength(1);
    expect(reportRows(p)[0]).toMatchObject({ status: 'sent', attempt_count: 0 });
    expect(p.server.reports.size).toBe(1);
    expect(p.sync.getStatus()).toMatchObject({ kind: 'backed_up' });
  });

  it('B: in a request of three with one known report, each is then sent alone and all are sent', async () => {
    const p = await phone();
    const questionId = answered(p);
    for (const comment of ['one', 'two', 'three']) report(p, questionId, comment);
    const known = String(reportRows(p)[1]!.payload.reportId);
    p.server.reports.set(known, { id: known, user_id: USER, created_at: NOW });
    await p.start();
    await p.advance(MINUTE);
    expect(reportPosts(p).map((r) => (r.body as unknown[]).length)).toEqual([3, 1, 1, 1]);
    expect(reportRows(p).map((row) => row.status)).toEqual(['sent', 'sent', 'sent']);
    expect(ownReports(p, USER)).toHaveLength(3);
  });

  it('A: over the server’s limit a report waits, never fails, and delays no other change', async () => {
    const p = await phone();
    const questionId = answered(p);
    await p.start();
    await p.advance(MINUTE);
    // Another phone of this user already sent 20 in the last 24 hours.
    const filledAt = p.clock();
    fillServer(p, USER, FAKE_REPORT_LIMIT);
    report(p, questionId);
    answered(p, 7);
    await p.advance(10 * SECOND);
    // The answer saved after the report went at once.
    expect(p.server.tables.practice_answers.size).toBe(2);
    const [waiting] = reportRows(p);
    expect(waiting).toMatchObject({
      status: 'pending',
      attempt_count: 0,
      last_error: REPORT_LIMIT_CODE,
      next_attempt_at: p.clock() - 5 * SECOND + REPORT_LIMIT_WAIT_MS,
    });
    expect(p.sync.getStatus()).toEqual({ kind: 'waiting', count: 1 });
    // Later changes are not held up by it either.
    answered(p, 9);
    await p.advance(10 * SECOND);
    expect(p.server.tables.practice_answers.size).toBe(3);

    // Tried every 30 minutes, it is never counted or failed.
    await p.advance(23 * HOUR);
    expect(reportRows(p)[0]).toMatchObject({ status: 'pending', attempt_count: 0 });
    expect(p.sync.diagnostics().failed).toBe(0);
    expect(reportPosts(p).length).toBeGreaterThan(MAX_REFUSALS * 3);
    // Once the window has passed, the server takes it.
    await p.advance(filledAt + REPORT_WINDOW_MS + HOUR - p.clock());
    expect(reportRows(p)[0]).toMatchObject({ status: 'sent' });
    expect(ownReports(p, USER)).toHaveLength(FAKE_REPORT_LIMIT + 1);
    expect(p.sync.getStatus()).toMatchObject({ kind: 'backed_up' });
  });

  it('A: only the limit’s own code and message count as the limit', async () => {
    const p = await phone();
    const questionId = answered(p);
    report(p, questionId);
    p.server.override('POST /rest/v1/question_reports', {
      status: 400,
      body: { code: 'PT400', message: 'something else', details: null, hint: null },
    });
    await p.start();
    expect(reportRows(p)[0]).toMatchObject({ attempt_count: 1, last_error: 'code_pt400' });
    // Tried again like any refused change, and given up on after MAX_REFUSALS.
    for (let n = 0; n < MAX_REFUSALS; n += 1) await p.advance(HOUR);
    expect(reportRows(p)[0]).toMatchObject({ status: 'failed', last_error: 'code_pt400' });
  });

  it('a report refused for any other reason is counted like any refused change', async () => {
    const p = await phone();
    const questionId = answered(p);
    report(p, questionId);
    p.server.refuse((table) => (table === 'question_reports' ? databaseError(400, '23514') : null));
    await p.start();
    for (let n = 0; n < MAX_REFUSALS; n += 1) await p.advance(HOUR);
    expect(reportRows(p)[0]).toMatchObject({ status: 'failed', last_error: 'code_23514' });
    expect(p.server.reports.size).toBe(0);
  });

  it('waits while offline and goes when the connection is back', async () => {
    const p = await phone();
    const questionId = answered(p);
    await p.start();
    await p.advance(MINUTE);
    p.server.setOffline(true);
    report(p, questionId);
    await p.advance(MINUTE);
    expect(p.sync.getStatus()).toEqual({ kind: 'paused' });
    expect(reportRows(p)[0]).toMatchObject({ status: 'pending', attempt_count: 0 });
    p.server.setOffline(false);
    await p.setActive(false);
    await p.setActive(true);
    expect(reportRows(p)[0]).toMatchObject({ status: 'sent' });
    expect(ownReports(p, USER)).toHaveLength(1);
  });

  it('never puts the comment in Diagnostics', async () => {
    const p = await phone();
    const questionId = answered(p);
    report(p, questionId, 'SECRET-COMMENT-TEXT');
    p.server.refuse((table) => (table === 'question_reports' ? databaseError(400, '23514') : null));
    await p.start();
    for (let n = 0; n < MAX_REFUSALS; n += 1) await p.advance(HOUR);
    const shown = JSON.stringify([p.sync.diagnostics(), p.sync.downloadDiagnostics()]);
    expect(shown).toContain('question_report.add');
    expect(shown).not.toContain('SECRET-COMMENT-TEXT');
    expect(shown).not.toContain(questionId);
  });
});

describe('serverAnswer: the two report answers (D82, A and B)', () => {
  const refusal = (code: string, message: string, status: number) =>
    serverAnswer({ error: { code, message }, status, data: null });

  it('reads PT400 with the limit’s message as the limit, whatever the status', () => {
    expect(refusal('PT400', 'question_report_limit', 400)).toEqual({
      ok: false,
      kind: 'refused',
      code: REPORT_LIMIT_CODE,
    });
    expect(refusal('PT400', 'question_report_limit', 500)).toMatchObject({
      kind: 'refused',
      code: REPORT_LIMIT_CODE,
    });
  });

  it('reads anything else as before', () => {
    expect(refusal('PT400', 'another message', 400)).toEqual({
      ok: false,
      kind: 'refused',
      code: 'code_pt400',
    });
    expect(refusal('P0001', 'question_report_limit', 400)).toMatchObject({ code: 'code_p0001' });
    expect(refusal('23505', 'duplicate key', 409)).toEqual({
      ok: false,
      kind: 'refused',
      code: DUPLICATE_CODE,
    });
  });
});

describe('C: reports when the account on this phone changes', () => {
  it('moving to a new account: waiting reports get new ids and are not among the merged events', async () => {
    const p = await phone();
    const questionId = answered(p);
    for (const comment of ['sent', 'waiting', 'failed']) report(p, questionId, comment);
    const [sent, waiting, failed] = reportRows(p);
    p.raw.run(
      `UPDATE outbox SET status = 'sent', sent_at = ${NOW} WHERE id = '${String(sent!.id)}'`,
    );
    p.raw.run(
      `UPDATE outbox SET status = 'failed', attempt_count = 3 WHERE id = '${String(failed!.id)}'`,
    );
    let n = 0;
    const newId = () => `0d000000-0000-4000-8000-${String((n += 1)).padStart(12, '0')}`;
    const queued = p.db.transaction((tx) => moveToNewAccount(tx, newId, NOW + HOUR));
    const moved = reportRows(p);
    expect(moved.map((row) => row.payload.comment)).toEqual(['waiting', 'failed']);
    expect(moved.map((row) => row.status)).toEqual(['pending', 'pending']);
    for (const [before, after] of [
      [waiting, moved[0]],
      [failed, moved[1]],
    ] as const) {
      expect(after!.payload.reportId).not.toBe(before!.payload.reportId);
      const { reportId: _a, ...rest } = after!.payload;
      const { reportId: _b, ...was } = before!.payload;
      expect(rest).toEqual(was);
    }
    expect(queued).not.toEqual(expect.arrayContaining(moved.map((row) => row.id)));
  });

  /** An account made on another phone. */
  async function account() {
    const a = await phone();
    await signedInWithEmail(a);
    return a;
  }

  /** A guest on a second phone with an answer, at the server's limit, so its report waits. */
  async function guestWithWaitingReport(server: SyncPhone['server'], withAnswer = true) {
    const b = await phone({ server, device: 1 });
    await b.start();
    const state = b.account.getState();
    const guest = state.kind === 'guest' ? state.userId : '';
    expect(guest).not.toBe('');
    const set = b.data.practice.buildSet(EXAM, { kind: 'mixed' }, { size: 1, seed: 4 });
    if (!set.ok) throw new Error(set.error.code);
    const questionId = set.questions[0]!.id;
    if (withAnswer)
      expect(b.data.practice.checkAnswer(EXAM, questionId, 1, 'practice').ok).toBe(true);
    fillServer(b, guest, FAKE_REPORT_LIMIT);
    report(b, questionId, 'Option C is also right.');
    await b.advance(MINUTE);
    expect(reportRows(b)[0]).toMatchObject({ status: 'pending', last_error: REPORT_LIMIT_CODE });
    const oldId = String(reportRows(b)[0]!.payload.reportId);
    return { b, guest, oldId };
  }

  const deletions = (server: SyncPhone['server']) =>
    server.requests
      .filter((r) => r.method === 'POST' && r.path === '/functions/v1/delete-account')
      .map((r) => server.userOf(r.headers.get('authorization')));

  const sentAs = (p: SyncPhone, userId: string) =>
    reportPosts(p).filter((r) => p.server.userOf(r.headers.get('authorization')) === userId);

  it('"Add my progress": the waiting report goes to the account with a new id; the old guest is deleted', async () => {
    const a = await account();
    const { b, guest, oldId } = await guestWithWaitingReport(a.server);
    expect(await b.account.sendSignInCode(EMAIL)).toEqual({ ok: true });
    expect(await b.accountSwitch.signIn(EMAIL, CODE)).toEqual({
      ok: false,
      code: 'guest_progress',
    });
    expect(await b.accountSwitch.addGuestProgress()).toEqual({ ok: true });
    await b.accountSwitch.restore(() => undefined);
    await b.advance(MINUTE);
    const [stored] = ownReports(b, USER);
    expect(stored).toMatchObject({
      question_id: expect.any(String),
      comment: 'Option C is also right.',
    });
    expect(stored!.id).not.toBe(oldId);
    expect(reportRows(b).map((row) => row.status)).toEqual(['sent']);
    // The old guest is deleted, and its reports with it (decision e).
    expect(deletions(a.server)).toEqual([guest]);
    expect(ownReports(b, guest)).toEqual([]);
  });

  it('a report held back by the account’s limit does not hold up deleting the old guest', async () => {
    const a = await account();
    fillServer(a, USER, FAKE_REPORT_LIMIT);
    const { b, guest } = await guestWithWaitingReport(a.server);
    expect(await b.account.sendSignInCode(EMAIL)).toEqual({ ok: true });
    expect(await b.accountSwitch.signIn(EMAIL, CODE)).toEqual({
      ok: false,
      code: 'guest_progress',
    });
    expect(await b.accountSwitch.addGuestProgress()).toEqual({ ok: true });
    await b.accountSwitch.restore(() => undefined);
    await b.advance(MINUTE);
    expect(reportRows(b)[0]).toMatchObject({ status: 'pending', last_error: REPORT_LIMIT_CODE });
    expect(deletions(a.server)).toEqual([guest]);
    expect(ownReports(b, USER)).toHaveLength(FAKE_REPORT_LIMIT);
  });

  it('a guest with only a waiting report has nothing to lose: no question, and the report moves', async () => {
    const a = await account();
    const { b, oldId } = await guestWithWaitingReport(a.server, false);
    expect(await b.account.sendSignInCode(EMAIL)).toEqual({ ok: true });
    expect(await b.accountSwitch.signIn(EMAIL, CODE)).toEqual({ ok: true });
    await b.accountSwitch.restore(() => undefined);
    await b.advance(MINUTE);
    expect(ownReports(b, USER).map((r) => r.id)).toEqual([expect.not.stringMatching(oldId)]);
  });

  it('"Don’t add it": the waiting report is cleared and never sent as the account', async () => {
    const a = await account();
    const { b, guest } = await guestWithWaitingReport(a.server);
    expect(await b.account.sendSignInCode(EMAIL)).toEqual({ ok: true });
    expect(await b.accountSwitch.signIn(EMAIL, CODE)).toEqual({
      ok: false,
      code: 'guest_progress',
    });
    expect(await b.accountSwitch.confirmReplace()).toEqual({ ok: true });
    await b.accountSwitch.restore(() => undefined);
    await b.advance(2 * REPORT_LIMIT_WAIT_MS);
    expect(reportRows(b)).toEqual([]);
    expect(sentAs(b, USER)).toEqual([]);
    expect(deletions(a.server)).toEqual([guest]);
  });

  it('a lost guest: the waiting report is sent again for the new guest, with a new id', async () => {
    const p = await phone();
    const questionId = answered(p);
    await p.start();
    fillServer(p, USER, FAKE_REPORT_LIMIT);
    report(p, questionId, 'Lost and found.');
    await p.advance(MINUTE);
    const oldId = String(reportRows(p)[0]!.payload.reportId);
    p.stop();
    // The phone can no longer read its session, so the next start makes a new guest.
    const next = await phone({
      database: p.database,
      server: p.server,
      device: 1,
      now: NOW + HOUR,
    });
    await next.start();
    await next.advance(MINUTE);
    const state = next.account.getState();
    const guest = state.kind === 'guest' ? state.userId : '';
    expect(guest).not.toBe(USER);
    const [stored] = ownReports(next, guest);
    expect(stored).toMatchObject({ comment: 'Lost and found.' });
    expect(stored!.id).not.toBe(oldId);
    expect(ownReports(next, USER)).toHaveLength(FAKE_REPORT_LIMIT);
  });

  it('sign out: a waiting report is counted in the warning, then cleared and never sent', async () => {
    const p = await phone();
    const questionId = answered(p);
    await signedInWithEmail(p);
    await p.advance(MINUTE);
    p.server.setOffline(true);
    report(p, questionId);
    await p.advance(MINUTE);
    expect(p.accountSwitch.atStake().waiting).toBe(1);
    p.server.setOffline(false);
    // Tried as this user while still signed in, but never stored.
    p.server.override('POST /rest/v1/question_reports', databaseError(503, 'XX000'));
    expect(await p.accountSwitch.signOut()).toBe(true);
    const before = reportPosts(p).length;
    p.server.override('POST /rest/v1/question_reports', null);
    await p.advance(2 * HOUR);
    expect(reportRows(p)).toEqual([]);
    expect(reportPosts(p)).toHaveLength(before);
    expect(ownReports(p, USER)).toEqual([]);
  });

  it('delete account: a waiting report is never sent, and the sent ones go with the user', async () => {
    const p = await phone();
    const questionId = answered(p);
    await signedInWithEmail(p);
    report(p, questionId, 'sent one');
    await p.advance(MINUTE);
    expect(ownReports(p, USER)).toHaveLength(1);
    fillServer(p, USER, FAKE_REPORT_LIMIT - 1);
    report(p, questionId, 'waiting one');
    await p.advance(MINUTE);
    expect(reportRows(p).map((row) => row.status)).toEqual(['sent', 'pending']);
    expect(await p.accountSwitch.deleteAccount()).toBe('deleted');
    await p.advance(2 * HOUR);
    expect(ownReports(p, USER)).toEqual([]);
    expect(reportRows(p)).toEqual([]);
  });
});
