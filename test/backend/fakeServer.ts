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

type Row = Record<string, unknown>;

/** A database error as PostgREST sends it. The message quotes the row, as the real one may. */
export const databaseError = (status: number, code: string): FakeAnswer => ({
  status,
  body: { code, message: `server text for ${code}`, details: 'Failing row contains', hint: null },
});

const TABLES = [
  'profiles',
  'attempts',
  'practice_answers',
  'flashcard_reviews',
  'personal_cards',
] as const;
export type FakeTable = (typeof TABLES)[number];

/** PostgREST writes "+00:00" where the app wrote "Z". */
const asStored = (row: Row): Row =>
  Object.fromEntries(
    Object.entries(row).map(([name, value]) => [
      name,
      typeof value === 'string' && /^\d{4}-\d\d-\d\dT.*Z$/.test(value)
        ? value.replace('Z', '+00:00')
        : value,
    ]),
  );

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
  const tables: Record<FakeTable, Map<string, Row>> = {
    profiles,
    attempts: new Map(),
    practice_answers: new Map(),
    flashcard_reviews: new Map(),
    personal_cards: new Map(),
  };
  /** Rows the database refuses, as a constraint would: the answer for the whole request, or null. */
  let refuse: (table: FakeTable, row: Row) => FakeAnswer | null = () => null;
  /** Runs once, after the next matching request arrived and before it is answered. */
  const interruptions = new Map<string, () => void | Promise<void>>();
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

  /** The rows a query may see: the user's own (Row Level Security), narrowed by its filters. */
  function select(table: FakeTable, query: URLSearchParams): Row[] {
    const own = table === 'profiles' ? 'id' : 'user_id';
    return [...tables[table].values()].filter((row) => {
      if (row[own] !== current?.id) return false;
      return [...query].every(([name, filter]) => {
        if (['select', 'columns', 'on_conflict', 'limit'].includes(name)) return true;
        if (filter.startsWith('eq.')) return String(row[name]) === filter.slice(3);
        if (filter === 'is.null') return row[name] === null || row[name] === undefined;
        const list = /^in\.\((.*)\)$/.exec(filter)?.[1];
        if (list !== undefined) return list.split(',').includes(String(row[name]));
        throw new Error(`the fake server does not know the filter ${name}=${filter}`);
      });
    });
  }

  /** The rules of the real tables that matter to the app: owner, repeats and revisions (D61). */
  function write(table: FakeTable, request: RecordedRequest, query: URLSearchParams): FakeAnswer {
    const guarded = table === 'profiles' || table === 'attempts';
    const newer = (old: Row, next: Row) => !guarded || Number(next.revision) > Number(old.revision);
    const written: Row[] = [];
    if (request.method === 'PATCH') {
      const changes = asStored(request.body as Row);
      for (const old of select(table, query)) {
        const problem = refuse(table, { ...old, ...changes });
        if (problem !== null) return problem;
        if (newer(old, changes)) written.push({ ...old, ...changes });
      }
    } else {
      const skipRepeats = (request.headers.get('prefer') ?? '').includes('ignore-duplicates');
      const sent = (Array.isArray(request.body) ? request.body : [request.body]) as Row[];
      for (const row of sent.map(asStored)) {
        if (row[table === 'profiles' ? 'id' : 'user_id'] !== current?.id) {
          return databaseError(403, '42501');
        }
        const problem = refuse(table, row);
        if (problem !== null) return problem;
        const old = tables[table].get(String(row.id));
        if (old !== undefined && !skipRepeats && !guarded && table !== 'personal_cards') {
          return databaseError(403, '42501');
        }
        if (old === undefined || (!skipRepeats && newer(old, row)))
          written.push({ ...old, ...row });
      }
    }
    for (const row of written) tables[table].set(String(row.id), row);
    const returned = query.has('select') ? written.map(({ id }) => ({ id })) : null;
    return { status: request.method === 'PATCH' ? 200 : 201, body: returned };
  }

  function answerTable(table: FakeTable, request: RecordedRequest): FakeAnswer {
    const query = new URL(request.path, FAKE_URL).searchParams;
    if (request.method !== 'GET') return write(table, request, query);
    const columns = (query.get('select') ?? '').split(',');
    const found = select(table, query).map((row) =>
      Object.fromEntries(columns.map((name) => [name, row[name] ?? null])),
    );
    return { status: 200, body: found };
  }

  function answer(key: string, request: RecordedRequest): FakeAnswer {
    const table = TABLES.find((name) => key.endsWith(` /rest/v1/${name}`));
    if (table !== undefined) return answerTable(table, request);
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
    const interruption = interruptions.get(key);
    interruptions.delete(key);
    await interruption?.();
    return new Response(body === null ? null : JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json', 'x-supabase-api-version': '2024-01-01' },
    });
  };

  return {
    fetch: fetchFake,
    requests,
    profiles,
    tables,
    refuse(rule: (table: FakeTable, row: Row) => FakeAnswer | null) {
      refuse = rule;
    },
    /** `work` runs once while the next such request is on its way: it is stored, not yet answered. */
    whileSending(key: string, work: () => void | Promise<void>) {
      interruptions.set(key, work);
    },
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
