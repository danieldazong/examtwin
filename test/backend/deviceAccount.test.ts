import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { AppState, type AppStateStatus } from 'react-native';

import { createFakeServer, FAKE_KEY, FAKE_URL } from './fakeServer';

/* The real phone wiring: which store gets what, and the phone's app state. Native parts are mocked. */

const mockSecure = new Map<string, string>();
const mockPlain = new Map<string, string>();
const mockSecureOptions: unknown[] = [];

jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'this-device-only',
  getItemAsync: async (name: string) => mockSecure.get(name) ?? null,
  setItemAsync: async (name: string, value: string, options: unknown) => {
    mockSecureOptions.push(options);
    mockSecure.set(name, value);
  },
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (name: string) => mockPlain.get(name) ?? null,
    setItem: async (name: string, value: string) => void mockPlain.set(name, value),
    removeItem: async (name: string) => void mockPlain.delete(name),
  },
}));
jest.mock('expo-crypto', () => ({
  getRandomBytes: (count: number) => Uint8Array.from({ length: count }, (_, i) => i + 1),
}));

// Imported after the mocks above are registered (jest.mock is hoisted).
/* eslint-disable import/first */
import { createDeviceAccountService } from '@/data/backend/deviceAccount';
/* eslint-enable import/first */

const realFetch = globalThis.fetch;
const settle = async () => {
  for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

beforeEach(() => {
  mockSecure.clear();
  mockPlain.clear();
  AppState.currentState = 'active';
});
afterEach(() => {
  delete process.env.EXPO_PUBLIC_SUPABASE_URL;
  delete process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  globalThis.fetch = realFetch;
});

describe('the account service on the phone', () => {
  it('is off without settings and listens to nothing', () => {
    const listen = jest.spyOn(AppState, 'addEventListener');
    const account = createDeviceAccountService(() => 0);
    account.start(() => ({ fieldId: 'fakefield', currentExamId: null, examDate: null }));
    expect(account.getState()).toEqual({ kind: 'off', reason: 'not_configured' });
    expect(listen).not.toHaveBeenCalled();
    listen.mockRestore();
  });

  it('keeps the key in secure storage on this phone only, and the rest encrypted', async () => {
    process.env.EXPO_PUBLIC_SUPABASE_URL = FAKE_URL;
    process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = FAKE_KEY;
    globalThis.fetch = createFakeServer().fetch;
    const remove = jest.fn<() => void>();
    const watchers: ((state: AppStateStatus) => void)[] = [];
    const listen = jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, watcher) => {
      watchers.push(watcher as (state: AppStateStatus) => void);
      return { remove } as unknown as ReturnType<typeof AppState.addEventListener>;
    });

    const account = createDeviceAccountService(() => 0);
    const stop = account.start(() => ({
      fieldId: 'fakefield',
      currentExamId: null,
      examDate: null,
    }));
    await settle();
    expect(account.getState().kind).toBe('guest');
    expect([...mockSecure.values()].join()).toMatch(/^[0-9a-f]{64}$/);
    expect([...mockPlain.values()].join()).toMatch(/^v1:/);
    expect(mockSecureOptions).toEqual([{ keychainAccessible: 'this-device-only' }]);

    expect(watchers).toHaveLength(1);
    // Every state but "active" counts as the background.
    expect(() => watchers[0]?.('inactive')).not.toThrow();
    stop();
    expect(remove).toHaveBeenCalledTimes(1);
    listen.mockRestore();
  });
});
