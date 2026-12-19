import { describe, expect, it } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';

import type { BackendDiagnostics } from '@/data/backend/accountService';
import { devStrings } from '@/strings';

import { fakeAccount } from '../helpers/account';
import { localTime } from '../helpers/appServices';
import { renderApp } from './renderApp';

describe('Diagnostics: Backend', () => {
  const value = async (row: string) => {
    const element = await screen.findByTestId(`backend-${row}-value`);
    return element.props.children as string;
  };
  const open = async (result: BackendDiagnostics) => {
    const fake = fakeAccount({ kind: 'signed_out' });
    fake.diagnostics.mockResolvedValue(result);
    await renderApp({
      account: fake.account,
      seed: { examId: 'fake' },
      initialUrl: '/dev/diagnostics',
    });
    return fake;
  };

  it('shows a working guest', async () => {
    const at = localTime(2026, 12, 19, 10, 30);
    const fake = await open({
      offReason: null,
      keySafe: true,
      session: 'guest',
      userIdStart: '11111111',
      lastContactAt: at,
      profileReadable: true,
    });
    expect(await value('configured')).toBe('Yes');
    expect(await value('key')).toBe(devStrings.pass);
    expect(await value('session')).toBe('Guest');
    expect(await value('user')).toBe('11111111');
    expect(await value('contact')).toBe(new Date(at).toLocaleString());
    expect(await value('profile')).toBe(devStrings.pass);
    // "Run again" checks the backend again.
    await fireEvent.press(screen.getByText(devStrings.runAgain));
    expect(fake.diagnostics).toHaveBeenCalledTimes(2);
  });

  it('shows an email session with no contact and an unreadable profile', async () => {
    await open({
      offReason: null,
      keySafe: true,
      session: 'email',
      userIdStart: '11111111',
      lastContactAt: null,
      profileReadable: false,
    });
    expect(await value('session')).toBe('Email');
    expect(await value('contact')).toBe('Not since the app was opened');
    expect(await value('profile')).toBe(devStrings.fail);
  });

  it.each([
    ['not_configured', null, 'Cloud backup: not configured', 'Not checked'],
    ['server_key', false, 'Server key detected: remove it', 'FAIL'],
    ['invalid_url', true, 'No: the address must start with https://', 'PASS'],
  ] as const)('says why it is off: %s', async (offReason, keySafe, configured, key) => {
    await open({
      offReason,
      keySafe,
      session: 'none',
      userIdStart: null,
      lastContactAt: null,
      profileReadable: false,
    });
    expect(await value('configured')).toBe(configured);
    expect(await value('key')).toBe(key);
    expect(await value('session')).toBe('None');
    expect(await value('user')).toBe('None');
    expect(await value('profile')).toBe('Not checked');
  });
});
