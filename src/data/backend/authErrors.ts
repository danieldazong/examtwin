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
