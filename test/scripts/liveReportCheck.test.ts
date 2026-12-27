import { describe, expect, it, jest } from '@jest/globals';

import { run, type LiveReportCheckDeps } from '../../scripts/live-report-check.cjs';

/*
 * PROMPT 024.2: the owner's live check of question_reports. These tests never use a network: fetch is a
 * fake that answers as the migration and PostgREST should. They show what it sends, that it refuses
 * before sending anything, that it always tries to delete its user, and that it prints no token, key or
 * server message.
 */

const REF = 'abcdefghijklmnopqrst';
const URL = `https://${REF}.supabase.co`;
const KEY = 'sb_publishable_FAKEKEYFAKEKEY';
const ACCESS = 'eyJ.ACCESS-TOKEN-SECRET.sig';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const SERVER_TEXT = 'SERVER-TEXT-Failing row contains';

function answer(status: number, body: unknown): Response {
  return new Response(body === null ? null : JSON.stringify(body), { status });
}

const dbError = (status: number, code: string, message = SERVER_TEXT) =>
  answer(status, { code, message, details: SERVER_TEXT, hint: null });

/** Answers as the real server should, unless a step is replaced. */
function setUp(options: { typed?: string; steps?: Partial<Record<string, Response>> } = {}) {
  const printed: string[] = [];
  const sent: { url: string; init: RequestInit }[] = [];
  let posts = 0;
  const step = (name: string, fallback: () => Response) => options.steps?.[name] ?? fallback();
  const fetch = jest.fn(async (url: string, init: RequestInit) => {
    sent.push({ url, init });
    if (url.endsWith('/auth/v1/signup')) {
      return answer(200, { access_token: ACCESS, refresh_token: 'R', user: { id: USER_ID } });
    }
    if (url.endsWith('/functions/v1/delete-account')) {
      return step('delete', () => answer(200, { deleted: true }));
    }
    if (init.method === 'GET') return step('read', () => dbError(403, '42501'));
    posts += 1;
    switch (posts) {
      case 1:
        return step('send', () => answer(201, null));
      case 2:
        return step('resend', () => dbError(409, '23505'));
      case 3:
        return step('other', () => dbError(403, '42501'));
      case 4:
        return step('twenty', () => answer(201, null));
      default:
        return step('limit', () => dbError(400, 'PT400', 'question_report_limit'));
    }
  });
  let n = 0;
  const answers = [options.typed ?? REF];
  const deps: LiveReportCheckDeps = {
    env: { EXPO_PUBLIC_SUPABASE_URL: URL, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: KEY },
    fetch,
    ask: async () => answers.shift() ?? '',
    print: (line) => printed.push(line),
    newId: () => `0a000000-0000-4000-8000-${String((n += 1)).padStart(12, '0')}`,
  };
  return { deps, printed, sent, fetch };
}

const bodyOf = (s: { init: RequestInit }) => JSON.parse(String(s.init.body)) as unknown;

describe('the live report check', () => {
  it('sends, resends, reads, tries another user_id, passes the limit, then deletes its user', async () => {
    const { deps, printed, sent } = setUp();
    expect(await run(deps)).toBe(0);
    const reports = `${URL}/rest/v1/question_reports`;
    expect(sent.map((s) => `${s.init.method} ${s.url}`)).toEqual([
      `POST ${URL}/auth/v1/signup`,
      `POST ${reports}`,
      `POST ${reports}`,
      `GET ${reports}?select=id`,
      `POST ${reports}`,
      `POST ${reports}`,
      `POST ${reports}`,
      `POST ${URL}/functions/v1/delete-account`,
    ]);
    // The same report twice; another user's id once; 19 more, then the 21st.
    expect(bodyOf(sent[1]!)).toEqual(bodyOf(sent[2]!));
    expect(bodyOf(sent[1]!)).toEqual([
      {
        id: '0a000000-0000-4000-8000-000000000001',
        exam_id: 'live-check',
        question_id: 'LIVE-CHECK-Q1',
        reason: 'other',
      },
    ]);
    expect(bodyOf(sent[4]!)).toEqual([expect.objectContaining({ user_id: expect.any(String) })]);
    expect(bodyOf(sent[5]!)).toHaveLength(19);
    expect(bodyOf(sent[6]!)).toHaveLength(1);
    // Every request after the sign-up is the throwaway user's, and returns no row.
    for (const s of sent.slice(1)) {
      expect(s.init.headers).toMatchObject({ apikey: KEY, Authorization: `Bearer ${ACCESS}` });
    }
    for (const s of sent.filter((r) => r.url === reports)) {
      expect(s.init.headers).toMatchObject({ Prefer: 'return=minimal' });
    }
    expect(printed).toEqual([
      `Anonymous user made. User ID: ${USER_ID}`,
      '(a) send a report:            HTTP 201, error code (none)',
      '(b) send it again:            HTTP 409, error code 23505',
      '(c) read reports:             HTTP 403, error code 42501',
      '(d) another user_id:          HTTP 403, error code 42501',
      '(e) 19 more (20 in all):      HTTP 201, error code (none)',
      '    a 21st:                   HTTP 400, error code PT400',
      "    the limit's own message:  yes",
      '(f) delete the user:          HTTP 200, error code (none)',
      'Expected from the migration and PostgREST:',
      '  (a) 201, (b) 409 23505, (c) 401 or 403 42501, (d) 401 or 403 42501,',
      '  (e) 201 then 400 PT400 with its own message, (f) 200.',
    ]);
    const all = printed.join('\n');
    for (const secret of [KEY, ACCESS, 'sb_publishable_', SERVER_TEXT]) {
      expect(all).not.toContain(secret);
    }
  });

  it('prints what really came back, and says no when the limit’s message is not its own', async () => {
    const { deps, printed } = setUp({
      steps: { limit: dbError(500, 'P0429', 'something else'), read: answer(200, []) },
    });
    expect(await run(deps)).toBe(0);
    expect(printed).toContain('(c) read reports:             HTTP 200, error code (none)');
    expect(printed).toContain('    a 21st:                   HTTP 500, error code P0429');
    expect(printed).toContain("    the limit's own message:  no");
  });

  it('deletes its user even when a step stops the check, and says so when it cannot', async () => {
    const { deps, printed, sent, fetch } = setUp({ steps: { delete: answer(401, null) } });
    fetch.mockImplementationOnce(async (url, init) => {
      sent.push({ url, init });
      return answer(200, { access_token: ACCESS, user: { id: USER_ID } });
    });
    fetch.mockImplementationOnce(async () => {
      throw new TypeError('network down');
    });
    await expect(run(deps)).rejects.toThrow('network down');
    expect(sent.at(-1)!.url).toBe(`${URL}/functions/v1/delete-account`);
    expect(printed).toContain('(f) delete the user:          HTTP 401, error code (none)');
    expect(printed).toContain(
      'The user was not deleted: delete it in the dashboard (Authentication > Users).',
    );
  });

  it.each([
    ['another project ref', 'zzzzzzzzzzzzzzzzzzzz'],
    ['nothing', ''],
  ])('refuses before sending anything when the owner types %s', async (_, typed) => {
    const { deps, printed, fetch } = setUp({ typed });
    expect(await run(deps)).toBe(2);
    expect(fetch).not.toHaveBeenCalled();
    expect(printed).toEqual([
      'Refused: .env does not point to the project ref you typed. Nothing was sent.',
    ]);
  });

  it('refuses a key that is not a publishable key', async () => {
    const { deps, printed, fetch } = setUp();
    const withSecret = {
      ...deps,
      env: { EXPO_PUBLIC_SUPABASE_URL: URL, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_X' },
    };
    expect(await run(withSecret)).toBe(2);
    expect(fetch).not.toHaveBeenCalled();
    expect(printed.join('\n')).not.toContain('sb_secret_X');
  });
});
