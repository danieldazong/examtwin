import { jest } from '@jest/globals';

import type {
  AccountService,
  AccountState,
  BackendDiagnostics,
  DeletionRequest,
  EmailStepResult,
  ProfileSeed,
} from '@/data/backend/accountService';
import type { ServerPort } from '@/data/backend/serverPort';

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
    resendAllowedAt: () => resendAt,
    diagnostics,
    serverPort,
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
    diagnostics,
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
