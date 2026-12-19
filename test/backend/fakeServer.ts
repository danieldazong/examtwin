/*
 * A fake Supabase for tests: it answers the few requests the app makes, so the real Supabase
 * library runs against it without any network. Every value is made up.
 */

export const FAKE_URL = 'https://backend.test';
export const FAKE_KEY = 'sb_publishable_fake';

export interface RecordedRequest {
  readonly method: string;
  /** Path and query, without the host. */
  readonly path: string;
  readonly origin: string;
  readonly body: unknown;
  readonly headers: Headers;
}

interface FakeAnswer {
  readonly status: number;
  readonly body: unknown;
}

interface FakeUser {
  id: string;
  email: string;
  is_anonymous: boolean;
}

/** An error as the auth server sends it. */
export const authError = (status: number, code: string): FakeAnswer => ({
  status,
  body: { code, error_code: code, msg: `server text for ${code}` },
});

export function createFakeServer() {
  const requests: RecordedRequest[] = [];
  const profiles = new Map<string, Record<string, unknown>>();
  /** Answers that replace the normal one, by "METHOD /path" without the query. */
  const overrides = new Map<string, FakeAnswer>();
  let offline = false;
  let users = 0;
  let tokens = 0;
  let current: FakeUser | null = null;
  let pendingEmail: string | null = null;

  function session() {
    tokens += 1;
    return {
      access_token: `eyJaccess.secret.${tokens}`,
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      refresh_token: `refresh-secret-${tokens}`,
      user: { ...current, aud: 'authenticated', app_metadata: {}, user_metadata: {} },
    };
  }

  function answer(key: string, request: RecordedRequest): FakeAnswer {
    const body = (request.body ?? {}) as Record<string, unknown>;
    switch (key) {
      case 'POST /auth/v1/signup':
        users += 1;
        current = {
          id: `${String(users).repeat(8)}-1111-4111-8111-111111111111`,
          email: '',
          is_anonymous: true,
        };
        return { status: 200, body: session() };
      case 'PUT /auth/v1/user':
        pendingEmail = String(body.email);
        return { status: 200, body: { ...current, new_email: pendingEmail } };
      case 'POST /auth/v1/verify':
        if (body.token !== '123456') return authError(403, 'otp_expired');
        if (current !== null)
          current = { ...current, email: pendingEmail ?? '', is_anonymous: false };
        return { status: 200, body: session() };
      case 'POST /auth/v1/token':
        return { status: 200, body: session() };
      case 'GET /rest/v1/profiles': {
        const found = current === null ? undefined : profiles.get(current.id);
        return { status: 200, body: found === undefined ? [] : [{ id: found.id }] };
      }
      case 'POST /rest/v1/profiles':
        profiles.set(String(body.id), body);
        return { status: 201, body: null };
      default:
        throw new Error(`the fake server does not know ${key}`);
    }
  }

  const fetchFake: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const request: RecordedRequest = {
      method: init?.method ?? 'GET',
      path: `${url.pathname}${url.search}`,
      origin: url.origin,
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : null,
      headers: new Headers(init?.headers),
    };
    requests.push(request);
    if (offline) throw new TypeError('Network request failed');
    const key = `${request.method} ${url.pathname}`;
    const { status, body } = overrides.get(key) ?? answer(key, request);
    return new Response(body === null ? null : JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json', 'x-supabase-api-version': '2024-01-01' },
    });
  };

  return {
    fetch: fetchFake,
    requests,
    profiles,
    /** Requests by "METHOD /path", without the query. */
    count: (key: string) =>
      requests.filter((r) => `${r.method} ${r.path.split('?')[0]}` === key).length,
    last: (key: string) =>
      requests.filter((r) => `${r.method} ${r.path.split('?')[0]}` === key).at(-1),
    setOffline(value: boolean) {
      offline = value;
    },
    override(key: string, value: FakeAnswer | null) {
      if (value === null) overrides.delete(key);
      else overrides.set(key, value);
    },
  };
}
