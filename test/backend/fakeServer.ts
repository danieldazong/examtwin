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

/** What a user may fill in on a question report (D82). The server sets user_id and the times. */
const REPORT_COLUMNS = new Set([
  'id',
  'exam_id',
  'question_id',
  'reason',
  'comment',
  'content_version',
]);
/** Reports per user in any 24 hours, as the real trigger counts them. */
export const FAKE_REPORT_LIMIT = 20;
const DAY_MS = 24 * 60 * 60_000;

/** The real server's answer over the limit: SQLSTATE PT400, HTTP 400, its fixed message. */
export const reportLimitError = (): FakeAnswer => ({
  status: 400,
  body: { code: 'PT400', message: 'question_report_limit', details: null, hint: null },
});

/** A stored report, with what the server added. */
export interface StoredReport extends Row {
  readonly id: string;
  readonly user_id: string;
  /** The server's time, in epoch ms. */
  readonly created_at: number;
}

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

/** Compares two of the server's times, microseconds included. */
function compareTimes(a: unknown, b: string): number {
  const key = (text: string) => {
    const [, seconds = '', fraction = ''] = /^(.{19})\.?(\d*)/.exec(text) ?? [];
    return `${seconds}.${fraction.padEnd(6, '0')}`;
  };
  const [x, y] = [key(String(a)), key(b)];
  return x < y ? -1 : x > y ? 1 : 0;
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
  /** question_reports (D82): add-only, read by nobody but the owner. */
  const reports = new Map<string, StoredReport>();
  /** Rows the database refuses, as a constraint would: the answer for the whole request, or null. */
  let refuse: (table: FakeTable | 'question_reports', row: Row) => FakeAnswer | null = () => null;
  /** Runs once, after the next matching request arrived and before it is answered. */
  const interruptions = new Map<string, () => void | Promise<void>>();
  /** Answers that replace the normal one, by "METHOD /path" without the query. */
  const overrides = new Map<string, FakeAnswer>();
  let offline = false;
  let users = 0;
  let tokens = 0;
  /** Who makes the request being answered: several phones may use one server. */
  let current: FakeUser | null = null;
  /** Users by access token and by refresh token. */
  const byToken = new Map<string, FakeUser>();
  /** Emails waiting for a code to be linked to a user. */
  const pendingEmails = new Map<string, FakeUser>();
  /** Accounts that have an email. */
  const accounts = new Map<string, FakeUser>();
  /** Users whose deletion was asked for, and users that are deleted. */
  const deletionRequests = new Set<string>();
  const gone = new Set<string>();
  /** D77: how long new sessions last, access tokens past their time, refresh tokens taken back. */
  let lifetime = 3600;
  /**
   * Users whose access tokens are past their time, and users whose sessions were taken back. Both last until
   * the user signs in with a code again: a phone still running may refresh meanwhile, as a real one could.
   */
  const expiredUsers = new Set<string>();
  const revokedUsers = new Set<string>();
  /** The server's time for changed_at, and when each row was last stored (D66). */
  let serverNow = () => 1_800_000_000_000;
  const changedAt = new Map<string, string>();

  function newUser(email: string): FakeUser {
    users += 1;
    return {
      id: `${String(users).repeat(8)}-1111-4111-8111-111111111111`,
      email,
      is_anonymous: email === '',
    };
  }

  function session(user: FakeUser | null) {
    tokens += 1;
    const expiresAt = Math.floor(Date.now() / 1000) + lifetime;
    // Shaped like the real server's: supabase-js reads the expiry from it (setSession, D79).
    const access = [
      base64url({ alg: 'HS256', typ: 'JWT' }),
      base64url({ sub: user?.id ?? '', exp: expiresAt, role: 'authenticated', n: tokens }),
      base64url({ fake: 'signature' }),
    ].join('.');
    if (user !== null) {
      byToken.set(access, user);
      byToken.set(`refresh-secret-${tokens}`, user);
    }
    return {
      access_token: access,
      token_type: 'bearer',
      expires_in: lifetime,
      expires_at: expiresAt,
      refresh_token: `refresh-secret-${tokens}`,
      user: { ...user, aud: 'authenticated', app_metadata: {}, user_metadata: {} },
    };
  }

  /** Postgres writes microseconds. A row a test put in the table itself counts as stored just now. */
  function changeTime(table: FakeTable, row: Row): string {
    const key = `${table}/${String(row.id)}`;
    let at = changedAt.get(key);
    if (at === undefined) {
      at = new Date(serverNow()).toISOString().replace('Z', '000+00:00');
      changedAt.set(key, at);
    }
    return at;
  }

  /** As the delete-account function: the caller only, and with the user every row of theirs. */
  function deleteUser(id: string): void {
    gone.add(id);
    deletionRequests.delete(id);
    for (const [table, rows] of Object.entries(tables)) {
      for (const [key, row] of rows) {
        if (row[table === 'profiles' ? 'id' : 'user_id'] === id) rows.delete(key);
      }
    }
    for (const [email, user] of accounts) if (user.id === id) accounts.delete(email);
    for (const [key, report] of reports) if (report.user_id === id) reports.delete(key);
  }

  /**
   * As the real table and its trigger: a plain insert of the report columns only, by a signed-in user,
   * nothing returned. One request is stored whole or not at all: a repeated id refuses it (23505),
   * and so does passing 20 reports in 24 hours (PT400).
   */
  function answerReports(request: RecordedRequest): FakeAnswer {
    if (request.method !== 'POST') return databaseError(403, '42501');
    const query = new URL(request.path, FAKE_URL).searchParams;
    if (current === null || query.has('select')) return databaseError(403, '42501');
    if (gone.has(current.id)) return databaseError(409, '23503');
    const sent = (Array.isArray(request.body) ? request.body : [request.body]) as Row[];
    const now = serverNow();
    const added: StoredReport[] = [];
    for (const row of sent) {
      if (Object.keys(row).some((name) => !REPORT_COLUMNS.has(name))) {
        return databaseError(403, '42501');
      }
      const problem = refuse('question_reports', row);
      if (problem !== null) return problem;
      const id = String(row.id);
      if (reports.has(id) || added.some((report) => report.id === id)) {
        return databaseError(409, '23505');
      }
      const user = current.id;
      const recent =
        [...reports.values()].filter((r) => r.user_id === user && r.created_at > now - DAY_MS)
          .length + added.length;
      if (recent >= FAKE_REPORT_LIMIT) return reportLimitError();
      added.push({ ...row, id, user_id: user, created_at: now });
    }
    for (const report of added) reports.set(report.id, report);
    return { status: 201, body: null };
  }

  function answerDeletionRequest(request: RecordedRequest): FakeAnswer {
    const { user_id: id, ...rest } = request.body as Row;
    // The user may write nothing but the id, and only their own.
    if (Object.keys(rest).length > 0 || id !== current?.id) return databaseError(403, '42501');
    if (gone.has(String(id))) return databaseError(409, '23503');
    deletionRequests.add(String(id));
    return { status: 201, body: null };
  }

  /** The rows a query may see: the user's own (Row Level Security), narrowed by its filters. */
  function select(table: FakeTable, query: URLSearchParams): Row[] {
    const own = table === 'profiles' ? 'id' : 'user_id';
    const stored = [...tables[table].values()].map((row): Row =>
      query.has('order') ? { ...row, changed_at: changeTime(table, row) } : row,
    );
    const found = stored.filter((row) => {
      if (row[own] !== current?.id) return false;
      return [...query].every(([name, filter]) => {
        if (['select', 'columns', 'on_conflict', 'limit', 'order'].includes(name)) return true;
        if (filter.startsWith('eq.')) return String(row[name]) === filter.slice(3);
        if (filter.startsWith('neq.')) return String(row[name]) !== filter.slice(4);
        if (filter.startsWith('gte.')) return compareTimes(row[name], filter.slice(4)) >= 0;
        const after =
          /^\(changed_at\.gt\."([^"]+)",and\(changed_at\.eq\."([^"]+)",id\.gt\.([0-9a-f-]+)\)\)$/.exec(
            filter,
          );
        if (name === 'or' && after !== null) {
          const order = compareTimes(row.changed_at, after[1]!);
          return order > 0 || (order === 0 && String(row.id) > after[3]!);
        }
        if (filter === 'is.null') return row[name] === null || row[name] === undefined;
        const list = /^in\.\((.*)\)$/.exec(filter)?.[1];
        if (list !== undefined) return list.split(',').includes(String(row[name]));
        throw new Error(`the fake server does not know the filter ${name}=${filter}`);
      });
    });
    if (query.has('order')) {
      if (query.get('order') !== 'changed_at.asc,id.asc') throw new Error('unknown order');
      found.sort(
        (a, b) =>
          compareTimes(a.changed_at, String(b.changed_at)) ||
          (String(a.id) < String(b.id) ? -1 : 1),
      );
    }
    return found.slice(0, Number(query.get('limit') ?? Infinity));
  }

  /** The rules of the real tables that matter to the app: owner, repeats and revisions (D61). */
  function write(table: FakeTable, request: RecordedRequest, query: URLSearchParams): FakeAnswer {
    const guarded = table === 'profiles' || table === 'attempts';
    const newer = (old: Row, next: Row) => !guarded || Number(next.revision) > Number(old.revision);
    const written: Row[] = [];
    // Every row points to its user.
    if (current !== null && gone.has(current.id)) {
      return request.method === 'PATCH' ? { status: 200, body: [] } : databaseError(409, '23503');
    }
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
    for (const row of written) {
      tables[table].set(String(row.id), row);
      changedAt.delete(`${table}/${String(row.id)}`);
      changeTime(table, row);
    }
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
        return { status: 200, body: session(newUser('')) };
      case 'PUT /auth/v1/user': {
        const email = String(body.email);
        if (accounts.has(email)) return authError(422, 'email_exists');
        if (current !== null) pendingEmails.set(email, current);
        return { status: 200, body: { ...current, new_email: email } };
      }
      case 'POST /auth/v1/otp':
        // As Supabase answers for create_user: false when nobody has this email.
        if (body.create_user !== false) throw new Error('signing in must never make an account');
        return accounts.has(String(body.email))
          ? { status: 200, body: {} }
          : authError(422, 'otp_disabled');
      case 'POST /auth/v1/verify': {
        const email = String(body.email);
        const user = body.type === 'email_change' ? pendingEmails.get(email) : accounts.get(email);
        if (body.token !== '123456' || user === undefined) return authError(403, 'otp_expired');
        user.email = email;
        user.is_anonymous = false;
        revokedUsers.delete(user.id);
        expiredUsers.delete(user.id);
        accounts.set(email, user);
        return { status: 200, body: session(user) };
      }
      case 'POST /rest/v1/deletion_requests':
        return answerDeletionRequest(request);
      case 'POST /rest/v1/question_reports':
      case 'GET /rest/v1/question_reports':
      case 'PATCH /rest/v1/question_reports':
      case 'DELETE /rest/v1/question_reports':
        return answerReports(request);
      case 'POST /functions/v1/delete-account':
        // As the gateway (verify_jwt): a token past its time is refused before the function runs.
        if (current === null || expiredUsers.has(current.id)) {
          return { status: 401, body: { error: 'not_signed_in' } };
        }
        deleteUser(current.id);
        return { status: 200, body: { deleted: true } };
      case 'POST /auth/v1/token':
        // As the real server: a deleted user's tokens are gone, like taken-back ones (D77).
        if (
          revokedUsers.has(byToken.get(String(body.refresh_token))?.id ?? '') ||
          gone.has(byToken.get(String(body.refresh_token))?.id ?? '')
        ) {
          return authError(400, 'refresh_token_not_found');
        }
        return {
          status: 200,
          body: session(byToken.get(String(body.refresh_token)) ?? current),
        };
      case 'GET /auth/v1/user': {
        if (current === null || expiredUsers.has(current.id)) return authError(403, 'bad_jwt');
        if (gone.has(current.id)) return authError(403, 'user_not_found');
        return {
          status: 200,
          body: { ...current, aud: 'authenticated', app_metadata: {}, user_metadata: {} },
        };
      }
      case 'POST /auth/v1/logout':
        if (current !== null && gone.has(current.id)) return authError(403, 'user_not_found');
        return { status: 204, body: null };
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
    const token = (request.headers.get('authorization') ?? '').replace('Bearer ', '');
    current = byToken.get(token) ?? null;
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
    deletionRequests,
    /** The owner deletes an account by hand, days later. */
    deleteUser,
    /** Sessions made from now on last this many seconds. Under 90, the library refreshes at once. */
    setSessionLifetime(seconds: number) {
      lifetime = seconds;
    },
    /** Every user's access tokens are past their time, until that user signs in with a code again. */
    expireAccessTokens() {
      for (const user of byToken.values()) expiredUsers.add(user.id);
    },
    /** A user's sessions are taken back, until they sign in with a code again; the user still exists. */
    revokeSessions(userId: string) {
      revokedUsers.add(userId);
    },
    /** question_reports as the owner sees them in the dashboard (D82). */
    reports,
    refuse(rule: (table: FakeTable | 'question_reports', row: Row) => FakeAnswer | null) {
      refuse = rule;
    },
    /** `work` runs once while the next such request is on its way: it is stored, not yet answered. */
    whileSending(key: string, work: () => void | Promise<void>) {
      interruptions.set(key, work);
    },
    /** The server's clock, for changed_at. */
    setClock(clock: () => number) {
      serverNow = clock;
    },
    /** When a row was last stored, as the server writes it. */
    changedAt: (table: FakeTable, id: string) => changedAt.get(`${table}/${id}`),
    setChangedAt(table: FakeTable, id: string, at: string) {
      changedAt.set(`${table}/${id}`, at);
    },
    /** An account made on another phone. Returns its user id. */
    addAccount(email: string): string {
      const user = newUser(email);
      accounts.set(email, user);
      return user.id;
    },
    /** Requests by "METHOD /path", without the query. */
    /** The user a request's "Authorization: Bearer" token belongs to, or null. */
    userOf: (authorization: string | null) =>
      byToken.get((authorization ?? '').replace('Bearer ', ''))?.id ?? null,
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

/** base64url of a JSON value, as in a JSON Web Token. */
function base64url(value: object): string {
  return btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
