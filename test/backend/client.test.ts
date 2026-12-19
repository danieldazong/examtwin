import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { createBackendClient, REQUEST_TIMEOUT_MS } from '@/data/backend/client';

import { FAKE_KEY, FAKE_URL } from './fakeServer';

/* How the one Supabase client is set up (PROMPT 020, 4c). The library itself is replaced here. */

interface ClientOptions {
  readonly auth: object;
  readonly global: { readonly fetch: typeof fetch };
}
const mockCreateClient = jest.fn((_url: string, _key: string, _options: ClientOptions) => ({}));
jest.mock('@supabase/supabase-js', () => ({
  createClient: (...args: [string, string, ClientOptions]) => mockCreateClient(...args),
}));

type Network = (input: unknown, init?: RequestInit) => Promise<Response>;

const storage = { getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() } as never;

function setUp(network: Network) {
  const onContact = jest.fn();
  createBackendClient({
    url: FAKE_URL,
    publishableKey: FAKE_KEY,
    storage,
    fetch: network as typeof fetch,
    clock: () => 5000,
    onContact,
  });
  const call = mockCreateClient.mock.calls[0];
  if (call === undefined) throw new Error('no client was made');
  const [url, key, options] = call;
  return { url, key, options, onContact, request: options.global.fetch };
}

beforeEach(() => {
  mockCreateClient.mockClear();
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

describe('createBackendClient', () => {
  it('keeps and refreshes the session in the encrypted storage, and reads no links', () => {
    const { url, key, options } = setUp(jest.fn<Network>());
    expect([url, key]).toEqual([FAKE_URL, FAKE_KEY]);
    expect(options.auth).toEqual({
      storage,
      storageKey: 'examtwin.session',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    });
  });

  it('notes the time of successful answers only', async () => {
    const network = jest.fn<Network>();
    const { request, onContact } = setUp(network);
    network.mockResolvedValueOnce({ ok: false } as Response);
    await request(FAKE_URL);
    expect(onContact).not.toHaveBeenCalled();
    network.mockResolvedValueOnce({ ok: true } as Response);
    await request(FAKE_URL);
    expect(onContact).toHaveBeenCalledWith(5000);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('gives up on a request that gets no answer', async () => {
    const network = jest.fn<Network>(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    const { request } = setUp(network);
    const result = expect(request(FAKE_URL)).rejects.toThrow('aborted');
    jest.advanceTimersByTime(REQUEST_TIMEOUT_MS);
    await result;
  });
});
