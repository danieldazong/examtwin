import { z } from 'zod';

/** Why an email step failed. The screen turns each one into a sentence (src/strings). */
export type EmailErrorCode =
  | 'invalid_email'
  | 'email_exists'
  | 'email_not_allowed'
  | 'cooldown'
  | 'too_many'
  | 'wrong_code'
  | 'expired_code'
  | 'offline'
  | 'off'
  | 'unknown';

const authErrorSchema = z.object({
  name: z.string().optional(),
  code: z.string().optional(),
  status: z.number().optional(),
});

const BY_CODE: Readonly<Record<string, EmailErrorCode>> = {
  email_exists: 'email_exists',
  user_already_exists: 'email_exists',
  email_address_invalid: 'invalid_email',
  validation_failed: 'invalid_email',
  email_address_not_authorized: 'email_not_allowed',
  over_email_send_rate_limit: 'too_many',
  over_request_rate_limit: 'too_many',
  // The server answers the same for a wrong code and an old one; the service tells them apart.
  otp_expired: 'wrong_code',
};

/**
 * Why no code could be sent, or null when the user must be told the same as after a success: for signing in
 * (PROMPT 022, 3b) and for saving progress with an email (PROMPT 023). Only what is decided before the server looks for the account may be shown: an address
 * in the wrong form, no connection at all, or too many requests from this phone. Every other answer, from
 * "no such account" or "this email is taken" to an email that could not be sent, would tell whether the
 * account exists.
 */
export function codeRequestError(error: unknown): EmailErrorCode | null {
  const { code, status } = (error ?? {}) as { code?: unknown; status?: unknown };
  if (code === 'over_request_rate_limit') return 'too_many';
  if (code === 'validation_failed') return 'invalid_email';
  return status === 0 && emailErrorCode(error) === 'offline' ? 'offline' : null;
}

/** Sorts an error from the Supabase client. Reads only its name, code and status, never its text. */
export function emailErrorCode(error: unknown): EmailErrorCode {
  // Error properties can be inherited, so they are picked one by one.
  const source = error as { name?: unknown; code?: unknown; status?: unknown } | null | undefined;
  const parsed = authErrorSchema.safeParse({
    name: source?.name,
    code: source?.code,
    status: source?.status,
  });
  if (!parsed.success) return 'unknown';
  const { name, code, status } = parsed.data;
  const known = code === undefined ? undefined : BY_CODE[code];
  if (known !== undefined) return known;
  if (status === 429) return 'too_many';
  if (name === 'AuthRetryableFetchError') return 'offline';
  return 'unknown';
}
