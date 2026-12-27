import { jest } from '@jest/globals';

import type {
  AccountService,
  AccountState,
  BackendDiagnostics,
  CheckedSignIn,
  DeletionRequest,
  EmailStepResult,
  GuestDeletion,
  AccountNotice,
  ProfileSeed,
} from '@/data/backend/accountService';
import type { ServerPort } from '@/data/backend/serverPort';

/** D78: the project the fake account names; the same host as FAKE_URL. */
export const FAKE_PROJECT = 'backend.test';

export const OFF_DIAGNOSTICS: BackendDiagnostics = {
  offReason: 'not_configured',
  keySafe: null,
  session: 'none',
  userIdStart: null,
  lastContactAt: null,
  profileReadable: false,
};

/**
 * An account service for screen tests, with no backend unless told otherwise. It does not import
 * Supabase, so ordinary app tests stay light. The real service is tested in test/backend.
 */
export function fakeAccount(initial: AccountState = { kind: 'off', reason: 'not_configured' }) {
  let state = initial;
  let resendAt: number | null = null;
  let profileFailed = false;
  const listeners = new Set<() => void>();
  const stop = jest.fn<() => void>();
  const sendEmailCode = jest.fn<(email: string) => Promise<EmailStepResult>>(async () => ({
    ok: true,
  }));
  const verifyEmailCode = jest.fn<(email: string, code: string) => Promise<EmailStepResult>>(
    async () => ({ ok: true }),
  );
  const sendSignInCode = jest.fn<(email: string) => Promise<EmailStepResult>>(async () => ({
    ok: true,
  }));
  const verifySignInCode = jest.fn<(email: string, code: string) => Promise<EmailStepResult>>(
    async () => ({ ok: true }),
  );
  /**
   * D79: while a sign-in code is checked, a state the test's verifySignInCode sets is held back here: it is
   * the user the code belongs to, and becomes the state only when the sign-in is adopted.
   */
  let holding = false;
  let checked: AccountState | null = null;
  const checkSignInCode = jest.fn<(email: string, code: string) => Promise<CheckedSignIn>>(
    async (email, code) => {
      holding = true;
      checked = null;
      let result: EmailStepResult;
      try {
        result = await verifySignInCode(email, code);
      } finally {
        holding = false;
      }
      if (!result.ok) {
        checked = null;
        return result;
      }
      const next = checked ?? state;
      if (next.kind !== 'guest' && next.kind !== 'email') return { ok: false, code: 'unknown' };
      checked = next;
      return { ok: true, userId: next.userId };
    },
  );
  const adoptSignIn = jest.fn<() => Promise<EmailStepResult>>(async () => {
    if (checked === null) return { ok: false, code: 'unknown' };
    state = checked;
    checked = null;
    endedEmail = null;
    for (const listener of [...listeners]) listener();
    return { ok: true };
  });
  const dropSignIn = jest.fn<() => Promise<void>>(async () => {
    checked = null;
  });
  /** D81: what the checked user's cards are read from; none unless a test gives a port. */
  const checkedPort = jest.fn<() => ServerPort | null>(() => null);
  let keptGuest: string | null = null;
  const keepGuestKey = jest.fn<() => Promise<boolean>>(async () => {
    keptGuest = state.kind === 'guest' ? state.userId : null;
    return keptGuest !== null;
  });
  const forgetGuestKey = jest.fn<() => void>(() => {
    keptGuest = null;
  });
  /** As the real one: only the kept guest, never the account or the user signed in now. */
  const deleteKeptGuest = jest.fn<(guestId: string, accountId: string) => Promise<GuestDeletion>>(
    async (guestId, accountId) => {
      const kept = keptGuest;
      keptGuest = null;
      const current = state.kind === 'guest' || state.kind === 'email' ? state.userId : null;
      if (kept === null || kept !== guestId || kept === accountId || kept === current) {
        return 'not_called';
      }
      return 'deleted';
    },
  );
  const signOut = jest.fn<() => Promise<boolean>>(async () => true);
  const requestDeletion = jest.fn<() => Promise<DeletionRequest>>(async () => 'stored');
  const deleteAccount = jest.fn<() => Promise<boolean>>(async () => true);
  let notice: AccountNotice | null = null;
  let endedEmail: string | null = null;
  const forgetDeletedAccount = jest.fn<() => Promise<boolean>>(async () => {
    const ok = await signOut();
    if (ok) {
      notice = 'account_deleted';
      for (const listener of [...listeners]) listener();
    }
    return ok;
  });
  /** D78: the fake keeps the account as signed out, as the real service does. */
  const keepEndedAccount = jest.fn<() => Promise<void>>(async () => {
    if (state.kind !== 'account_deleted') return;
    // As the real one: signing in again then warns first.
    endedEmail = null;
    state = { kind: 'session_ended', userId: state.userId, maskedEmail: 'a***@example.com' };
    for (const listener of [...listeners]) listener();
  });
  const start = jest.fn<(readProfile: () => ProfileSeed) => () => void>(() => stop);
  const diagnostics = jest.fn<() => Promise<BackendDiagnostics>>(async () => OFF_DIAGNOSTICS);
  /** No server unless a test gives one: the sync then finds no connection. */
  const serverPort = jest.fn<() => Promise<ServerPort | null>>(async () => null);
  const account: AccountService = {
    getState: () => state,
    profileSaveFailed: () => profileFailed,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start,
    sendEmailCode,
    verifyEmailCode,
    sendSignInCode,
    verifySignInCode,
    checkSignInCode,
    adoptSignIn,
    dropSignIn,
    checkedPort,
    keepGuestKey,
    forgetGuestKey,
    deleteKeptGuest,
    signOut,
    requestDeletion,
    deleteAccount,
    isEndedAccount: (email) =>
      state.kind === 'session_ended' && email.trim().toLowerCase() === endedEmail,
    forgetDeletedAccount,
    keepEndedAccount,
    notice: () => notice,
    dismissNotice() {
      notice = null;
      for (const listener of [...listeners]) listener();
    },
    resendAllowedAt: () => resendAt,
    diagnostics,
    serverPort,
    project: () => FAKE_PROJECT,
  };
  return {
    account,
    serverPort,
    start,
    stop,
    sendEmailCode,
    verifyEmailCode,
    sendSignInCode,
    verifySignInCode,
    checkSignInCode,
    adoptSignIn,
    dropSignIn,
    checkedPort,
    keepGuestKey,
    forgetGuestKey,
    deleteKeptGuest,
    signOut,
    requestDeletion,
    deleteAccount,
    forgetDeletedAccount,
    keepEndedAccount,
    diagnostics,
    /** The account whose session ended, with its full address, as the real service keeps it (D77). */
    endSession(userId: string, email: string) {
      endedEmail = email;
      state = {
        kind: 'session_ended',
        userId,
        maskedEmail: `${email[0]}***@${email.split('@')[1]}`,
      };
      for (const listener of [...listeners]) listener();
    },
    setState(next: AccountState) {
      if (holding) {
        checked = next;
        return;
      }
      state = next;
      for (const listener of [...listeners]) listener();
    },
    setProfileSaveFailed(failed: boolean) {
      profileFailed = failed;
      for (const listener of [...listeners]) listener();
    },
    setResendAt(at: number | null) {
      resendAt = at;
    },
  };
}
