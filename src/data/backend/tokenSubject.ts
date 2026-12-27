import { z } from 'zod';

/*
 * D81: the user an access token names (its "sub"), read on the phone without checking its signature.
 * Only a guard: the server checks the token itself. Never logged.
 */

const payloadSchema = z.object({ sub: z.uuid() });

/** The token's user id, or null when it is not a readable JSON Web Token. */
export function tokenSubject(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1]!.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const parsed = payloadSchema.safeParse(JSON.parse(atob(padded)));
    return parsed.success ? parsed.data.sub : null;
  } catch {
    return null;
  }
}
