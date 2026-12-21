import { describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { appStrings } from '@/strings';

import { fakeAccount } from '../helpers/account';
import { localTime, testClock } from '../helpers/appServices';
import { renderApp } from './renderApp';

/* PROMPT 023 (D74): Settings > Account > Delete account, on the real screens and local database. */

jest.mock('@react-native-community/datetimepicker', () => {
  // The native picker cannot run in Jest, and these tests do not use it.
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { __esModule: true, default: (props: object) => createElement(View, props) };
});

const NOW = localTime(2026, 12, 22, 9);
const GUEST = { kind: 'guest', userId: '11111111-1111-4111-8111-111111111111' } as const;
const SAVED = {
  kind: 'email',
  userId: '22222222-2222-4222-8222-222222222222',
  maskedEmail: 'd***@gmail.com',
} as const;
const UNFINISHED =
  "We couldn't finish deleting your account. It will be completed within 30 days, or tap Try again.";
const NOT_REQUESTED =
  "We couldn't reach the server, so your account has not been deleted. Check your connection and try again.";

/** A phone in Settings with one practice answer. From Home, so that Back has somewhere to go. */
async function openSettings(state: typeof GUEST | typeof SAVED = SAVED, fromHome = false) {
  const fake = fakeAccount(state);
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
    initialUrl: fromHome ? '/' : '/settings',
  });
  if (fromHome) await fireEvent.press(await screen.findByTestId('home-settings'));
  expect(await screen.findByTestId('settings-account')).toBeTruthy();
  app.raw.run(
    `INSERT INTO practice_answers (id, exam_id, question_id, selected_index, is_correct, answered_at, source)
     VALUES ('eeeeeeee-0000-4000-8000-000000000001', 'fake', 'Q-9', 1, 0, ${NOW}, 'practice')`,
  );
  const answers = () =>
    Number(app.raw.exec('SELECT COUNT(*) FROM practice_answers')[0]!.values[0]![0]);
  return { app, fake, answers };
}

const open = () => fireEvent.press(screen.getByTestId('settings-delete-account'));
const type = (word: string) =>
  fireEvent.changeText(screen.getByTestId('delete-account-word'), word);
const confirm = () => fireEvent.press(screen.getByTestId('delete-account-confirm'));
const disabled = (testID: string) =>
  (screen.getByTestId(testID).props.accessibilityState as { disabled: boolean }).disabled;

describe('Delete account', () => {
  it('says what is deleted and what is not, for an account with an email', async () => {
    await openSettings();
    expect(screen.getByRole('button', { name: 'Delete account' })).toBeTruthy();
    await open();
    expect(screen.getByRole('header', { name: 'Delete your account?' })).toBeTruthy();
    for (const text of [
      'This will be deleted:',
      '• Your account',
      '• All your progress saved online',
      "• This phone's progress",
      'This cannot be undone.',
      'This will not be deleted:',
      'Deleting your account does not cancel a subscription. Cancel it in your App Store or Google Play settings.',
      'Type DELETE to confirm',
    ]) {
      expect(screen.getByText(text)).toBeTruthy();
    }
  });

  it('is "Delete my data" for a guest', async () => {
    await openSettings(GUEST);
    expect(screen.getByRole('button', { name: 'Delete my data' })).toBeTruthy();
    await open();
    expect(screen.getByRole('header', { name: 'Delete your data?' })).toBeTruthy();
    expect(screen.getByText('• Your guest account')).toBeTruthy();
    expect(screen.getByTestId('delete-account-subscription')).toBeTruthy();
    await type('DELETE');
    await confirm();
    expect(await screen.findByText('Your data is deleted')).toBeTruthy();
  });

  it('a build without a backend does not offer it', async () => {
    await renderApp({ seed: { examId: 'fake' }, initialUrl: '/settings' });
    expect(await screen.findByTestId('settings-account')).toBeTruthy();
    expect(screen.queryByTestId('settings-delete-account')).toBeNull();
  });

  it.each(['', 'delete', 'Delete', 'DELET', 'DELETE ', ' DELETE', 'DELETED'])(
    'does nothing while "%s" is typed: it must be exactly DELETE',
    async (word) => {
      const { fake, answers } = await openSettings();
      await open();
      await type(word);
      expect(disabled('delete-account-confirm')).toBe(true);
      await confirm();
      await fireEvent(screen.getByTestId('delete-account-word'), 'submitEditing');
      expect(fake.requestDeletion).not.toHaveBeenCalled();
      expect(answers()).toBe(1);
    },
  );

  it('Cancel changes nothing', async () => {
    const { fake, answers } = await openSettings();
    await open();
    await type('DELETE');
    await fireEvent.press(screen.getByTestId('delete-account-cancel'));
    expect(screen.getByTestId('settings-account')).toBeTruthy();
    expect(fake.requestDeletion).not.toHaveBeenCalled();
    expect(answers()).toBe(1);
  });

  it('success clears this phone and starts as a new guest', async () => {
    const { app, fake, answers } = await openSettings();
    await open();
    await type('DELETE');
    expect(disabled('delete-account-confirm')).toBe(false);
    await confirm();
    expect(await screen.findByText('Your account is deleted')).toBeTruthy();
    expect(screen.getByText('You can go on as a new guest.')).toBeTruthy();
    expect(answers()).toBe(0);
    expect(fake.requestDeletion).toHaveBeenCalledTimes(1);
    expect(fake.deleteAccount).toHaveBeenCalledTimes(1);
    expect(fake.signOut).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId('delete-account-continue'));
    await waitFor(() => expect(app.getPathname()).toBe('/exam-picker'));
    expect(fake.account.getState()).toMatchObject({ kind: 'guest' });
    expect(fake.account.getState()).not.toMatchObject({ userId: SAVED.userId });
  });

  it('going back at the end also starts again, not on the deleted account’s screens', async () => {
    const { app } = await openSettings();
    await open();
    await type('DELETE');
    await confirm();
    expect(await screen.findByTestId('delete-account-done')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('settings-back'));
    await waitFor(() => expect(app.getPathname()).toBe('/exam-picker'));
  });

  it('the request not stored: says that nothing was deleted, and the user can try again', async () => {
    const { fake, answers } = await openSettings();
    fake.requestDeletion.mockResolvedValueOnce('not_stored');
    await open();
    await type('DELETE');
    await confirm();
    expect(await screen.findByTestId('delete-account-not-requested')).toHaveTextContent(
      NOT_REQUESTED,
    );
    expect(fake.deleteAccount).not.toHaveBeenCalled();
    expect(answers()).toBe(1);
    expect(fake.account.getState()).toEqual(SAVED);
    await confirm();
    expect(await screen.findByTestId('delete-account-done')).toBeTruthy();
  });

  it('the function fails: says when it will be done, and Try again finishes it', async () => {
    const { fake, answers } = await openSettings();
    fake.deleteAccount.mockResolvedValueOnce(false);
    await open();
    await type('DELETE');
    await confirm();
    expect(await screen.findByTestId('delete-account-unfinished-text')).toHaveTextContent(
      UNFINISHED,
    );
    expect(answers()).toBe(1);
    expect(fake.signOut).not.toHaveBeenCalled();
    // It is remembered: opening it again goes straight to "Try again".
    await fireEvent.press(screen.getByTestId('delete-account-close'));
    await open();
    expect(screen.getByTestId('delete-account-unfinished-text')).toHaveTextContent(UNFINISHED);
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('delete-account-done')).toBeTruthy();
    expect(answers()).toBe(0);
  });

  it('two taps ask once', async () => {
    const { fake } = await openSettings();
    let finish: (value: boolean) => void = () => undefined;
    fake.deleteAccount.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    await open();
    await type('DELETE');
    await confirm();
    await confirm();
    expect(fake.requestDeletion).toHaveBeenCalledTimes(1);
    expect(disabled('delete-account-cancel')).toBe(true);
    await act(async () => finish(true));
    expect(await screen.findByTestId('delete-account-done')).toBeTruthy();
  });

  it('leaving while it is being deleted: the app starts again when it is done', async () => {
    const { app, fake } = await openSettings(SAVED, true);
    let finish: (value: boolean) => void = () => undefined;
    fake.deleteAccount.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    await open();
    await type('DELETE');
    await confirm();
    await fireEvent.press(screen.getByTestId('settings-back'));
    await waitFor(() => expect(app.getPathname()).toBe('/home'));
    expect(screen.queryByTestId('delete-account')).toBeNull();
    await act(async () => finish(true));
    await waitFor(() => expect(app.getPathname()).toBe('/exam-picker'));
  });

  it('keeps the word to type in one place', () => {
    const { deletion } = appStrings.settings.account;
    expect(deletion.word).toBe('DELETE');
    expect(deletion.typeWord).toContain(deletion.word);
  });
});
