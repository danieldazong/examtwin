import { z } from 'zod';

/** Why the backend is off. The app then works with the phone's own data only (D4). */
export type BackendOffReason = 'not_configured' | 'invalid_url' | 'server_key';

export type BackendConfig =
  | { readonly kind: 'on'; readonly url: string; readonly publishableKey: string }
  | { readonly kind: 'off'; readonly reason: BackendOffReason };

const value = z
  .string()
  .optional()
  .transform((text) => text?.trim() ?? '');

const envSchema = z.object({ url: value, publishableKey: value });

const httpsUrl = z.url({ protocol: /^https$/ });

/** The role inside a JSON Web Token, or null if it cannot be read. The signature is not checked. */
function jwtRole(token: string): string | null {
  const payload = token.split('.')[1];
  if (payload === undefined) return null;
  try {
    const json: unknown = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
    const parsed = z.object({ role: z.string() }).safeParse(json);
    return parsed.success ? parsed.data.role : null;
  } catch {
    return null;
  }
}

/**
 * True for a key that must never be in the app: it would skip Row Level Security for whoever
 * extracts it from the bundle. Older keys are tokens that name their role; one that does not
 * clearly say "anon" is refused too.
 */
export function looksLikeServerKey(key: string): boolean {
  if (/^sb_publishable_/i.test(key)) return false;
  if (/^sb[a-z]?_/i.test(key)) return true;
  if (key.startsWith('eyJ')) return jwtRole(key) !== 'anon';
  return /service_role|secret/i.test(key);
}

/**
 * Reads the two public settings. Never throws and never repeats a value: a bad setting turns the
 * backend off and Diagnostics says why.
 */
export function readBackendConfig(env: {
  readonly url: string | undefined;
  readonly publishableKey: string | undefined;
}): BackendConfig {
  const { url, publishableKey } = envSchema.parse(env);
  // Checked first, so a server key is reported even when the URL is missing.
  if (publishableKey !== '' && looksLikeServerKey(publishableKey)) {
    return { kind: 'off', reason: 'server_key' };
  }
  if (url === '' || publishableKey === '') return { kind: 'off', reason: 'not_configured' };
  if (!httpsUrl.safeParse(url).success) return { kind: 'off', reason: 'invalid_url' };
  return { kind: 'on', url, publishableKey };
}

/**
 * D78: which Supabase project the settings name: the host of the URL, in lower case (for a hosted project,
 * "<project ref>.supabase.co"). It holds no key. Null when the backend is off.
 */
export function projectOf(config: BackendConfig): string | null {
  if (config.kind === 'off') return null;
  return /^https:\/\/([^/?#]+)/i.exec(config.url)?.[1]?.toLowerCase() ?? null;
}

/** The settings of this build. Expo replaces these names at bundle time, so they are written out. */
export function bundledBackendConfig(): BackendConfig {
  return readBackendConfig({
    url: process.env.EXPO_PUBLIC_SUPABASE_URL,
    publishableKey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  });
}
