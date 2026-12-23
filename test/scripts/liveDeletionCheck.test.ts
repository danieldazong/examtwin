import { describe, expect, it, jest } from '@jest/globals';

import {
  errorCode,
  isPublishableKey,
  projectRef,
  run,
  type LiveCheckDeps,
} from '../../scripts/live-deletion-check.cjs';

/*
 * PROMPT 023.2 item 2: the owner's live check. These tests never use a network: fetch is a fake. They
 * show that it refuses before sending anything, and that it never prints a token or a key.
 */

const REF = 'abcdefghijklmnopqrst';
const URL = `https://${REF}.supabase.co`;
const KEY = 'sb_publishable_FAKEKEYFAKEKEY';
const ACCESS = 'eyJ.ACCESS-TOKEN-SECRET.sig';
const REFRESH = 'REFRESH-TOKEN-SECRET';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const NOW = Date.UTC(2026, 11, 23, 9);

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

function setUp(
  options: {
    env?: Record<string, string | undefined>;
    typed?: string;
    user?: Response;
    refresh?: Response;
  } = {},
) {
  const printed: string[] = [];
  const sent: { url: string; init: RequestInit }[] = [];
  const fetch = jest.fn(async (url: string, init: RequestInit) => {
    sent.push({ url, init });
    if (url.endsWith('/auth/v1/signup')) {
      return answer(200, {
        access_token: ACCESS,
        refresh_token: REFRESH,
        expires_at: NOW / 1000 + 3600,
        user: { id: USER_ID },
      });
    }
    if (url.endsWith('/auth/v1/user')) {
      return (
        options.user ??
        answer(403, {
          code: 403,
          error_code: 'user_not_found',
          msg: 'User from sub claim in JWT does not exist',
        })
      );
    }
    return (
      options.refresh ??
      answer(400, {
        code: 400,
        error_code: 'refresh_token_not_found',
        msg: 'Invalid Refresh Token: Refresh Token Not Found',
      })
    );
  });
  const answers = [options.typed ?? REF, ''];
  const deps: LiveCheckDeps = {
    env: options.env ?? {
      EXPO_PUBLIC_SUPABASE_URL: URL,
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: KEY,
    },
    fetch,
    ask: async () => answers.shift() ?? '',
    print: (line) => printed.push(line),
    now: () => NOW + 60_000,
  };
  return { deps, printed, sent, fetch };
}

const base64url = (value: object) =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const SERVICE_JWT = `eyJhbGciOiJIUzI1NiJ9.${base64url({ role: 'service_role' })}.sig`;
const ANON_JWT = `eyJhbGciOiJIUzI1NiJ9.${base64url({ role: 'anon' })}.sig`;

describe('the live deletion check refuses before sending anything', () => {
  it.each([
    ['a missing URL', { EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: KEY }],
    ['a missing key', { EXPO_PUBLIC_SUPABASE_URL: URL }],
    [
      'a secret key',
      { EXPO_PUBLIC_SUPABASE_URL: URL, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_FAKE' },
    ],
    [
      'a service role key',
      { EXPO_PUBLIC_SUPABASE_URL: URL, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: SERVICE_JWT },
    ],
    [
      'a URL that is not a hosted project',
      {
        EXPO_PUBLIC_SUPABASE_URL: 'https://example.com',
        EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: KEY,
      },
    ],
    [
      'a URL without https',
      {
        EXPO_PUBLIC_SUPABASE_URL: `http://${REF}.supabase.co`,
        EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: KEY,
      },
    ],
  ])('%s', async (_, env) => {
    const { deps, printed, fetch } = setUp({ env });
    expect(await run(deps)).toBe(2);
    expect(fetch).not.toHaveBeenCalled();
    expect(printed.join('\n')).toMatch(/^Refused: /);
    expect(printed.join('\n')).not.toContain('sb_secret_FAKE');
  });

  it.each([
    ['another project ref', 'zzzzzzzzzzzzzzzzzzzz'],
    ['nothing', ''],
  ])('when the owner types %s', async (_, typed) => {
    const { deps, printed, fetch } = setUp({ typed });
    expect(await run(deps)).toBe(2);
    expect(fetch).not.toHaveBeenCalled();
    expect(printed).toEqual([
      'Refused: .env does not point to the project ref you typed. Nothing was sent.',
    ]);
  });
});

describe('the live deletion check', () => {
  it('makes one anonymous user, waits, then asks (a) and (b), and prints status and code only', async () => {
    const { deps, printed, sent } = setUp({ typed: ` ${REF.toUpperCase()} ` });
    expect(await run(deps)).toBe(0);
    expect(sent.map((s) => `${s.init.method} ${s.url}`)).toEqual([
      `POST ${URL}/auth/v1/signup`,
      `GET ${URL}/auth/v1/user`,
      `POST ${URL}/auth/v1/token?grant_type=refresh_token`,
    ]);
    expect(sent[1]!.init.headers).toEqual({ apikey: KEY, Authorization: `Bearer ${ACCESS}` });
    expect(JSON.parse(String(sent[2]!.init.body))).toEqual({ refresh_token: REFRESH });
    expect(printed).toContain(`Anonymous user made. User ID: ${USER_ID}`);
    expect(printed).toContain('Access token still valid now: yes');
    expect(printed).toContain('(a) GET /auth/v1/user:   HTTP 403, error code user_not_found');
    expect(printed).toContain(
      '(b) token refresh:       HTTP 400, error code refresh_token_not_found',
    );
    const all = printed.join('\n');
    for (const secret of [KEY, ACCESS, REFRESH, 'sb_publishable_'])
      expect(all).not.toContain(secret);
  });

  it('says so when the user was not deleted, and never prints the new tokens', async () => {
    const { deps, printed } = setUp({
      user: answer(200, { id: USER_ID }),
      refresh: answer(200, {
        access_token: 'NEW-ACCESS-SECRET',
        refresh_token: 'NEW-REFRESH-SECRET',
      }),
    });
    expect(await run(deps)).toBe(0);
    expect(printed).toContain('(a) GET /auth/v1/user:   HTTP 200, error code (none)');
    expect(printed.at(-1)).toMatch(/still knows this user/);
    expect(printed.join('\n')).not.toMatch(/SECRET/);
  });

  it('stops when the anonymous user cannot be made', async () => {
    const { deps, printed, fetch } = setUp();
    fetch.mockResolvedValueOnce(answer(422, { error_code: 'anonymous_provider_disabled' }));
    expect(await run(deps)).toBe(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(printed).toEqual([
      'Could not make an anonymous user: HTTP 422 anonymous_provider_disabled',
    ]);
  });
});

describe('its small parts', () => {
  it('reads the project ref of a hosted URL only', () => {
    expect(projectRef(URL)).toBe(REF);
    expect(projectRef(`${URL}/`)).toBe(REF);
    expect(projectRef('https://backend.test')).toBeNull();
    expect(projectRef(`${URL}/rest/v1`)).toBeNull();
    expect(projectRef(undefined)).toBeNull();
  });

  it('accepts publishable and anon keys only', () => {
    expect(isPublishableKey(KEY)).toBe(true);
    expect(isPublishableKey(ANON_JWT)).toBe(true);
    expect(isPublishableKey(SERVICE_JWT)).toBe(false);
    expect(isPublishableKey('sb_secret_FAKE')).toBe(false);
    expect(isPublishableKey('')).toBe(false);
  });

  it('takes the error code from either answer shape', () => {
    expect(errorCode({ code: 403, error_code: 'user_not_found' })).toBe('user_not_found');
    expect(errorCode({ code: 'bad_jwt' })).toBe('bad_jwt');
    expect(errorCode({ error: 'invalid_grant' })).toBe('invalid_grant');
    expect(errorCode(null)).toBeNull();
  });
});
