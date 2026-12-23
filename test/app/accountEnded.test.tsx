import { describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { appStrings } from '@/strings';

import { FAKE_PROJECT, fakeAccount } from '../helpers/account';
import { localTime, testClock } from '../helpers/appServices';
import { renderApp } from './renderApp';

/* PROMPT 023.1 (D77): an email account whose session the server refused, and a confirmed deletion. */

jest.mock('@react-native-community/datetimepicker', () => {
  // The native picker cannot run in Jest, and these tests do not use it.
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { __esModule: true, default: (props: object) => createElement(View, props) };
});

const NOW = localTime(2026, 12, 22, 9);
const ACCOUNT = '22222222-2222-4222-8222-222222222222';
const OTHER = '44444444-4444-4444-8444-444444444444';
const EMAIL = 'dana@gmail.com';
const ENDED_TEXT = 'You were signed out. Sign in to keep backing up your progress.';
const START_FRESH_TEXT = "This removes this phone's progress. Anything not backed up will be lost.";
const DELETED_TEXT = 'This account was deleted. Your progress has been removed from this phone.';

/**
 * A phone whose email account's session ended, with one practice answer, in Settings. Its data came from
 * `project`, as the sync noted it (D78); null: from before migration 0011.
 */
async function openEnded(project: string | null = FAKE_PROJECT) {
  const fake = fakeAccount({ kind: 'email', userId: ACCOUNT, maskedEmail: 'd***@gmail.com' });
  fake.endSession(ACCOUNT, EMAIL);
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
    clock: testClock(NOW).read,
    seed: { examId: 'fake', examDate: '2027-03-01' },
    initialUrl: '/settings',
  });
  expect(await screen.findByTestId('settings-account')).toBeTruthy();
  app.raw.run(
    `INSERT INTO practice_answers (id, exam_id, question_id, selected_index, is_correct, answered_at, source)
     VALUES ('eeeeeeee-0000-4000-8000-000000000001', 'fake', 'Q-9', 1, 0, ${NOW}, 'practice')`,
  );
  app.raw.run(
    `INSERT INTO sync_account (id, user_id, owner_is_guest, project) VALUES (1, '${ACCOUNT}', 0, ${project === null ? 'NULL' : `'${project}'`})`,
  );
  const answers = () =>
    Number(app.raw.exec('SELECT COUNT(*) FROM practice_answers')[0]!.values[0]![0]);
  return { app, fake, answers };
}

async function signInWith(email: string) {
  await fireEvent.press(screen.getByTestId('settings-ended-sign-in'));
  await fireEvent.changeText(screen.getByTestId('sign-in-email'), email);
  await fireEvent.press(screen.getByTestId('sign-in-send'));
  await fireEvent.changeText(await screen.findByTestId('sign-in-code'), '123456');
  await fireEvent.press(screen.getByTestId('sign-in-confirm'));
}

/** Signed in: the download step follows. This test has no server, so it cannot finish. */
const signedIn = () => screen.findByTestId('sign-in-restore-later');

describe('Settings > Account after the session ended (D77)', () => {
  it('says so, offers Sign in and Start fresh, and nothing else', async () => {
    await openEnded();
    expect(screen.getByTestId('settings-account-state')).toHaveTextContent(ENDED_TEXT);
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start fresh as a guest' })).toBeTruthy();
    for (const hidden of [
      'settings-save-progress',
      'settings-sign-in',
      'settings-sign-out',
      'settings-delete-account',
    ]) {
      expect(screen.queryByTestId(hidden)).toBeNull();
    }
  });

  it('signing in to the same account: no warning, and the progress stays', async () => {
    const { fake, answers } = await openEnded();
    fake.verifySignInCode.mockImplementation(async () => {
      fake.setState({ kind: 'email', userId: ACCOUNT, maskedEmail: 'd***@gmail.com' });
      return { ok: true };
    });
    await signInWith(' Dana@Gmail.com ');
    expect(await signedIn()).toBeTruthy();
    expect(screen.queryByTestId('sign-in-replace')).toBeNull();
    expect(fake.verifySignInCode).toHaveBeenCalledTimes(1);
    expect(answers()).toBe(1);
  });

  it('signing in to another account: the replace warning first', async () => {
    const { fake, answers } = await openEnded();
    fake.verifySignInCode.mockImplementation(async () => {
      fake.setState({ kind: 'email', userId: OTHER, maskedEmail: 'o***@gmail.com' });
      return { ok: true };
    });
    await signInWith('other@gmail.com');
    expect(await screen.findByTestId('sign-in-replace-text')).toBeTruthy();
    expect(fake.verifySignInCode).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('sign-in-replace-confirm'));
    expect(await signedIn()).toBeTruthy();
    expect(answers()).toBe(0);
  });

  it('Start fresh asks first; Cancel keeps everything', async () => {
    const { fake, answers } = await openEnded();
    await fireEvent.press(screen.getByTestId('settings-start-fresh'));
    expect(screen.getByText('Start fresh as a guest?')).toBeTruthy();
    expect(screen.getByText(START_FRESH_TEXT)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('start-fresh-cancel'));
    expect(screen.getByTestId('settings-account')).toBeTruthy();
    expect(fake.signOut).not.toHaveBeenCalled();
    expect(answers()).toBe(1);
  });

  it('Start fresh clears this phone and starts as a new guest', async () => {
    const { app, fake, answers } = await openEnded();
    await fireEvent.press(screen.getByTestId('settings-start-fresh'));
    await fireEvent.press(screen.getByTestId('start-fresh-confirm'));
    await waitFor(() => expect(app.getPathname()).toBe('/exam-picker'));
    expect(answers()).toBe(0);
    expect(fake.signOut).toHaveBeenCalledTimes(1);
    expect(fake.account.getState()).toMatchObject({ kind: 'guest' });
    // Start fresh is the user's own choice: no "deleted" notice.
    expect(screen.queryByTestId('account-notice')).toBeNull();
  });

  it('when that fails, it says so and nothing changes', async () => {
    const { fake, answers } = await openEnded();
    fake.signOut.mockResolvedValueOnce(false);
    await fireEvent.press(screen.getByTestId('settings-start-fresh'));
    await fireEvent.press(screen.getByTestId('start-fresh-confirm'));
    expect(
      await screen.findByText(
        "Couldn't start fresh. Nothing on this phone was changed. Please try again.",
      ),
    ).toBeTruthy();
    expect(answers()).toBe(1);
  });
});

describe('a deletion the server confirmed (D77)', () => {
  it('clears the phone, starts at the exam picker as a new guest, and says so once', async () => {
    const { app, fake, answers } = await openEnded();
    await act(async () => fake.setState({ kind: 'account_deleted', userId: ACCOUNT }));
    await waitFor(() => expect(app.getPathname()).toBe('/exam-picker'));
    expect(answers()).toBe(0);
    expect(fake.forgetDeletedAccount).toHaveBeenCalledTimes(1);
    expect(fake.account.getState()).toMatchObject({ kind: 'guest' });
    expect(await screen.findByTestId('account-notice-text')).toHaveTextContent(DELETED_TEXT);
    await fireEvent.press(screen.getByTestId('account-notice-dismiss'));
    expect(screen.queryByTestId('account-notice')).toBeNull();
    expect(fake.account.notice()).toBeNull();
  });
});

describe("a deletion that may not come from this phone's project (D78)", () => {
  it.each([
    ['is not known (data from before migration 0011)', null],
    ['is another one', 'other-project.supabase.co'],
  ])(
    'when the project of the data %s, it keeps everything and shows the account as signed out',
    async (_, project) => {
      const { app, fake, answers } = await openEnded(project);
      await act(async () => fake.setState({ kind: 'account_deleted', userId: ACCOUNT }));
      await waitFor(() => expect(fake.keepEndedAccount).toHaveBeenCalledTimes(1));
      expect(await screen.findByTestId('settings-account-state')).toHaveTextContent(ENDED_TEXT);
      expect(app.getPathname()).toBe('/settings');
      expect(answers()).toBe(1);
      expect(fake.forgetDeletedAccount).not.toHaveBeenCalled();
      expect(fake.signOut).not.toHaveBeenCalled();
      expect(fake.account.getState()).toMatchObject({ kind: 'session_ended', userId: ACCOUNT });
      expect(screen.queryByTestId('account-notice')).toBeNull();
    },
  );

  it('signing in again then warns first, because it may be another account', async () => {
    const { fake, answers } = await openEnded(null);
    await act(async () => fake.setState({ kind: 'account_deleted', userId: ACCOUNT }));
    await waitFor(() => expect(fake.keepEndedAccount).toHaveBeenCalledTimes(1));
    fake.verifySignInCode.mockImplementation(async () => {
      fake.setState({ kind: 'email', userId: ACCOUNT, maskedEmail: 'd***@gmail.com' });
      return { ok: true };
    });
    await signInWith(EMAIL);
    expect(await screen.findByTestId('sign-in-replace-text')).toBeTruthy();
    expect(fake.verifySignInCode).not.toHaveBeenCalled();
    expect(answers()).toBe(1);
  });
});

describe('an ordinary refusal of data from before migration 0011 (PROMPT 023.3)', () => {
  it('signing in to the same account: no warning, and the progress stays', async () => {
    const { fake, answers } = await openEnded(null);
    fake.verifySignInCode.mockImplementation(async () => {
      fake.setState({ kind: 'email', userId: ACCOUNT, maskedEmail: 'd***@gmail.com' });
      return { ok: true };
    });
    await signInWith(EMAIL);
    expect(await signedIn()).toBeTruthy();
    expect(screen.queryByTestId('sign-in-replace')).toBeNull();
    expect(fake.verifySignInCode).toHaveBeenCalledTimes(1);
    expect(answers()).toBe(1);
  });
});

describe('the same email now belongs to another user ID (D79)', () => {
  const DIFFERENT_TITLE = 'This is a different account';
  const DIFFERENT_TEXT =
    "This email now belongs to a different ExamTwin account. If you continue, the progress on this phone will be removed and replaced with that account's progress.";

  /** The ended account's own email; the code the server accepts is another user's. */
  async function openWithDifferentId() {
    const opened = await openEnded(null);
    opened.fake.verifySignInCode.mockImplementation(async () => {
      opened.fake.setState({ kind: 'email', userId: OTHER, maskedEmail: 'd***@gmail.com' });
      return { ok: true };
    });
    await signInWith(EMAIL);
    expect(await screen.findByTestId('sign-in-different')).toBeTruthy();
    return opened;
  }

  it('warns after the code was checked, before anything changed, with the approved words', async () => {
    const { fake, answers } = await openWithDifferentId();
    expect(screen.getByText(DIFFERENT_TITLE)).toBeTruthy();
    expect(screen.getByTestId('sign-in-different-text')).toHaveTextContent(DIFFERENT_TEXT);
    expect(screen.getByRole('button', { name: 'Sign in and replace' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    // The D70 warning was not shown: the email is this phone's own.
    expect(screen.queryByTestId('sign-in-replace')).toBeNull();
    expect(fake.verifySignInCode).toHaveBeenCalledTimes(1);
    expect(fake.adoptSignIn).not.toHaveBeenCalled();
    expect(answers()).toBe(1);
    expect(fake.account.getState()).toMatchObject({ kind: 'session_ended', userId: ACCOUNT });
  });

  it('Cancel keeps everything and only ends the new session', async () => {
    const { fake, answers } = await openWithDifferentId();
    await fireEvent.press(screen.getByTestId('sign-in-different-cancel'));
    expect(await screen.findByTestId('settings-account-state')).toHaveTextContent(ENDED_TEXT);
    expect(fake.dropSignIn).toHaveBeenCalled();
    expect(fake.adoptSignIn).not.toHaveBeenCalled();
    expect(answers()).toBe(1);
    expect(fake.account.getState()).toMatchObject({ kind: 'session_ended', userId: ACCOUNT });
  });

  it('"Sign in and replace" replaces this phone’s progress without a second code', async () => {
    const { fake, answers } = await openWithDifferentId();
    await fireEvent.press(screen.getByTestId('sign-in-different-confirm'));
    expect(await signedIn()).toBeTruthy();
    expect(fake.verifySignInCode).toHaveBeenCalledTimes(1);
    expect(fake.adoptSignIn).toHaveBeenCalledTimes(1);
    expect(answers()).toBe(0);
    expect(fake.account.getState()).toMatchObject({ kind: 'email', userId: OTHER });
  });

  it('when that fails it says why, keeps the warning and the progress, and can be tried again', async () => {
    const { fake, answers } = await openWithDifferentId();
    fake.adoptSignIn.mockResolvedValueOnce({ ok: false, code: 'offline' });
    await fireEvent.press(screen.getByTestId('sign-in-different-confirm'));
    expect(await screen.findByTestId('sign-in-different-error')).toHaveTextContent(
      appStrings.settings.account.errors.offline,
    );
    expect(screen.getByTestId('sign-in-different')).toBeTruthy();
    expect(answers()).toBe(1);
    expect(fake.account.getState()).toMatchObject({ kind: 'session_ended', userId: ACCOUNT });
    await fireEvent.press(screen.getByTestId('sign-in-different-confirm'));
    expect(await signedIn()).toBeTruthy();
    expect(fake.verifySignInCode).toHaveBeenCalledTimes(1);
    expect(answers()).toBe(0);
  });

  it('the screen going away while the warning is open is a no: everything stays', async () => {
    const { app, fake, answers } = await openWithDifferentId();
    await act(async () => app.unmount());
    await waitFor(() => expect(fake.dropSignIn).toHaveBeenCalled());
    expect(fake.adoptSignIn).not.toHaveBeenCalled();
    expect(answers()).toBe(1);
    expect(fake.account.getState()).toMatchObject({ kind: 'session_ended', userId: ACCOUNT });
  });
});
