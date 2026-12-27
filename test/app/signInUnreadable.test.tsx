import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';

import type { AccountSwitch } from '@/data/sync/accountSwitch';
import { SignIn } from '@/screens/settings/SignIn';
import { appStrings } from '@/strings';

import { renderWithTheme } from '../components/renderWithTheme';
import { fakeAccount } from '../helpers/account';

/* PROMPT 024.1.2 (D81): the approved words when this phone's progress cannot be read at sign-in. */

const st = appStrings.settings.account;
const NOTHING = { simulations: 0, answers: 0, reviews: 0, cards: 0 };
const TEXT =
  "We couldn't check this phone's progress, so nothing was changed. Close the app, open it again, and try once more.";

function switchThat(signIn: AccountSwitch['signIn']) {
  const unused = jest.fn(async () => ({ ok: false, code: 'unknown' }) as const);
  return {
    progress: () => NOTHING,
    atStake: () => ({ waiting: 0, simulationInProgress: false }),
    signIn: jest.fn(signIn),
    confirmReplace: unused,
    cancelReplace: jest.fn(async () => undefined),
    asksAfterCode: () => true,
    addGuestProgress: unused,
    added: () => null,
    restore: jest.fn(async () => ({ ok: true, progress: NOTHING }) as const),
    signOut: jest.fn(async () => true),
    deleteAccount: jest.fn(async () => 'not_requested' as const),
    deletionRequested: () => false,
    isOwnAccount: () => false,
    startFresh: jest.fn(async () => true),
    watch: () => () => undefined,
  } satisfies AccountSwitch;
}

async function enter(accountSwitch: AccountSwitch, onSignedIn = jest.fn()) {
  const fake = fakeAccount({ kind: 'guest', userId: '11111111-1111-4111-8111-111111111111' });
  await renderWithTheme(
    <SignIn
      account={fake.account}
      accountSwitch={accountSwitch}
      clock={() => 1_800_000_000_000}
      onClose={jest.fn()}
      onSignedIn={onSignedIn}
      onDone={jest.fn()}
    />,
  );
  await fireEvent.changeText(screen.getByTestId('sign-in-email'), 'dana@example.com');
  await fireEvent.press(screen.getByTestId('sign-in-send'));
  await fireEvent.changeText(await screen.findByTestId('sign-in-code'), '123456');
  await fireEvent.press(screen.getByTestId('sign-in-confirm'));
  return onSignedIn;
}

describe('the phone’s progress cannot be read at sign-in (D81)', () => {
  it('says so in the approved words, stays on the code step and signs nothing in', async () => {
    const accountSwitch = switchThat(async () => ({ ok: false, code: 'progress_unreadable' }));
    const onSignedIn = await enter(accountSwitch);
    expect(await screen.findByTestId('sign-in-code-error')).toHaveTextContent(TEXT);
    expect(st.signIn.progressUnreadable).toBe(TEXT);
    expect(screen.queryByTestId('sign-in-guest')).toBeNull();
    expect(screen.queryByTestId('sign-in-different')).toBeNull();
    expect(onSignedIn).not.toHaveBeenCalled();
    expect(accountSwitch.restore).not.toHaveBeenCalled();
  });

  it.each(['wrong_code', 'offline', 'unknown'] as const)(
    'the "%s" error keeps its own text',
    async (code) => {
      await enter(switchThat(async () => ({ ok: false, code })));
      expect(await screen.findByTestId('sign-in-code-error')).toHaveTextContent(st.errors[code]);
      expect(screen.queryByText(TEXT)).toBeNull();
    },
  );
});
