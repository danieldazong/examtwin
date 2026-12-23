import { jest } from '@jest/globals';

import type {
  AccountService,
  AccountState,
  BackendDiagnostics,
  DeletionRequest,
  EmailStepResult,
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
