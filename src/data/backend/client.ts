import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import type { Clock } from '@/lib/clock';

import type { TextStore } from './sessionStorage';

/** The name the encrypted session is stored under. */
export const SESSION_STORAGE_KEY = 'examtwin.session';

/** A request that takes longer than this counts as no connection. */
export const REQUEST_TIMEOUT_MS = 15_000;

export interface BackendClientDeps {
  readonly url: string;
  readonly publishableKey: string;
  readonly storage: TextStore;
  /** The network. Tests pass a fake; the app uses the platform's fetch. */
  readonly fetch: typeof fetch;
  readonly clock: Clock;
  /** Called with the time of every successful answer from the server. */
  readonly onContact: (time: number) => void;
}

function watchedFetch(
  deps: Pick<BackendClientDeps, 'fetch' | 'clock' | 'onContact'>,
): typeof fetch {
  return async (input, init) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await deps.fetch(input, { ...init, signal: controller.signal });
      if (response.ok) deps.onContact(deps.clock());
      return response;
    } finally {
      clearTimeout(timer);
    }
  };
}

/**
 * The app's one Supabase client. Only src/data/backend may import Supabase (ESLint, tested). Sign-in
 * links are never read from a URL: the app uses 6-digit codes only (D3).
 */
export function createBackendClient(deps: BackendClientDeps): SupabaseClient {
  return createClient(deps.url, deps.publishableKey, {
    auth: {
      storage: deps.storage,
      storageKey: SESSION_STORAGE_KEY,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
    global: { fetch: watchedFetch(deps) },
  });
}

/** The storage key of the checking client. Nothing is ever stored under it: it keeps its session in memory. */
const CHECKING_STORAGE_KEY = 'examtwin.checked-sign-in';

/**
 * D79: a client that checks a sign-in code without touching this phone. It saves nothing, never refreshes
 * and is not the app's client, so the sync cannot use its session. Only the account service makes one.
 */
export function createCheckingClient(deps: Omit<BackendClientDeps, 'storage'>): SupabaseClient {
  return createClient(deps.url, deps.publishableKey, {
    auth: {
      storageKey: CHECKING_STORAGE_KEY,
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: { fetch: watchedFetch(deps) },
  });
}
