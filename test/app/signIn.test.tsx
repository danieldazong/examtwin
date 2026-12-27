import { describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import type { AppStateSource } from '@/data/backend/accountService';
import type { EmailErrorCode } from '@/data/backend/authErrors';
import type { ServerAnswer, ServerPort } from '@/data/backend/serverPort';
import { appStrings, devStrings } from '@/strings';

import { fakeAccount } from '../helpers/account';
import { localTime, testClock } from '../helpers/appServices';
import { renderApp } from './renderApp';

/* PROMPT 022: signing in to an existing account and signing out, on the real screens and sync. */

jest.mock('@react-native-community/datetimepicker', () => {
  // The native picker cannot run in Jest, and these tests do not use it.
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { __esModule: true, default: (props: object) => createElement(View, props) };
});

const st = appStrings.settings.account;
const NOW = localTime(2026, 12, 22, 9);
const GUEST_ID = '11111111-1111-4111-8111-111111111111';
const ACCOUNT_ID = '22222222-2222-4222-8222-222222222222';
const GUEST = { kind: 'guest', userId: GUEST_ID } as const;
const SAVED = { kind: 'email', userId: ACCOUNT_ID, maskedEmail: 'd***@gmail.com' } as const;
const MAYBE_SENT =
  "If this email has an account, we've sent a code. No code? Check the address, or use Save your progress with email.";
const CONNECTION = { ok: false, kind: 'connection', code: 'no_connection' } as const;
const uuid = (n: number) => `eeeeeeee-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = new Date(NOW - 60_000).toISOString();

/** The account's rows on the server: two answers (and one no app can read), a review and a card. */
const SERVER_ROWS: Record<string, readonly Record<string, unknown>[]> = {
  practice_answers: [1, 2, 3].map((n) => ({
    id: uuid(n),
    exam_id: 'fake',
    question_id: `Q-${n}`,
    selected_option: n === 3 ? '?' : 'B',
    correct: n === 1,
    answered_at: at,
    source: 'practice',
    changed_at: at,
  })),
  flashcard_reviews: [
    {
      id: uuid(4),
      exam_id: 'fake',
      card_id: 'C-1',
      rating: 'good',
      reviewed_at: at,
      source: 'deck',
      changed_at: at,
    },
  ],
  personal_cards: [
    {
      id: uuid(5),
      exam_id: 'fake',
      question_id: 'Q-1',
      created_at: at,
      deleted_at: null,
      changed_at: at,
    },
  ],
};

function serverFor(userId: string, overrides: Partial<ServerPort> = {}): ServerPort {
  const stored = async (rows: readonly { readonly id: string }[]): Promise<ServerAnswer> => ({
    ok: true,
    rows: rows.map(({ id }) => ({ id })),
  });
  return {
    userId,
    addNew: (_table, rows) => stored(rows),
    addReports: async () => ({ ok: true, rows: [] }),
    removeCard: async () => ({ ok: true, rows: [] }),
    saveAttempts: stored,
    saveProfile: (row) => stored([row]),
    read: async () => ({ ok: true, rows: [] }),
    readChanged: async (table) => ({
      ok: true,
      rows: userId === ACCOUNT_ID ? (SERVER_ROWS[table] ?? []) : [],
    }),
    ...overrides,
  };
}

/** A phone in Settings. The server answers for whoever is signed in. */
async function openSettings(
  options: {
    readonly state?: typeof GUEST | typeof SAVED;
    readonly port?: (userId: string) => ServerPort | null;
    readonly initialUrl?: string;
    readonly appState?: AppStateSource;
  } = {},
) {
  const clock = testClock(NOW);
  const fake = fakeAccount(options.state ?? GUEST);
  const port = options.port ?? serverFor;
  fake.serverPort.mockImplementation(async () => {
    const state = fake.account.getState();
    return state.kind === 'guest' || state.kind === 'email' ? port(state.userId) : null;
  });
  fake.verifySignInCode.mockImplementation(async () => {
    fake.setState(SAVED);
    return { ok: true };
  });
  fake.signOut.mockImplementation(async () => {
    fake.setState({ kind: 'signed_out' });
    return true;
  });
  // As the real account service: a phone without a session gets a new guest.
  fake.start.mockImplementation(() => {
    if (fake.account.getState().kind === 'signed_out') {
      fake.setState({ kind: 'guest', userId: '33333333-3333-4333-8333-333333333333' });
    }
    return fake.stop;
  });
  const app = await renderApp({
    account: fake.account,
    clock: clock.read,
    ...(options.appState === undefined ? {} : { appState: options.appState }),
    seed: { examId: 'fake', examDate: '2027-03-01' },
    initialUrl: options.initialUrl ?? '/settings',
  });
  if (options.initialUrl === undefined) {
    expect(await screen.findByTestId('settings-account')).toBeTruthy();
  }
  const count = (table: string) =>
    Number(app.raw.exec(`SELECT COUNT(*) FROM ${table}`)[0]!.values[0]![0]);
  return { app, fake, clock, count };
}
type Opened = Awaited<ReturnType<typeof openSettings>>;

/** Guest progress: one practice answer and two reviews. */
function addProgress({ app }: Opened) {
  app.raw.run(
    `INSERT INTO practice_answers (id, exam_id, question_id, selected_index, is_correct, answered_at, source)
     VALUES ('${uuid(90)}', 'fake', 'Q-9', 1, 0, ${NOW}, 'practice')`,
  );
  for (const n of [91, 92]) {
    app.raw.run(
      `INSERT INTO flashcard_reviews (id, exam_id, card_id, rating, reviewed_at, source)
       VALUES ('${uuid(n)}', 'fake', 'C-9', 'good', ${NOW}, 'deck')`,
    );
  }
}

async function askForCode(email = 'Dana@gmail.com') {
  await fireEvent.press(screen.getByTestId('settings-sign-in'));
  await fireEvent.changeText(screen.getByTestId('sign-in-email'), email);
  await fireEvent.press(screen.getByTestId('sign-in-send'));
}

async function enterCode(code = '123456') {
  await fireEvent.changeText(await screen.findByTestId('sign-in-code'), code);
  await fireEvent.press(screen.getByTestId('sign-in-confirm'));
}

const disabled = (testID: string) =>
  (screen.getByTestId(testID).props.accessibilityState as { disabled: boolean }).disabled;

describe('Settings > Account: who sees what', () => {
  it('a guest can sign in to an existing account, and has no sign out', async () => {
    await openSettings();
    expect(screen.getByRole('button', { name: 'Sign in to an existing account' })).toBeTruthy();
    expect(screen.queryByTestId('settings-sign-out')).toBeNull();
  });

  it('a user with an email can sign out, and does not see the sign-in link', async () => {
    await openSettings({ state: SAVED });
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(screen.queryByTestId('settings-sign-in')).toBeNull();
  });

  it('a build without a backend has neither', async () => {
    await renderApp({ seed: { examId: 'fake' }, initialUrl: '/settings' });
    expect(await screen.findByTestId('settings-account')).toBeTruthy();
    expect(screen.queryByTestId('settings-sign-in')).toBeNull();
    expect(screen.queryByTestId('settings-sign-out')).toBeNull();
  });
});

describe('Sign in to an existing account', () => {
  it('without guest progress: no warning, the restore, its totals, and the app on the account', async () => {
    const opened = await openSettings();
    await askForCode();
    expect(opened.fake.sendSignInCode).toHaveBeenCalledWith('Dana@gmail.com');
    expect(await screen.findByTestId('sign-in-maybe-sent')).toHaveTextContent(MAYBE_SENT);
    await enterCode();
    expect(await screen.findByTestId('sign-in-restored-text')).toHaveTextContent(
      'Restored: 0 simulations, 2 answers, 1 flashcard review, 1 card',
    );
    expect(screen.queryByTestId('sign-in-replace')).toBeNull();
    expect(opened.fake.verifySignInCode).toHaveBeenCalledWith('Dana@gmail.com', '123456');
    expect(opened.count('practice_answers')).toBe(2);
    // Nothing that came from the server is sent back to it.
    expect(opened.count("outbox WHERE status <> 'sent'")).toBe(0);

    // D81 (PROMPT 024.1.1): an exam choice alone is not progress, so no question and no D79 text.
    expect(screen.queryByTestId('sign-in-guest')).toBeNull();
    expect(screen.queryByTestId('sign-in-different')).toBeNull();
    expect(screen.queryByTestId('sign-in-added-text')).toBeNull();
    // This account never chose an exam, so the guest's stays (decision 3) and the app opens at Home.
    await fireEvent.press(screen.getByTestId('sign-in-done'));
    await waitFor(() => expect(opened.app.getPathname()).toBe('/home'));
    expect(opened.count("user_exams WHERE exam_id = 'fake' AND is_current = 1")).toBe(1);
    // The old guest is deleted (rules A and B).
    expect(opened.fake.deleteKeptGuest).toHaveBeenCalledWith(GUEST_ID, ACCOUNT_ID);
  });

  it('D81: with guest progress: asks after the code is checked, in the approved words', async () => {
    const opened = await openSettings();
    addProgress(opened);
    await askForCode();
    await enterCode();
    // No warning before the code: the code is checked first (D81 replaces the D70 warning for a guest).
    expect(screen.queryByTestId('sign-in-replace')).toBeNull();
    expect(opened.fake.verifySignInCode).toHaveBeenCalledWith('Dana@gmail.com', '123456');
    expect(await screen.findByTestId('sign-in-guest-text')).toHaveTextContent(
      "This phone has guest progress: 1 answer, 2 flashcard reviews. Your account's own progress is safe either way.",
    );
    expect(screen.getByText("Add this phone's progress to your account?")).toBeTruthy();
    expect(screen.getByTestId('sign-in-guest-warning')).toHaveTextContent(
      "If you don't add it, this phone's guest progress will be deleted.",
    );
    expect(screen.queryByTestId('sign-in-guest-simulation')).toBeNull();
    expect(screen.getByRole('button', { name: 'Add my progress' })).toBeTruthy();
    expect(screen.getByRole('button', { name: "Don't add it" })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    // Nothing has changed yet: still the guest, with its progress.
    expect(opened.fake.account.getState()).toEqual(GUEST);
    expect(opened.count('practice_answers')).toBe(1);
  });

  it('D81: "Don\'t add it" replaces the guest progress, then deletes the old guest', async () => {
    const opened = await openSettings();
    addProgress(opened);
    await askForCode();
    await enterCode();
    await fireEvent.press(await screen.findByRole('button', { name: "Don't add it" }));
    expect(await screen.findByTestId('sign-in-restored-text')).toHaveTextContent(
      'Restored: 0 simulations, 2 answers, 1 flashcard review, 1 card',
    );
    expect(screen.queryByTestId('sign-in-added-text')).toBeNull();
    expect(opened.count(`practice_answers WHERE id = '${uuid(90)}'`)).toBe(0);
    expect(opened.fake.deleteKeptGuest).toHaveBeenCalledTimes(1);
    expect(opened.fake.deleteKeptGuest).toHaveBeenCalledWith(GUEST_ID, ACCOUNT_ID);
    await expect(opened.fake.deleteKeptGuest.mock.results[0]!.value).resolves.toBe('deleted');
    // Deleting the guest never ends the account's session.
    expect(opened.fake.signOut).not.toHaveBeenCalled();
    expect(opened.fake.account.getState()).toEqual(SAVED);
  });

  it('D81: "Add my progress" adds it to the account and says what came from where', async () => {
    const opened = await openSettings();
    opened.fake.checkedPort.mockImplementation(() => serverFor(ACCOUNT_ID));
    addProgress(opened);
    await askForCode();
    await enterCode();
    await fireEvent.press(await screen.findByRole('button', { name: 'Add my progress' }));
    expect(await screen.findByTestId('sign-in-restored-text')).toHaveTextContent(
      'Restored: 0 simulations, 2 answers, 1 flashcard review, 1 card',
    );
    expect(screen.getByTestId('sign-in-added-text')).toHaveTextContent(
      'Added from this phone: 1 answer, 2 flashcard reviews',
    );
    // The guest's answer is here under a new id, with the account's two.
    expect(opened.count('practice_answers')).toBe(3);
    expect(opened.count(`practice_answers WHERE question_id = 'Q-9'`)).toBe(1);
    expect(opened.count(`practice_answers WHERE id = '${uuid(90)}'`)).toBe(0);
    // Every merged row reached the account, so the old guest is deleted (A).
    await waitFor(() =>
      expect(opened.fake.deleteKeptGuest).toHaveBeenCalledWith(GUEST_ID, ACCOUNT_ID),
    );
    expect(opened.count("outbox WHERE status <> 'sent'")).toBe(0);
    expect(opened.fake.signOut).not.toHaveBeenCalled();
    expect(opened.fake.account.getState()).toEqual(SAVED);
  });

  it('D81: "Add my progress" without a connection says so and changes nothing; it may be tried again', async () => {
    const opened = await openSettings();
    const offline = jest.fn(async () => CONNECTION);
    opened.fake.checkedPort.mockImplementation(() =>
      serverFor(ACCOUNT_ID, { readChanged: offline }),
    );
    addProgress(opened);
    await askForCode();
    await enterCode();
    await fireEvent.press(await screen.findByRole('button', { name: 'Add my progress' }));
    expect(await screen.findByTestId('sign-in-guest-error')).toHaveTextContent(st.errors.offline);
    expect(opened.fake.account.getState()).toEqual(GUEST);
    expect(opened.count(`practice_answers WHERE id = '${uuid(90)}'`)).toBe(1);
    expect(opened.fake.adoptSignIn).not.toHaveBeenCalled();

    opened.fake.checkedPort.mockImplementation(() => serverFor(ACCOUNT_ID));
    await fireEvent.press(screen.getByRole('button', { name: 'Add my progress' }));
    expect(await screen.findByTestId('sign-in-added-text')).toHaveTextContent(
      'Added from this phone: 1 answer, 2 flashcard reviews',
    );
  });

  it('D81: a simulation in progress is said to continue in the account', async () => {
    const opened = await openSettings();
    addProgress(opened);
    opened.app.raw.run(
      `INSERT INTO attempts (id, exam_id, mode, status, started_at, session_json, schema_version, updated_at)
       VALUES ('${uuid(93)}', 'fake', 'simulation', 'in_progress', ${NOW}, '{}', 1, ${NOW})`,
    );
    await askForCode();
    await enterCode();
    expect(await screen.findByTestId('sign-in-guest-text')).toHaveTextContent(
      "This phone has guest progress: 1 simulation, 1 answer, 2 flashcard reviews. Your account's own progress is safe either way.",
    );
    expect(screen.getByTestId('sign-in-guest-simulation')).toHaveTextContent(
      'Your simulation in progress will continue in your account.',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(opened.count('attempts')).toBe(1);
  });

  it('Cancel at the question keeps the guest and the progress (D81)', async () => {
    const opened = await openSettings();
    addProgress(opened);
    await askForCode();
    await enterCode();
    await fireEvent.press(await screen.findByTestId('sign-in-guest-cancel'));
    expect(screen.getByTestId('settings-account')).toBeTruthy();
    expect(opened.fake.dropSignIn).toHaveBeenCalled();
    expect(opened.fake.adoptSignIn).not.toHaveBeenCalled();
    expect(opened.fake.deleteKeptGuest).not.toHaveBeenCalled();
    expect(opened.fake.account.getState()).toEqual(GUEST);
    expect(opened.count('practice_answers')).toBe(1);
    expect(opened.count('flashcard_reviews')).toBe(2);
  });

  it('a wrong code with guest progress changes nothing, and the right one then asks (D81)', async () => {
    const opened = await openSettings();
    addProgress(opened);
    opened.fake.verifySignInCode.mockResolvedValueOnce({ ok: false, code: 'wrong_code' });
    await askForCode();
    await enterCode('000000');
    expect(await screen.findByTestId('sign-in-code-error')).toHaveTextContent(st.errors.wrong_code);
    expect(screen.queryByTestId('sign-in-guest')).toBeNull();
    expect(opened.count('practice_answers')).toBe(1);
    await enterCode();
    expect(await screen.findByTestId('sign-in-guest')).toBeTruthy();
    expect(opened.fake.verifySignInCode).toHaveBeenCalledTimes(2);
  });

  it.each<EmailErrorCode>(['invalid_email', 'cooldown', 'too_many', 'offline', 'off', 'unknown'])(
    'explains "%s" at the email step, and lets the user try again',
    async (code) => {
      const { fake } = await openSettings();
      fake.sendSignInCode.mockResolvedValueOnce({ ok: false, code });
      await askForCode();
      expect(await screen.findByTestId('sign-in-email-error')).toHaveTextContent(st.errors[code]);
      await fireEvent.press(screen.getByTestId('sign-in-send'));
      expect(await screen.findByTestId('sign-in-code')).toBeTruthy();
    },
  );

  it.each<EmailErrorCode>(['wrong_code', 'expired_code', 'too_many', 'offline', 'unknown'])(
    'explains "%s" at the code step',
    async (code) => {
      const { fake } = await openSettings();
      fake.verifySignInCode.mockResolvedValueOnce({ ok: false, code });
      await askForCode();
      await enterCode('000000');
      expect(await screen.findByTestId('sign-in-code-error')).toHaveTextContent(st.errors[code]);
      expect(fake.account.getState()).toEqual(GUEST);
    },
  );

  it('waits 60 seconds before another code, and a new code never confirms an account', async () => {
    const { fake, clock } = await openSettings();
    fake.sendSignInCode.mockImplementation(async () => {
      fake.setResendAt(clock.read() + 60_000);
      return { ok: true };
    });
    await askForCode();
    expect(await screen.findByText('Resend code (wait 60 s)')).toBeTruthy();
    expect(disabled('sign-in-resend')).toBe(true);
    clock.set(clock.read() + 60_000);
    fake.setResendAt(null);
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(disabled('sign-in-resend')).toBe(false);
    await fireEvent.press(screen.getByTestId('sign-in-resend'));
    expect(await screen.findByTestId('sign-in-resent')).toHaveTextContent(
      "If this email has an account, we've sent a new code. Use the newest one.",
    );
  });

  it('the address can be changed, and both steps can be cancelled', async () => {
    const { fake } = await openSettings();
    await askForCode();
    await fireEvent.press(await screen.findByTestId('sign-in-change'));
    expect(screen.getByTestId('sign-in-email').props.value).toBe('Dana@gmail.com');
    await fireEvent.press(screen.getByTestId('sign-in-cancel'));
    expect(screen.getByTestId('settings-account')).toBeTruthy();
    await askForCode();
    await fireEvent.press(await screen.findByTestId('sign-in-cancel'));
    expect(screen.getByTestId('settings-account')).toBeTruthy();
    expect(fake.verifySignInCode).not.toHaveBeenCalled();
  });

  it('a restore without a connection says so, and "Try again" finishes it', async () => {
    let offline = true;
    const opened = await openSettings({
      port: (userId) =>
        serverFor(userId, offline ? { readChanged: async () => CONNECTION } : undefined),
    });
    await askForCode();
    await enterCode();
    expect(await screen.findByText(st.signIn.restoreOffline)).toBeTruthy();
    offline = false;
    await fireEvent.press(screen.getByTestId('sign-in-restore-again'));
    expect(await screen.findByTestId('sign-in-restored-text')).toHaveTextContent(/2 answers/);
    expect(opened.fake.verifySignInCode).toHaveBeenCalledTimes(1);
  });

  it('the user can go on without the restore', async () => {
    const opened = await openSettings({
      port: (userId) =>
        serverFor(userId, { readChanged: async () => ({ ...CONNECTION, kind: 'temporary' }) }),
    });
    await askForCode();
    await enterCode();
    expect(await screen.findByText(st.signIn.restoreFailed)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('sign-in-restore-later'));
    // D81 (PROMPT 024.1.1): the guest's exam choice stays, as the account has none here yet.
    await waitFor(() => expect(opened.app.getPathname()).toBe('/home'));
    expect(opened.fake.account.getState()).toEqual(SAVED);
  });

  it('going back while the account is being restored starts the app again', async () => {
    const opened = await openSettings({
      port: (userId) =>
        serverFor(
          userId,
          userId === ACCOUNT_ID ? { readChanged: () => new Promise(() => undefined) } : {},
        ),
    });
    await askForCode();
    await enterCode();
    expect(await screen.findByTestId('sign-in-restoring')).toBeTruthy();
    expect(screen.getByTestId('sign-in-rows')).toHaveTextContent('Downloading…');
    await fireEvent.press(screen.getByTestId('settings-back'));
    // D81 (PROMPT 024.1.1): the guest's exam choice stays, as the account has none here yet.
    await waitFor(() => expect(opened.app.getPathname()).toBe('/home'));
  });
});

describe('Sign out', () => {
  const WAITING = "2 changes haven't been backed up yet. Signing out now will lose them.";

  it('with nothing waiting: says so, clears this phone and starts as a new guest', async () => {
    const opened = await openSettings({ state: SAVED });
    expect(await screen.findByText('Backed up just now')).toBeTruthy();
    expect(opened.count('practice_answers')).toBe(2);
    await fireEvent.press(screen.getByTestId('settings-sign-out'));
    expect(screen.getByTestId('sign-out-text')).toHaveTextContent(
      'Your progress is backed up to your account. Signing out removes it from this phone.',
    );
    expect(screen.queryByTestId('sign-out-back-up')).toBeNull();
    expect(screen.queryByTestId('sign-out-simulation')).toBeNull();
    await fireEvent.press(screen.getByTestId('sign-out-confirm'));
    await waitFor(() => expect(opened.app.getPathname()).toBe('/exam-picker'));
    expect(opened.fake.signOut).toHaveBeenCalledTimes(1);
    expect(opened.count('practice_answers')).toBe(0);
    expect(opened.count('user_exams')).toBe(0);
    expect(opened.fake.account.getState()).toMatchObject({ kind: 'guest' });
    expect(opened.fake.account.getState()).not.toMatchObject({ userId: GUEST_ID });
  });

  /** An account whose two practice answers cannot be sent until the connection is back. */
  async function withWaiting() {
    const connection = { on: false };
    const opened = await openSettings({
      state: SAVED,
      port: (userId) => (connection.on ? serverFor(userId) : null),
    });
    const payload = (n: number) =>
      JSON.stringify({
        eventVersion: 1,
        eventType: 'practice.answer',
        answerId: uuid(n),
        examId: 'fake',
        questionId: 'Q-9',
        selectedIndex: 1,
        isCorrect: false,
        answeredAt: NOW,
        source: 'practice',
      });
    opened.app.raw.run('DELETE FROM outbox');
    for (const n of [90, 91]) {
      opened.app.raw.run(
        `INSERT INTO outbox (id, entity, operation, payload_json, status, created_at)
         VALUES ('${uuid(n)}', 'practice_answer', 'insert', '${payload(n)}', 'pending', ${NOW})`,
      );
    }
    await fireEvent.press(screen.getByTestId('settings-sign-out'));
    return { ...opened, connection };
  }

  it('with changes waiting: warns, and Cancel changes nothing', async () => {
    const opened = await withWaiting();
    expect(screen.getByTestId('sign-out-text')).toHaveTextContent(WAITING);
    expect(screen.getByRole('button', { name: 'Back up now' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out anyway' })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('sign-out-cancel'));
    expect(screen.getByTestId('settings-account')).toBeTruthy();
    expect(opened.fake.signOut).not.toHaveBeenCalled();
    expect(opened.count('outbox')).toBe(2);
  });

  it('"Back up now" sends them, and the text follows', async () => {
    const opened = await withWaiting();
    opened.connection.on = true;
    await fireEvent.press(screen.getByTestId('sign-out-back-up'));
    expect(await screen.findByText(st.signOut.backedUp)).toBeTruthy();
    expect(screen.queryByTestId('sign-out-back-up')).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
  });

  it('"Sign out anyway" signs out and loses them, as it said', async () => {
    const opened = await withWaiting();
    await fireEvent.press(screen.getByTestId('sign-out-confirm'));
    await waitFor(() => expect(opened.app.getPathname()).toBe('/exam-picker'));
    expect(opened.count("outbox WHERE entity = 'practice_answer'")).toBe(0);
  });

  it('says so when it did not work, and keeps the user signed in', async () => {
    const opened = await openSettings({ state: SAVED });
    opened.fake.signOut.mockResolvedValueOnce(false);
    await fireEvent.press(screen.getByTestId('settings-sign-out'));
    await fireEvent.press(screen.getByTestId('sign-out-confirm'));
    expect(await screen.findByText(st.signOut.failed)).toBeTruthy();
    expect(opened.fake.account.getState()).toEqual(SAVED);
  });
});

describe('a change from another phone', () => {
  it('is on the screen after the app comes to the foreground, without leaving the screen', async () => {
    const watchers = new Set<(active: boolean) => void>();
    let profile: Record<string, unknown> | null = null;
    await openSettings({
      state: SAVED,
      appState: {
        isActive: () => true,
        subscribe(onChange) {
          watchers.add(onChange);
          return () => watchers.delete(onChange);
        },
      },
      port: (userId) =>
        serverFor(userId, {
          read: async () => ({ ok: true, rows: profile === null ? [] : [profile] }),
        }),
    });
    expect(await screen.findByText('Backed up just now')).toBeTruthy();
    expect(screen.getByText('Fake Exam for Testing')).toBeTruthy();
    profile = {
      id: ACCOUNT_ID,
      field_id: 'fakefield',
      current_exam_id: 'fake2',
      exam_date: '2027-06-01',
      revision: 9,
    };
    await act(async () => {
      for (const watcher of [...watchers]) watcher(true);
    });
    expect(await screen.findByText('Second Fake Exam')).toBeTruthy();
  });
});

describe('the words', () => {
  it('counts one and many', () => {
    expect(st.signOut.waiting(1)).toBe(
      "1 change hasn't been backed up yet. Signing out now will lose it.",
    );
    const one = { simulations: 1, answers: 1, reviews: 1, cards: 1 };
    expect(st.signIn.restored(one)).toBe(
      'Restored: 1 simulation, 1 answer, 1 flashcard review, 1 card',
    );
    const many = { simulations: 3, answers: 40, reviews: 25, cards: 2 };
    expect(st.signIn.restored(many)).toBe(
      'Restored: 3 simulations, 40 answers, 25 flashcard reviews, 2 cards',
    );
    expect(st.signIn.restoring(1)).toBe('Downloading… 1 item so far');
    // D81: zero counts are left out, and one and many are said right.
    expect(st.signIn.added(one)).toBe(
      'Added from this phone: 1 simulation, 1 answer, 1 flashcard review, 1 card',
    );
    expect(st.signIn.added({ simulations: 0, answers: 2, reviews: 0, cards: 3 })).toBe(
      'Added from this phone: 2 answers, 3 cards',
    );
    expect(st.signIn.guestMessage({ simulations: 2, answers: 0, reviews: 1, cards: 0 })).toBe(
      "This phone has guest progress: 2 simulations, 1 flashcard review. Your account's own progress is safe either way.",
    );
    expect(st.signIn.restoring(500)).toBe('Downloading… 500 items so far');
  });
});

describe('Diagnostics: Download', () => {
  const value = (row: string) =>
    screen.getByTestId(`download-${row}-value`).props.children as string;

  it('shows the times, the rows and invalid rows per table, and the cursor; no row itself', async () => {
    await openSettings({ state: SAVED, initialUrl: '/dev/diagnostics' });
    expect(await screen.findByTestId('download-diagnostics')).toBeTruthy();
    await fireEvent.press(screen.getByText(devStrings.runAgain));
    expect(value('full')).toBe(new Date(NOW).toLocaleString());
    expect(value('rows').split('\n')).toEqual(
      expect.arrayContaining(['practice_answers: 3', 'flashcard_reviews: 1', 'personal_cards: 1']),
    );
    expect(value('skipped').split('\n')).toEqual(
      expect.arrayContaining(['practice_answers: 1', 'flashcard_reviews: 0']),
    );
    expect(value('cursor')).toContain(`practice_answers: ${at}`);
    expect(screen.queryByText(/Q-1/)).toBeNull();
  });

  it('says that nothing was ever downloaded', async () => {
    await openSettings({ port: () => null, initialUrl: '/dev/diagnostics' });
    expect(await screen.findByTestId('download-diagnostics')).toBeTruthy();
    expect(value('full')).toBe('Never');
    expect(value('incremental')).toBe('Never');
    expect(value('rows')).toBe('None');
    expect(value('cursor')).toBe('None');
  });
});
