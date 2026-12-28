import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen } from '@testing-library/react-native';

import type { ServerAnswer, ServerPort } from '@/data/backend/serverPort';
import type { BackupStatus, SyncService } from '@/data/sync/syncService';
import { localClockTime, localTimeText, shortLocalDate } from '@/lib/dates';
import { AccountStateText, accountText } from '@/screens/settings/AccountStateText';
import { BackupLine, backupText } from '@/screens/settings/BackupLine';
import { devStrings } from '@/strings';

import { renderWithTheme } from '../components/renderWithTheme';
import { fakeAccount } from '../helpers/account';
import { localTime } from '../helpers/appServices';
import { renderApp } from './renderApp';

jest.mock('@react-native-community/datetimepicker', () => {
  // The native picker cannot run in Jest, and these tests do not use it.
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { __esModule: true, default: (props: object) => createElement(View, props) };
});

const NOW = localTime(2026, 12, 21, 10, 42);
const MINUTE = 60_000;
const USER = '11111111-1111-4111-8111-111111111111';
const GUEST = { kind: 'guest', userId: USER } as const;
const GUEST_TEXT =
  "You're using a guest account. Add your email to keep your progress if you change or lose your phone.";
const US = { locale: 'en-US', uses24HourClock: false };
const UK = { locale: 'en-GB', uses24HourClock: true };

/** The phone's 12/24-hour setting; null when the phone does not say. */
const mockClock: { uses24hourClock: boolean | null } = { uses24hourClock: false };
jest.mock('expo-localization', () => ({
  getCalendars: () => [{ uses24hourClock: mockClock.uses24hourClock }],
}));
afterEach(() => {
  mockClock.uses24hourClock = false;
});

/** A server that takes everything. */
function workingPort(overrides: Partial<ServerPort> = {}): ServerPort {
  const stored = async (rows: readonly { readonly id: string }[]): Promise<ServerAnswer> => ({
    ok: true,
    rows: rows.map(({ id }) => ({ id })),
  });
  return {
    userId: USER,
    addNew: (_table, rows) => stored(rows),
    addReports: async () => ({ ok: true, rows: [] }),
    removeCard: async () => ({ ok: true, rows: [] }),
    saveAttempts: stored,
    saveProfile: (row) => stored([row]),
    read: async () => ({ ok: true, rows: [] }),
    readChanged: async () => ({ ok: true, rows: [] }),
    ...overrides,
  };
}

async function open(
  serverPort: () => Promise<ServerPort | null>,
  initialUrl = '/settings',
  state: Parameters<typeof fakeAccount>[0] = GUEST,
) {
  const fake = fakeAccount(state);
  fake.serverPort.mockImplementation(serverPort);
  // The exam chosen on an earlier run is one change waiting to be sent.
  const app = await renderApp({
    account: fake.account,
    clock: () => NOW,
    seed: { examId: 'fake' },
    initialUrl,
  });
  return { app, fake };
}

describe('localClockTime', () => {
  it('is the local time on a 24-hour clock, with two digits each', () => {
    expect(localClockTime(localTime(2026, 12, 21, 10, 42))).toBe('10:42');
    expect(localClockTime(localTime(2026, 12, 21, 0, 5))).toBe('00:05');
    expect(localClockTime(localTime(2026, 12, 21, 23, 59, 59))).toBe('23:59');
  });
});

describe('the time and date as the device writes them', () => {
  const late = localTime(2026, 12, 20, 22, 15);
  it.each([
    ['a US phone', 'en-US', false, '10:15 PM'],
    ['a US phone set to 24 hours', 'en-US', true, '22:15'],
    ['a British phone', 'en-GB', true, '22:15'],
    ['a German phone', 'de-DE', true, '22:15'],
    ['a US phone that does not say', 'en-US', null, '10:15 PM'],
    ['a German phone that does not say', 'de-DE', null, '22:15'],
  ])('%s', (_name, locale, uses24HourClock, text) => {
    expect(localTimeText(late, { locale, uses24HourClock })).toBe(text);
  });

  it('midnight and noon', () => {
    expect(localTimeText(localTime(2026, 12, 20, 0, 5), US)).toBe('12:05 AM');
    expect(localTimeText(localTime(2026, 12, 20, 12, 0), US)).toBe('12:00 PM');
    expect(localTimeText(localTime(2026, 12, 20, 0, 5), UK)).toBe('00:05');
  });

  it('a short date, with the year only when it is another one', () => {
    expect(shortLocalDate(late, NOW, 'en-US')).toBe('Dec 20');
    expect(shortLocalDate(late, NOW, 'en-GB')).toBe('20 Dec');
    expect(shortLocalDate(late, localTime(2027, 1, 5), 'en-US')).toBe('Dec 20, 2026');
  });
});

describe('the wording of the backup line', () => {
  it.each<[string, BackupStatus, string | null]>([
    ['nothing to say', { kind: 'none' }, null],
    ['this minute', { kind: 'backed_up', at: NOW - 59_999 }, 'Backed up just now'],
    ['a clock that was set back', { kind: 'backed_up', at: NOW + MINUTE }, 'Backed up just now'],
    ['earlier today', { kind: 'backed_up', at: NOW - 2 * MINUTE }, 'Backed up today at 10:40 AM'],
    ['one change', { kind: 'waiting', count: 1 }, '1 change waiting to back up'],
    ['several changes', { kind: 'waiting', count: 3 }, '3 changes waiting to back up'],
    ['no connection', { kind: 'paused' }, 'Backup paused: no connection'],
    ['refused', { kind: 'failed', count: 2 }, 'Some changes could not be backed up (2)'],
  ])('%s', (_name, status, text) => {
    expect(backupText(status, NOW, US)).toBe(text);
  });

  it.each([
    [21, 0, 5, 'Backed up today at 12:05 AM', 'Backed up today at 00:05'],
    [20, 22, 15, 'Backed up yesterday at 10:15 PM', 'Backed up yesterday at 22:15'],
    [19, 22, 15, 'Backed up on Dec 19 at 10:15 PM', 'Backed up on 19 Dec at 22:15'],
  ])('December %s, %s:%s', (day, hour, minute, us, uk) => {
    const status: BackupStatus = {
      kind: 'backed_up',
      at: localTime(2026, 12, day, hour, minute),
    };
    expect(backupText(status, NOW, US)).toBe(us);
    expect(backupText(status, NOW, UK)).toBe(uk);
  });
});

describe('Settings > Account: the backup line', () => {
  it('a guest whose changes were sent sees it, under the guest text', async () => {
    await open(async () => workingPort());
    expect(await screen.findByText('Backed up just now')).toBeTruthy();
    expect(screen.getByTestId('settings-account-state')).toHaveTextContent(GUEST_TEXT);
  });

  it('counts what waits while a request is running', async () => {
    await open(() => new Promise(() => undefined));
    expect(await screen.findByText('1 change waiting to back up')).toBeTruthy();
  });

  it('says that there is no connection', async () => {
    await open(async () => null);
    expect(await screen.findByText('Backup paused: no connection')).toBeTruthy();
  });

  it('says how many changes were given up on', async () => {
    const { app, fake } = await open(async () => workingPort());
    expect(await screen.findByText('Backed up just now')).toBeTruthy();
    expect(screen.queryByTestId('settings-backup-retry')).toBeNull();
    app.raw.run(
      `UPDATE outbox SET status = 'failed', last_error = 'code_23514', failed_rounds = 1,
         failed_version = '9.8.7', next_attempt_at = ${NOW + 60 * MINUTE}`,
    );
    await app.unmount();
    // Opened again on the same phone, before the next round is due.
    await renderApp({
      account: fake.account,
      clock: () => NOW,
      database: { db: app.db, raw: app.raw },
      initialUrl: '/settings',
    });
    expect(await screen.findByText('Some changes could not be backed up (1)')).toBeTruthy();

    // "Try again" (D69): it is sent at once, and the button goes away.
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Backed up just now')).toBeTruthy();
    expect(screen.queryByTestId('settings-backup-retry')).toBeNull();
  });

  it('is not there without a backend', async () => {
    await renderApp({ seed: { examId: 'fake' }, initialUrl: '/settings' });
    expect(await screen.findByTestId('settings-account-state')).toHaveTextContent(
      'Guest: your progress is saved on this phone only',
    );
    expect(screen.queryByTestId('settings-backup')).toBeNull();
  });
});

describe('Settings > Account: "your progress is backed up" only when it is (PROMPT 025)', () => {
  const EMAIL = { kind: 'email', userId: USER, maskedEmail: 'd***@gmail.com' } as const;
  const FULL = 'Signed in as d***@gmail.com: your progress is backed up';
  const SHORT = 'Signed in as d***@gmail.com';
  const stateText = () => screen.getByTestId('settings-account-state');

  it('says it once everything was sent', async () => {
    await open(async () => workingPort(), '/settings', EMAIL);
    expect(await screen.findByText('Backed up just now')).toBeTruthy();
    expect(stateText()).toHaveTextContent(FULL);
  });

  it('not while a change waits', async () => {
    await open(() => new Promise(() => undefined), '/settings', EMAIL);
    expect(await screen.findByText('1 change waiting to back up')).toBeTruthy();
    expect(stateText()).toHaveTextContent(SHORT);
  });

  it('not while the backup is paused', async () => {
    await open(async () => null, '/settings', EMAIL);
    expect(await screen.findByText('Backup paused: no connection')).toBeTruthy();
    expect(stateText()).toHaveTextContent(SHORT);
  });

  it('not while a change failed, and again once Try again sent it', async () => {
    const { app, fake } = await open(async () => workingPort(), '/settings', EMAIL);
    expect(await screen.findByText('Backed up just now')).toBeTruthy();
    app.raw.run(
      `UPDATE outbox SET status = 'failed', last_error = 'code_23514', failed_rounds = 1,
         failed_version = '9.8.7', next_attempt_at = ${NOW + 60 * MINUTE}`,
    );
    await app.unmount();
    await renderApp({
      account: fake.account,
      clock: () => NOW,
      database: { db: app.db, raw: app.raw },
      initialUrl: '/settings',
    });
    expect(await screen.findByText('Some changes could not be backed up (1)')).toBeTruthy();
    expect(stateText()).toHaveTextContent(SHORT);
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Backed up just now')).toBeTruthy();
    expect(stateText()).toHaveTextContent(FULL);
  });

  it('claims nothing while there is nothing to say yet, and says it once a send succeeded', async () => {
    let status: BackupStatus = { kind: 'none' };
    const listeners = new Set<() => void>();
    const backup = {
      getStatus: () => status,
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    } as unknown as SyncService; // Only these two members are read by the component.
    await renderWithTheme(<AccountStateText state={EMAIL} backup={backup} />);
    expect(stateText()).toHaveTextContent(SHORT);
    await act(async () => {
      status = { kind: 'backed_up', at: NOW };
      for (const listener of listeners) listener();
    });
    expect(stateText()).toHaveTextContent(FULL);
    await act(async () => {
      status = { kind: 'none' };
      for (const listener of listeners) listener();
    });
    expect(stateText()).toHaveTextContent(SHORT);
  });

  it('follows the status as it changes, and a guest never gets the email text', () => {
    const at = { kind: 'backed_up', at: NOW } as const;
    expect(accountText(EMAIL, at)).toBe(FULL);
    // Nothing to say yet: the app does not know, so it claims nothing (PROMPT 025.1).
    expect(accountText(EMAIL, { kind: 'none' })).toBe(SHORT);
    expect(accountText(EMAIL, { kind: 'waiting', count: 2 })).toBe(SHORT);
    expect(accountText(EMAIL, { kind: 'paused' })).toBe(SHORT);
    expect(accountText(EMAIL, { kind: 'failed', count: 1 })).toBe(SHORT);
    expect(accountText(GUEST, at)).toBe(GUEST_TEXT);
    expect(accountText({ kind: 'signed_out' }, at)).toBe(GUEST_TEXT);
  });
});

describe('BackupLine over time', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('changes from "just now" to the time by itself, and follows the status', async () => {
    jest.useFakeTimers();
    let now = NOW;
    let status: BackupStatus = { kind: 'backed_up', at: NOW };
    const listeners = new Set<() => void>();
    const backup: SyncService = {
      start: () => () => undefined,
      stop: () => undefined,
      getStatus: () => status,
      subscribe(listener) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      retryFailed: () => undefined,
      diagnostics: () => ({
        pending: 0,
        sent: 0,
        failed: 0,
        lastSentAt: null,
        failures: [],
        failedChanges: [],
        paused: null,
      }),
      downloadDiagnostics: () => ({ lastFullAt: null, lastIncrementalAt: null, tables: [] }),
      restore: async () => ({ ok: false, problem: 'connection' }),
      onDownloaded: () => () => undefined,
    };
    await renderWithTheme(<BackupLine backup={backup} clock={() => now} />);
    expect(screen.getByText('Backed up just now')).toBeTruthy();
    now = NOW + MINUTE;
    await act(async () => {
      jest.advanceTimersByTime(30_000);
    });
    expect(screen.getByText('Backed up today at 10:42 AM')).toBeTruthy();
    // The user switches the phone to 24 hours.
    mockClock.uses24hourClock = true;
    await act(async () => {
      jest.advanceTimersByTime(30_000);
    });
    expect(screen.getByText('Backed up today at 10:42')).toBeTruthy();
    await act(async () => {
      status = { kind: 'waiting', count: 2 };
      for (const listener of listeners) listener();
    });
    expect(screen.getByText('2 changes waiting to back up')).toBeTruthy();
    await screen.unmount();
    expect(listeners.size).toBe(0);
  });
});

describe('Diagnostics: Outbox', () => {
  const value = (row: string) => screen.getByTestId(`outbox-${row}-value`).props.children as string;

  it('shows the counts, the last send, and failed events as type, code and count only', async () => {
    const { app } = await open(async () => workingPort(), '/dev/diagnostics');
    expect(await screen.findByTestId('outbox-diagnostics')).toBeTruthy();
    await fireEvent.press(screen.getByText(devStrings.runAgain));
    expect(value('pending')).toBe('0');
    expect(value('sent')).toBe('1');
    expect(value('failed')).toBe('0');
    expect(value('last')).toBe(new Date(NOW).toLocaleString());
    expect(value('failures')).toBe('None');
    expect(value('changes')).toBe('None');
    expect(value('state')).toBe('Working');

    const add = (n: number, code: string) =>
      app.raw.run(
        `INSERT INTO outbox (id, entity, operation, payload_json, status, created_at, attempt_count, last_error, failed_rounds, failed_version, next_attempt_at)
         VALUES ('${`eeeeeeee-0000-4000-8000-00000000010${n}`}', 'practice_answer', 'insert', '{"secret":"payload text"}', 'failed', ${NOW}, 3, '${code}', ${n === 3 ? 7 : n}, '9.8.7', ${n === 3 ? 'NULL' : NOW + n * MINUTE})`,
      );
    add(1, 'code_23514');
    add(2, 'code_23514');
    add(3, 'http_403');
    await fireEvent.press(screen.getByText(devStrings.runAgain));
    expect(value('failed')).toBe('3');
    expect(value('failures')).toBe(
      'practice.answer: code_23514 (2)\npractice.answer: http_403 (1)',
    );
    const time = (n: number) => new Date(NOW + n * MINUTE).toLocaleString();
    expect(value('changes').split('\n')).toEqual([
      `practice.answer: code_23514, round 1, next try after ${time(1)}`,
      `practice.answer: code_23514, round 2, next try after ${time(2)}`,
      'practice.answer: http_403, round 7, no automatic retry',
    ]);
    expect(screen.queryByText(/payload text/)).toBeNull();
  });

  it('says that nothing was ever sent', async () => {
    await open(async () => null, '/dev/diagnostics');
    expect(await screen.findByTestId('outbox-diagnostics')).toBeTruthy();
    await fireEvent.press(screen.getByText(devStrings.runAgain));
    expect(value('pending')).toBe('1');
    expect(value('last')).toBe('Never');
    expect(value('state')).toBe('Backup paused: no connection');
  });

  it('says that the server waits for its update, and nothing is marked failed', async () => {
    const saveProfile = async () =>
      ({ ok: false, kind: 'not_ready', code: 'code_pgrst204' }) as const;
    await open(async () => workingPort({ saveProfile }), '/dev/diagnostics');
    expect(await screen.findByTestId('outbox-diagnostics')).toBeTruthy();
    await fireEvent.press(screen.getByText(devStrings.runAgain));
    expect(value('state')).toBe('Backup paused: server update pending');
    expect(value('pending')).toBe('1');
    expect(value('failed')).toBe('0');
  });
});
