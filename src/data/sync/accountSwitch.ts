import type { AccountService, EmailStepResult } from '../backend/accountService';
import type { LocalProgress } from '../repositories/userDataRepository';
import type { DownloadStore } from './downloadStore';
import type { RestoreResult, SyncService } from './syncService';

/*
 * Changing the account on this phone: signing in to an existing one and signing out (PROMPT 022), and
 * deleting the account (PROMPT 023, D74). In each,
 * the sync is stopped first, so nothing of one account can be sent to the other. The phone also stores
 * whose data it holds: if the app is closed halfway, the sync finishes the job at the next start
 * (DownloadStore.claim).
 */

/** What would be lost by signing in or out, as this phone knows it. Counts only. */
export interface WhatIsAtStake {
  /** Changes that have not reached the server, waiting or refused. */
  readonly waiting: number;
  /** A running simulation is only on this phone (D62). */
  readonly simulationInProgress: boolean;
}

/**
 * deleted: the account is gone, this phone is cleared and has no session. requested: the server has the
 * request but could not finish it now. not_requested: the server has nothing; nothing has changed.
 */
export type DeletionOutcome = 'deleted' | 'requested' | 'not_requested';

export interface AccountSwitch {
  /** The progress on this phone, for the warning before it is replaced. */
  progress(): LocalProgress;
  atStake(): WhatIsAtStake;
  /**
   * Checks the code and signs in. When it is right, this phone's old data is cleared; content and app
   * settings stay. A wrong code changes nothing. Then call restore.
   */
  signIn(email: string, code: string): Promise<EmailStepResult>;
  /** Downloads the account's progress. It may be called again after a failure. */
  restore(onRows: (rows: number) => void): Promise<RestoreResult>;
  /**
   * Clears this phone's data and ends the session. The caller then starts the app again, which makes a
   * new guest account. False when it did not work: the user is still signed in and loses nothing
   * that was backed up.
   */
  signOut(): Promise<boolean>;
  /** Deletes the account on the server and then this phone's data. It may be called again. */
  deleteAccount(): Promise<DeletionOutcome>;
  /** True while the server has a request to delete this account that is not finished yet. */
  deletionRequested(): boolean;
  /**
   * D77: true when this email is the one of the account whose session ended. Signing in to it again keeps
   * this phone's data, so there is nothing to warn about.
   */
  isOwnAccount(email: string): boolean;
  /**
   * D77 "Start fresh as a guest": ends the session, then clears this phone's data. False when the session
   * could not be ended: then nothing has changed. The caller then starts the app again, as a new guest.
   */
  startFresh(): Promise<boolean>;
  /**
   * D77: watches for an account the server says is deleted. Its data leaves the phone, the session ends,
   * and `onCleared` starts the app again as a new guest. Returns the function that stops watching.
   */
  watch(onCleared: () => void): () => void;
}

export interface AccountSwitchDeps {
  readonly account: Pick<
    AccountService,
    | 'getState'
    | 'subscribe'
    | 'verifySignInCode'
    | 'signOut'
    | 'requestDeletion'
    | 'deleteAccount'
    | 'isEndedAccount'
    | 'forgetDeletedAccount'
    | 'keepEndedAccount'
    | 'project'
  >;
  readonly sync: SyncService;
  readonly downloads: DownloadStore;
  readonly clock: () => number;
}

export function createAccountSwitch(deps: AccountSwitchDeps): AccountSwitch {
  const { account, sync, downloads, clock } = deps;

  function userId(): string | null {
    const state = account.getState();
    return state.kind === 'guest' || state.kind === 'email' ? state.userId : null;
  }

  /** Whose data this phone holds: the signed-in account, or the one whose session ended (D77). */
  function holder(): string | null {
    const state = account.getState();
    return state.kind === 'session_ended' ? state.userId : userId();
  }

  let forgetting = false;
  /** D78: true only when this phone's data surely came from this user of the configured project. */
  function fromThisProject(user: string | null): boolean {
    try {
      return user !== null && downloads.isFromProject(user, account.project());
    } catch {
      return false;
    }
  }

  /**
   * D77: an account the server says is deleted. Nothing of it may be sent again, to anyone. Its data is
   * cleared only when it came from the project that says so (D78); otherwise it stays, signed out.
   */
  async function forget(onCleared: () => void): Promise<void> {
    if (forgetting) return;
    forgetting = true;
    try {
      sync.stop();
      const state = account.getState();
      const user = state.kind === 'account_deleted' ? state.userId : null;
      if (!fromThisProject(user)) {
        await account.keepEndedAccount();
        // Signed out, so it sends nothing; it starts again as after any refused session.
        sync.start();
        return;
      }
      try {
        downloads.clear();
      } catch {
        // Tried again at the next start: the account stays marked as deleted until then.
        return;
      }
      if (await account.forgetDeletedAccount()) onCleared();
    } finally {
      forgetting = false;
    }
  }

  return {
    progress: () => downloads.progress(),

    atStake() {
      const { pending, failed } = sync.diagnostics();
      return {
        waiting: pending + failed,
        simulationInProgress: downloads.hasSimulationInProgress(),
      };
    },

    async signIn(email, code) {
      const before = holder();
      sync.stop();
      try {
        // Written down before the session changes, so that this data can never pass for the new account's.
        if (before !== null) downloads.claim(before, account.getState().kind === 'guest', clock());
      } catch {
        sync.start();
        return { ok: false, code: 'unknown' };
      }
      const result = await account.verifySignInCode(email, code);
      const after = userId();
      if (!result.ok || after === null) {
        sync.start();
        return result.ok ? { ok: false, code: 'unknown' } : result;
      }
      try {
        if (after !== before) downloads.startOver(after);
      } catch {
        // The database refused. The sync clears the old data before it does anything else.
      }
      return { ok: true };
    },

    restore: (onRows) => sync.restore(onRows),

    async signOut() {
      sync.stop();
      try {
        // Before the session ends: a phone without a session must never still hold this data.
        downloads.clear();
      } catch {
        sync.start();
        return false;
      }
      if (await account.signOut()) return true;
      // Still signed in: the sync downloads everything again.
      sync.start();
      return false;
    },

    async deleteAccount() {
      const user = userId();
      if (user === null) return 'not_requested';
      // Nothing may be sent while the account is being deleted.
      sync.stop();
      try {
        // The note below belongs to this account, so the phone must know whose data it holds.
        downloads.claim(user, account.getState().kind === 'guest', clock());
      } catch {
        sync.start();
        return 'not_requested';
      }
      if ((await account.requestDeletion()) === 'not_stored') {
        sync.start();
        return 'not_requested';
      }
      try {
        downloads.markDeletionRequested(clock());
      } catch {
        // Only needed if the answer below gets lost. The deletion itself goes on.
      }
      if (!(await account.deleteAccount())) {
        sync.start();
        return 'requested';
      }
      try {
        downloads.clear();
      } catch {
        // The account is gone. The next start clears this data, because of the note above.
      }
      await account.signOut();
      return 'deleted';
    },

    // An ordinary refusal of the same account never warns, whatever the project. After a deletion that may
    // come from another project (D78) the account service says no, so the replace warning shows.
    isOwnAccount: (email) => account.isEndedAccount(email),

    async startFresh() {
      sync.stop();
      if (!(await account.signOut())) return false;
      try {
        downloads.clear();
      } catch {
        // The data belongs to an email account, so the new guest's first sync clears it (D77 a).
      }
      return true;
    },

    watch(onCleared) {
      const check = () => {
        if (account.getState().kind === 'account_deleted') void forget(onCleared);
      };
      check();
      return account.subscribe(check);
    },

    deletionRequested() {
      try {
        return downloads.deletionRequested();
      } catch {
        return false;
      }
    },
  };
}
