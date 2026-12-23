import { afterEach, describe, expect, it } from '@jest/globals';

import { USER_DATA_TABLES } from '@/data/repositories/userDataRepository';
import { backoffMs, OUTBOX_MAX_BACKOFF_MS } from '@/data/repositories/outboxRepository';
import { SAVE_DEBOUNCE_MS } from '@/data/sync/syncService';
import { getTableName } from 'drizzle-orm';

import { EXAM, MINUTE, syncSetup, type SyncPhone, type SyncSetupOptions } from './syncSetup';
import { rows as readRows } from './testDb';

/*
 * PROMPT 023.3: the app opened while offline. Once the connection is back, the sync goes on by itself,
 * on return to the foreground and by its own retry while the app stays open, within the waiting times of
 * D68 and D69. Being offline never makes a second guest, clears anything or shows "signed out".
 */

const EMAIL = 'dana@example.com';
const SIGN_UP = 'POST /auth/v1/signup';
const PROFILE_CHECK = 'GET /rest/v1/profiles';
const ANSWERS_SENT = 'POST /rest/v1/practice_answers';
const SECOND = 1000;

const phones: SyncPhone[] = [];
async function phone(options?: SyncSetupOptions) {
  const made = await syncSetup(options);
  phones.push(made);
  return made;
}
afterEach(() => {
  for (const made of phones.splice(0)) made.stop();
});

function answerQuestion(p: SyncPhone, seed: number) {
  const set = p.data.practice.buildSet(EXAM, { kind: 'mixed' }, { size: 1, seed });
  if (!set.ok) throw new Error(set.error.code);
  expect(p.data.practice.checkAnswer(EXAM, set.questions[0]!.id, 1, 'practice').ok).toBe(true);
}

const STUDY = USER_DATA_TABLES.map(getTableName).filter(
  (name) => !name.startsWith('sync_') && name !== 'outbox',
);
/** The study data, without the outbox, whose events become "sent". */
const study = (p: SyncPhone) =>
  Object.fromEntries(
    STUDY.map((name) => [name, readRows(p.raw, `SELECT * FROM ${name} ORDER BY rowid`)]),
  );
const asked = (p: SyncPhone, key: string, from = 0) =>
  p.server.requests.slice(from).filter((r) => `${r.method} ${r.path.split('?')[0]}` === key).length;

/**
 * A phone that backed up one answer, then got a second one while offline, was closed, and is opened
 * again with no connection. 10 minutes later it is still offline. The phone's sign-in is kept.
 */
async function openedOffline(kind: 'guest' | 'email') {
  const first = await phone();
  answerQuestion(first, 1);
  await first.start();
  await first.advance(SAVE_DEBOUNCE_MS);
  if (kind === 'email') {
    expect(await first.account.sendEmailCode(EMAIL)).toEqual({ ok: true });
    expect(await first.account.verifyEmailCode(EMAIL, '123456')).toEqual({ ok: true });
    await first.advance(SAVE_DEBOUNCE_MS);
  }
  expect(first.server.tables.practice_answers.size).toBe(1);
  first.server.setOffline(true);
  answerQuestion(first, 2);
  await first.advance(SAVE_DEBOUNCE_MS);
  first.stop();
  const { database, server, storage } = first;
  const p = await phone({ database, server, storage });
  await p.start();
  await p.advance(10 * MINUTE);
  const state = p.account.getState();
  expect(state.kind).toBe(kind);
  expect(p.sync.diagnostics().pending).toBe(1);
  return { p, state, kept: study(p) };
}

/** Moves the clock in steps of 10 s until nothing waits to be sent. The minutes it took, or null. */
async function sentWithin(p: SyncPhone, ms: number): Promise<number | null> {
  for (let waited = 0; waited <= ms; waited += 10 * SECOND) {
    if (p.sync.diagnostics().pending === 0) return waited;
    await p.advance(10 * SECOND);
  }
  return null;
}

describe.each(['guest', 'email'] as const)('a %s account opened while offline', (kind) => {
  it('goes on by itself while the app stays open, within the longest wait, and sends once', async () => {
    const { p, state, kept } = await openedOffline(kind);
    const from = p.server.requests.length;
    p.server.setOffline(false);
    const took = await sentWithin(p, OUTBOX_MAX_BACKOFF_MS);
    expect(took).not.toBeNull();
    expect(asked(p, ANSWERS_SENT, from)).toBe(1);
    expect(p.server.tables.practice_answers.size).toBe(2);
    expect(p.account.getState()).toEqual(state);
    expect(p.server.count(SIGN_UP)).toBe(1);
    expect(study(p)).toEqual(kept);
    // Nothing more is sent later.
    await p.advance(60 * MINUTE);
    expect(asked(p, ANSWERS_SENT, from)).toBe(1);
  });

  it('goes on at once when the app comes back to the foreground', async () => {
    const { p, state, kept } = await openedOffline(kind);
    const from = p.server.requests.length;
    p.server.setOffline(false);
    await p.setActive(false);
    p.setNow(p.clock() + 2 * MINUTE);
    await p.setActive(true);
    await p.advance(0);
    expect(p.sync.diagnostics().pending).toBe(0);
    expect(asked(p, ANSWERS_SENT, from)).toBe(1);
    expect(p.account.getState()).toEqual(state);
    expect(p.server.count(SIGN_UP)).toBe(1);
    expect(study(p)).toEqual(kept);
    await p.advance(60 * MINUTE);
    expect(asked(p, ANSWERS_SENT, from)).toBe(1);
  });

  it('tries again within the waiting times of D68 while it stays offline, and keeps everything', async () => {
    const { p, state, kept } = await openedOffline(kind);
    const outbox = p.outbox();
    const from = p.server.requests.length;
    const tries: number[] = [];
    for (let at = 0, seen = 0; at < 3 * 60 * MINUTE; at += 10 * SECOND) {
      await p.advance(10 * SECOND);
      const now = asked(p, PROFILE_CHECK, from);
      if (now > seen) tries.push(at);
      seen = now;
    }
    // Never two tries closer than the first wait, never a gap longer than the longest one (with the
    // 10 s steps of this test).
    const gaps = tries.slice(1).map((at, i) => at - tries[i]!);
    expect(tries.length).toBeGreaterThan(3);
    for (const gap of gaps) {
      expect(gap).toBeGreaterThanOrEqual(backoffMs(1));
      expect(gap).toBeLessThanOrEqual(OUTBOX_MAX_BACKOFF_MS + 10 * SECOND);
    }
    // Waiting times grow, up to the longest one: at most 12 tries in 3 hours.
    expect(tries.length).toBeLessThanOrEqual(12);
    expect(p.account.getState()).toEqual(state);
    expect(p.server.count(SIGN_UP)).toBe(1);
    expect(study(p)).toEqual(kept);
    expect(p.outbox().map((row) => row.status)).toEqual(outbox.map((row) => row.status));
  });
});

describe('the first launch ever, offline', () => {
  it('makes one guest once the connection is back, and sends what was done meanwhile once', async () => {
    const p = await phone();
    p.server.setOffline(true);
    await p.start();
    answerQuestion(p, 1);
    await p.advance(10 * MINUTE);
    expect(p.account.getState()).toEqual({ kind: 'signed_out' });
    expect(p.sync.diagnostics().pending).toBeGreaterThan(0);
    const kept = study(p);

    p.server.setOffline(false);
    const took = await sentWithin(p, OUTBOX_MAX_BACKOFF_MS);
    expect(took).not.toBeNull();
    expect(p.account.getState().kind).toBe('guest');
    expect(p.server.profiles.size).toBe(1);
    expect(p.server.tables.practice_answers.size).toBe(1);
    expect(asked(p, ANSWERS_SENT)).toBe(1);
    expect(study(p)).toEqual(kept);
    await p.advance(60 * MINUTE);
    expect(asked(p, ANSWERS_SENT)).toBe(1);
    expect(p.server.profiles.size).toBe(1);
  });

  it('also when the app comes back to the foreground', async () => {
    const p = await phone();
    p.server.setOffline(true);
    await p.start();
    answerQuestion(p, 1);
    await p.advance(10 * MINUTE);
    p.server.setOffline(false);
    await p.setActive(false);
    await p.setActive(true);
    await p.advance(0);
    expect(p.account.getState().kind).toBe('guest');
    expect(p.sync.diagnostics().pending).toBe(0);
    expect(p.server.profiles.size).toBe(1);
    expect(asked(p, ANSWERS_SENT)).toBe(1);
  });
});
