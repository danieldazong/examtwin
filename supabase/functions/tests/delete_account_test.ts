import assert from 'node:assert/strict';

import { deleteAccount } from '../delete-account/handler.ts';

/*
 * The real function and the real Supabase library against a fake sign-in server. No network and no key:
 * every value here is made up. Run in CI (docs/TESTING.md).
 */

const URL_BASE = 'https://backend.test';
const SERVER_KEY = 'made-up-server-key';
const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const TOKEN_A = 'made-up-token-of-a';
const EMAIL_A = 'a@example.com';

const environment = (values: Record<string, string>) => ({ get: (name: string) => values[name] });
const ENV = environment({ SUPABASE_URL: URL_BASE, SUPABASE_SERVICE_ROLE_KEY: SERVER_KEY });

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'x-supabase-api-version': '2024-01-01' },
  });
const authError = (status: number, code: string) =>
  json(status, { code, message: `server text about ${EMAIL_A}` });

interface FakeOptions {
  /** Replaces the answer to "who has this token?". */
  readonly whoIs?: () => Response;
  /** Replaces the answer to a deletion. */
  readonly onDelete?: () => Response;
}

function fakeServer(options: FakeOptions = {}) {
  const users = new Set([USER_A, USER_B]);
  const requests: { method: string; path: string; authorization: string | null }[] = [];
  const fetcher: typeof fetch = (input, init) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    const method = init?.method ?? 'GET';
    const authorization = headers.get('authorization');
    requests.push({ method, path: url.pathname, authorization });
    assert.equal(url.origin, URL_BASE);
    const respond = () => {
      if (method === 'GET' && url.pathname === '/auth/v1/user') {
        if (options.whoIs !== undefined) return options.whoIs();
        if (authorization !== `Bearer ${TOKEN_A}`) return authError(403, 'bad_jwt');
        return users.has(USER_A)
          ? json(200, { id: USER_A, email: EMAIL_A, aud: 'authenticated' })
          : authError(403, 'user_not_found');
      }
      const target = /^\/auth\/v1\/admin\/users\/([0-9a-f-]+)$/.exec(url.pathname)?.[1];
      if (target !== undefined) {
        // Only the server's key may do this.
        assert.equal(authorization, `Bearer ${SERVER_KEY}`);
        // The library looks the user up before it deletes them.
        if (method === 'GET') {
          return users.has(target) ? json(200, { id: target }) : authError(404, 'user_not_found');
        }
        assert.equal(method, 'DELETE');
        if (options.onDelete !== undefined) return options.onDelete();
        return users.delete(target) ? json(200, {}) : authError(404, 'user_not_found');
      }
      throw new Error(`the fake server does not know ${method} ${url.pathname}`);
    };
    return new Promise((resolve) => resolve(respond()));
  };
  return {
    users,
    fetcher,
    requests,
    deletions: () => requests.filter(({ method }) => method === 'DELETE'),
  };
}

const call = (token: string | null, init: RequestInit = {}, query = '') =>
  new Request(`${URL_BASE}/functions/v1/delete-account${query}`, {
    method: 'POST',
    ...init,
    headers: {
      ...(token === null ? {} : { authorization: `Bearer ${token}` }),
      ...(init.headers as Record<string, string> | undefined),
    },
  });

/** Everything written to the console while `work` runs. */
async function logsOf(work: () => Promise<void>): Promise<string> {
  const lines: string[] = [];
  const names = ['log', 'info', 'warn', 'error', 'debug'] as const;
  const before = names.map((name) => console[name]);
  for (const name of names)
    console[name] = (...parts: unknown[]) => void lines.push(parts.join(' '));
  try {
    await work();
  } finally {
    names.forEach((name, i) => (console[name] = before[i]!));
  }
  return lines.join('\n');
}

Deno.test('deletes the caller, and nobody else', async () => {
  const server = fakeServer();
  const response = await deleteAccount(call(TOKEN_A), ENV, server.fetcher);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { deleted: true });
  assert.deepEqual([...server.users], [USER_B]);
});

Deno.test('never takes a user id from the body, the address or another header', async () => {
  const server = fakeServer();
  const ids = { id: USER_B, user_id: USER_B, userId: USER_B, sub: USER_B };
  const request = call(
    TOKEN_A,
    {
      body: JSON.stringify(ids),
      headers: { 'content-type': 'application/json', 'x-user-id': USER_B },
    },
    `?user_id=${USER_B}&id=${USER_B}`,
  );
  const response = await deleteAccount(request, ENV, server.fetcher);
  assert.equal(response.status, 200);
  // The body was not even read.
  assert.equal(request.bodyUsed, false);
  assert.deepEqual([...server.users], [USER_B]);
  assert.deepEqual(
    server.deletions().map(({ path }) => path),
    [`/auth/v1/admin/users/${USER_A}`],
  );
});

Deno.test('refuses a request without a token, and asks nobody', async () => {
  for (const authorization of [undefined, '', 'Bearer', 'Bearer ', 'Basic abc', TOKEN_A]) {
    const server = fakeServer();
    const headers: Record<string, string> = authorization === undefined ? {} : { authorization };
    const response = await deleteAccount(call(null, { headers }), ENV, server.fetcher);
    assert.equal(response.status, 401);
    assert.deepEqual(server.requests, []);
  }
});

Deno.test('refuses a token that is not valid, and deletes nothing', async () => {
  for (const code of ['bad_jwt', 'session_not_found', 'session_expired', 'no_authorization']) {
    const server = fakeServer({
      whoIs: () => authError(code === 'no_authorization' ? 401 : 403, code),
    });
    const response = await deleteAccount(call('made-up-other-token'), ENV, server.fetcher);
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: 'not_signed_in' });
    assert.deepEqual(server.deletions(), []);
    assert.equal(server.users.size, 2);
  }
});

Deno.test('says "deleted" again when the account is already gone', async () => {
  const server = fakeServer();
  await deleteAccount(call(TOKEN_A), ENV, server.fetcher);
  const again = await deleteAccount(call(TOKEN_A), ENV, server.fetcher);
  assert.equal(again.status, 200);
  assert.deepEqual(await again.json(), { deleted: true });
  assert.equal(server.deletions().length, 1);
  // Two calls at the same moment: the second deletion finds nobody.
  const raced = fakeServer({ onDelete: () => authError(404, 'user_not_found') });
  assert.equal((await deleteAccount(call(TOKEN_A), ENV, raced.fetcher)).status, 200);
});

Deno.test('a failure is an error and never says "deleted"', async () => {
  const cases = [
    { status: 503, options: { whoIs: () => authError(500, 'unexpected_failure') } },
    {
      status: 503,
      options: {
        whoIs: () => {
          throw new TypeError('no connection');
        },
      },
    },
    { status: 500, options: { onDelete: () => authError(500, 'unexpected_failure') } },
    {
      status: 500,
      options: {
        onDelete: () => {
          throw new TypeError('no connection');
        },
      },
    },
  ];
  await logsOf(async () => {
    for (const { status, options } of cases) {
      const server = fakeServer(options);
      const response = await deleteAccount(call(TOKEN_A), ENV, server.fetcher);
      assert.equal(response.status, status);
      assert.equal('deleted' in (await response.json()), false);
      assert.equal(server.users.size, 2);
    }
  });
});

Deno.test('without its own settings it fails safely', async () => {
  await logsOf(async () => {
    for (const values of [
      { SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '' },
      { SUPABASE_URL: URL_BASE, SUPABASE_SERVICE_ROLE_KEY: '' },
      { SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: SERVER_KEY },
    ]) {
      const server = fakeServer();
      const response = await deleteAccount(call(TOKEN_A), environment(values), server.fetcher);
      assert.equal(response.status, 500);
      assert.deepEqual(server.requests, []);
    }
  });
});

Deno.test('answers only POST', async () => {
  for (const method of ['GET', 'DELETE', 'PUT', 'OPTIONS']) {
    const server = fakeServer();
    const response = await deleteAccount(call(TOKEN_A, { method }), ENV, server.fetcher);
    assert.equal(response.status, 405);
    assert.deepEqual(server.requests, []);
  }
});

Deno.test('no key, token, user id or email address in a log or an answer', async () => {
  const answers: string[] = [];
  const logs = await logsOf(async () => {
    for (const options of [
      {},
      { whoIs: () => authError(500, 'unexpected_failure') },
      { whoIs: () => authError(403, 'bad_jwt') },
      { onDelete: () => authError(500, 'unexpected_failure') },
    ]) {
      const server = fakeServer(options);
      const response = await deleteAccount(call(TOKEN_A), ENV, server.fetcher);
      answers.push(await response.text());
    }
  });
  assert.match(logs, /delete-account: delete_failed/);
  for (const secret of [SERVER_KEY, TOKEN_A, USER_A, EMAIL_A, 'server text']) {
    assert.equal(logs.includes(secret), false);
    assert.equal(answers.join('\n').includes(secret), false);
  }
});
