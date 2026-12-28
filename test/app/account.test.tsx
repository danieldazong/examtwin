import { describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen } from '@testing-library/react-native';

import type { EmailErrorCode } from '@/data/backend/authErrors';
import { appStrings } from '@/strings';

import { fakeAccount } from '../helpers/account';
import { localTime, testClock } from '../helpers/appServices';
import { renderApp } from './renderApp';

jest.mock('@react-native-community/datetimepicker', () => {
  // The native picker cannot run in Jest, and these tests do not use it.
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { __esModule: true, default: (props: object) => createElement(View, props) };
});

const st = appStrings.settings.account;
const GUEST = { kind: 'guest', userId: '11111111-1111-4111-8111-111111111111' } as const;
const SAVED = { kind: 'email', userId: GUEST.userId, maskedEmail: 'd***@gmail.com' } as const;

async function openSettings(fake: ReturnType<typeof fakeAccount>, clock = testClock()) {
  await renderApp({
    account: fake.account,
    clock: clock.read,
    seed: { examId: 'fake', examDate: '2027-03-01' },
    initialUrl: '/settings',
  });
  expect(await screen.findByTestId('settings-account')).toBeTruthy();
}

/** Opens the flow, types the email and asks for a code. */
async function askForCode(email = 'Dana@gmail.com') {
  await fireEvent.press(screen.getByTestId('settings-save-progress'));
  await fireEvent.changeText(screen.getByTestId('save-progress-email'), email);
  await fireEvent.press(screen.getByTestId('save-progress-send'));
}

const disabled = (testID: string) =>
  (screen.getByTestId(testID).props.accessibilityState as { disabled: boolean }).disabled;

describe('start-up', () => {
  it('starts the account with the field, exam and date, and never waits for it', async () => {
    const fake = fakeAccount({ kind: 'signed_out' });
    await openSettings(fake);
    expect(fake.start).toHaveBeenCalledTimes(1);
    const readProfile = fake.start.mock.calls[0]?.[0];
    expect(readProfile?.()).toEqual({
      fieldId: 'fakefield',
      currentExamId: 'fake',
      examDate: '2027-03-01',
    });
    // Still not signed in, and the app is open.
    expect(screen.getByTestId('settings-account-state')).toHaveTextContent(st.guest);
  });

  it('stops the account when the app is closed', async () => {
    const fake = fakeAccount(GUEST);
    await openSettings(fake);
    expect(fake.stop).not.toHaveBeenCalled();
    await screen.unmount();
    expect(fake.stop).toHaveBeenCalledTimes(1);
  });
});

describe('Settings > Account', () => {
  it('shows a guest and offers to save', async () => {
    await openSettings(fakeAccount(GUEST));
    expect(screen.getByTestId('settings-account-state')).toHaveTextContent(
      "You're using a guest account. Add your email to keep your progress if you change or lose your phone.",
    );
    expect(screen.getByRole('button', { name: 'Save your progress with email' })).toBeTruthy();
  });

  it('offers nothing to save to when the build has no backend', async () => {
    await openSettings(fakeAccount());
    // No account to add an email to, so the guest text would promise something that is not there.
    expect(screen.getByTestId('settings-account-state')).toHaveTextContent(
      'Guest: your progress is saved on this phone only',
    );
    expect(screen.queryByTestId('settings-save-progress')).toBeNull();
  });

  it('shows the masked email once signed in, also when that happens later', async () => {
    const fake = fakeAccount(GUEST);
    await openSettings(fake);
    await act(async () => fake.setState(SAVED));
    // This fake has no connection, so the exam choice waits: no "backed up" claim (PROMPT 025).
    expect(screen.getByTestId('settings-account-state')).toHaveTextContent(
      'Signed in as d***@gmail.com',
    );
    expect(screen.getByTestId('settings-backup')).toHaveTextContent('Backup paused: no connection');
    expect(screen.queryByTestId('settings-save-progress')).toBeNull();
  });
});

describe('the profile could not be saved online (PROMPT 020.1)', () => {
  it('says so under Account without blocking anything, and stops once it is saved', async () => {
    const fake = fakeAccount(GUEST);
    await openSettings(fake);
    expect(screen.queryByTestId('settings-profile-error')).toBeNull();
    await act(async () => fake.setProfileSaveFailed(true));
    expect(screen.getByTestId('settings-profile-error')).toHaveTextContent(st.profileSaveFailed);
    expect(screen.getByTestId('settings-save-progress')).toBeTruthy();
    await act(async () => fake.setProfileSaveFailed(false));
    expect(screen.queryByTestId('settings-profile-error')).toBeNull();
  });
});

describe('Save your progress with email', () => {
  it('sends a code, confirms it and shows the signed-in state', async () => {
    const fake = fakeAccount(GUEST);
    fake.verifyEmailCode.mockImplementation(async () => {
      fake.setState(SAVED);
      return { ok: true };
    });
    await openSettings(fake);
    await askForCode();
    expect(fake.sendEmailCode).toHaveBeenCalledWith('Dana@gmail.com');
    expect(await screen.findByTestId('save-progress-maybe-sent')).toHaveTextContent(
      "If this email can be used, we've sent a code. No code? Check the address. If you already have an account, use Sign in to an existing account.",
    );

    // Only digits, and no more than six.
    await fireEvent.changeText(screen.getByTestId('save-progress-code'), '12 34-5');
    expect(screen.getByTestId('save-progress-code').props.value).toBe('12345');
    expect(disabled('save-progress-verify')).toBe(true);
    await fireEvent.changeText(screen.getByTestId('save-progress-code'), '1234567');
    expect(screen.getByTestId('save-progress-code').props.value).toBe('123456');
    await fireEvent.press(screen.getByTestId('save-progress-verify'));

    expect(fake.verifyEmailCode).toHaveBeenCalledWith('Dana@gmail.com', '123456');
    // No connection in this fake, so only the email shows, with the paused line (PROMPT 025).
    expect(await screen.findByText(st.signedInOnly('d***@gmail.com'))).toBeTruthy();
    expect(screen.getByTestId('settings-backup')).toHaveTextContent('Backup paused: no connection');
    expect(screen.queryByTestId('save-progress')).toBeNull();
  });

  it('cannot send an empty address', async () => {
    const fake = fakeAccount(GUEST);
    await openSettings(fake);
    await fireEvent.press(screen.getByTestId('settings-save-progress'));
    expect(disabled('save-progress-send')).toBe(true);
    await fireEvent.changeText(screen.getByTestId('save-progress-email'), '   ');
    expect(disabled('save-progress-send')).toBe(true);
    expect(fake.sendEmailCode).not.toHaveBeenCalled();
  });

  it.each<EmailErrorCode>([
    'invalid_email',
    'email_exists',
    'email_not_allowed',
    'cooldown',
    'too_many',
    'offline',
    'off',
    'unknown',
  ])('explains "%s" at the email step, and lets the user try again', async (code) => {
    const fake = fakeAccount(GUEST);
    fake.sendEmailCode.mockResolvedValueOnce({ ok: false, code });
    await openSettings(fake);
    await askForCode();
    expect(await screen.findByTestId('save-progress-email-error')).toHaveTextContent(
      st.errors[code],
    );
    await fireEvent.press(screen.getByTestId('save-progress-send'));
    expect(await screen.findByTestId('save-progress-code')).toBeTruthy();
  });

  it('no text on this screen says that an email has an account (PROMPT 023)', () => {
    // Shown only if somebody else took the email between the two steps, after a right code.
    expect(st.errors.email_exists).toBe(
      "We couldn't use this email. If you already have an account, use Sign in to an existing account.",
    );
    const { maybeSent, maybeResent, errors } = st;
    for (const text of [maybeSent, maybeResent, ...Object.values(errors)]) {
      expect(text).not.toMatch(/email (already )?has an account|already in use|is taken/i);
    }
  });

  it.each<EmailErrorCode>(['wrong_code', 'expired_code', 'too_many', 'offline', 'unknown'])(
    'explains "%s" at the code step',
    async (code) => {
      const fake = fakeAccount(GUEST);
      fake.verifyEmailCode.mockResolvedValueOnce({ ok: false, code });
      await openSettings(fake);
      await askForCode();
      await fireEvent.changeText(await screen.findByTestId('save-progress-code'), '000000');
      await fireEvent.press(screen.getByTestId('save-progress-verify'));
      expect(await screen.findByTestId('save-progress-code-error')).toHaveTextContent(
        st.errors[code],
      );
      expect(screen.getByTestId('save-progress')).toBeTruthy();
    },
  );

  it('counts down the 60 seconds before a code can be sent again', async () => {
    const clock = testClock(localTime(2026, 12, 19, 10));
    const fake = fakeAccount(GUEST);
    fake.sendEmailCode.mockImplementation(async () => {
      fake.setResendAt(clock.read() + 60_000);
      return { ok: true };
    });
    await openSettings(fake, clock);
    await askForCode();
    expect(await screen.findByText('Resend code (wait 60 s)')).toBeTruthy();
    expect(disabled('save-progress-resend')).toBe(true);

    // The same wait applies when going back to change the address.
    await fireEvent.press(screen.getByTestId('save-progress-change'));
    expect(screen.getByTestId('save-progress-email').props.value).toBe('Dana@gmail.com');
    expect(screen.getByText('Send code (wait 60 s)')).toBeTruthy();
    expect(disabled('save-progress-send')).toBe(true);

    clock.set(clock.read() + 59_000);
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(screen.getByText('Send code (wait 1 s)')).toBeTruthy();
    clock.set(clock.read() + 1000);
    fake.setResendAt(null);
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(disabled('save-progress-send')).toBe(false);
  });

  it('sends a new code on request and empties the field', async () => {
    const fake = fakeAccount(GUEST);
    await openSettings(fake);
    await askForCode();
    await fireEvent.changeText(await screen.findByTestId('save-progress-code'), '111');
    expect(screen.queryByTestId('save-progress-resent')).toBeNull();
    await fireEvent.press(screen.getByTestId('save-progress-resend'));
    expect(await screen.findByTestId('save-progress-resent')).toHaveTextContent(st.maybeResent);
    expect(fake.sendEmailCode).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('save-progress-code').props.value).toBe('');
  });

  it('can be cancelled at both steps, also while a request is running', async () => {
    const fake = fakeAccount(GUEST);
    let answer: (result: { ok: true }) => void = () => undefined;
    fake.sendEmailCode.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    await openSettings(fake);
    await askForCode();
    await fireEvent.press(screen.getByTestId('save-progress-cancel'));
    expect(screen.getByTestId('settings-account')).toBeTruthy();
    await act(async () => answer({ ok: true }));
    expect(screen.queryByTestId('save-progress')).toBeNull();

    await askForCode();
    expect(await screen.findByTestId('save-progress-code')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('save-progress-cancel'));
    expect(screen.getByTestId('settings-account')).toBeTruthy();
  });
});
