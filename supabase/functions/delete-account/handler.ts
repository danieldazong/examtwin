import { adminClient, answer, callerOf, type Environment } from '../_shared/caller.ts';

/**
 * Deletes the account of whoever calls it (PROMPT 023, D74). The user id comes only from the checked
 * token: the body, the address and other headers are never read. Deleting the sign-in user removes all
 * of its rows, the deletion request included (ON DELETE CASCADE).
 *
 * Calling it again after it worked says "deleted" too, for a phone that missed the first answer.
 */
export async function deleteAccount(
  request: Request,
  env: Environment,
  fetcher?: typeof fetch,
): Promise<Response> {
  if (request.method !== 'POST') return answer(405, { error: 'method_not_allowed' });
  const admin = adminClient(env, fetcher);
  if (admin === null) return failed(500, 'not_configured');

  const caller = await callerOf(request, admin);
  if (caller.kind === 'refused') return answer(401, { error: 'not_signed_in' });
  if (caller.kind === 'unavailable') return failed(503, 'sign_in_unavailable');
  if (caller.kind === 'gone') return answer(200, { deleted: true });

  try {
    const { error } = await admin.auth.admin.deleteUser(caller.id);
    if (error === null || error.code === 'user_not_found') return answer(200, { deleted: true });
  } catch {
    // Answered below, without the server's own words.
  }
  return failed(500, 'delete_failed');
}

/** Logs a fixed code only: never a user id, an email address or a token. */
function failed(status: number, code: string): Response {
  console.error(`delete-account: ${code}`);
  return answer(status, { error: code });
}
