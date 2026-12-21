import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.120.1';

/*
 * For every Edge Function (PROMPT 023): the admin client, and who is calling.
 *
 * The admin client is not bound by Row Level Security. Its key comes from the server's own environment,
 * where Supabase puts it. It is never in this repository, in an answer or in a log.
 */

/** The part of Deno.env that is needed. */
export interface Environment {
  get(name: string): string | undefined;
}

/** Null when the server's environment is incomplete. `fetcher` is for tests. */
export function adminClient(env: Environment, fetcher?: typeof fetch): SupabaseClient | null {
  const url = env.get('SUPABASE_URL');
  const key = env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    ...(fetcher === undefined ? {} : { global: { fetch: fetcher } }),
  });
}

export type Caller =
  | { readonly kind: 'user'; readonly id: string }
  /** The token is genuine, but its account does not exist any more. */
  | { readonly kind: 'gone' }
  /** No token, or not a valid one. */
  | { readonly kind: 'refused' }
  /** The sign-in server did not answer, so nothing is known. */
  | { readonly kind: 'unavailable' };

/**
 * The user who makes this request, and the only place a function may take a user id from. The sign-in
 * server checks the token's signature, its age and that the account exists.
 */
export async function callerOf(request: Request, admin: SupabaseClient): Promise<Caller> {
  const header = request.headers.get('authorization') ?? '';
  const token = /^Bearer (\S+)$/i.exec(header)?.[1];
  if (token === undefined) return { kind: 'refused' };
  try {
    const { data, error } = await admin.auth.getUser(token);
    if (error === null) return { kind: 'user', id: data.user.id };
    if (error.code === 'user_not_found') return { kind: 'gone' };
    const { status } = error;
    return {
      kind: status === undefined || status === 0 || status >= 500 ? 'unavailable' : 'refused',
    };
  } catch {
    return { kind: 'unavailable' };
  }
}

export function answer(status: number, body: Readonly<Record<string, unknown>>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}
