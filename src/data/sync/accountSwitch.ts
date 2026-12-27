import type { AccountService, EmailStepResult } from '../backend/accountService';
import type { LocalProgress } from '../repositories/userDataRepository';
import { readAccountCards } from './accountCards';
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

/**
 * D79: different_account: the code is right, but it belongs to another user than the one this phone's
 * progress belongs to. Nothing has changed: the caller asks the user, then calls confirmReplace or
 * cancelReplace.
 * D81: guest_progress: the same, when this phone's progress is a guest's. The caller asks whether to add
 * it to the account (addGuestProgress), not to (confirmReplace), or cancels (cancelReplace).
 */
export type SignInResult =
  | EmailStepResult
  | { readonly ok: false; readonly code: 'different_account' }
  | { readonly ok: false; readonly code: 'guest_progress' }
  /**
   * D81 (PROMPT 024.1.2): this phone's guest data could not be read, so nothing was changed: the checked
   * session is ended and the old one goes on.
   */
  | { readonly ok: false; readonly code: 'progress_unreadable' };

/** D81: what a guest's data on this phone holds (guestStake). */
type GuestStake = 'progress' | 'nothing' | 'deleting' | 'unreadable';

export interface AccountSwitch {
  /** The progress on this phone, for the warning before it is replaced. */
  progress(): LocalProgress;
  atStake(): WhatIsAtStake;
  /**
   * Checks the code and signs in. When it is right and belongs to the user this phone's progress belongs
   * to, everything stays. Another user's code replaces this phone's data only when `agreed` (the user
   * agreed to a replace warning in this sign-in) or when there is nothing to lose; otherwise it changes
   * nothing and says different_account (D79). Content and app settings always stay. Then call restore.
   */
  signIn(email: string, code: string, agreed?: boolean): Promise<SignInResult>;
  /**
   * D79: after different_account, the user agreed: signs in and replaces this phone's data. When this
   * fails nothing has changed and the question is still open: it may be called again, or cancelReplace.
   */
  confirmReplace(): Promise<EmailStepResult>;
  /** D79: after different_account, the user said no: only the new session ends. */
  cancelReplace(): Promise<void>;
  /**
   * D81: true when this phone's progress is a guest's: the question comes after the code is checked,
   * as guest_progress, instead of the warning before it.
   */
  asksAfterCode(): boolean;
  /**
   * D81: after guest_progress, the user chose "Add my progress": signs in and moves this phone's guest
   * progress to the account. When this fails nothing has changed and the question is still open.
   */
  addGuestProgress(): Promise<EmailStepResult>;
  /** D81: what the last addGuestProgress added, as this phone counts it; null when there was none. */
  added(): LocalProgress | null;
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
    | 'checkSignInCode'
    | 'adoptSignIn'
    | 'dropSignIn'
    | 'checkedPort'
    | 'keepGuestKey'
    | 'forgetGuestKey'
    | 'deleteKeptGuest'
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

  /** D79: a checked code of another user, waiting for the user's answer. The sync is stopped meanwhile. */
  let waiting = false;
  /** D79: the user agreed and the session is being adopted. `saidNo`: the user left meanwhile. */
  let adopting = false;
  let saidNo = false;
  /** D81: the guest this phone's progress belongs to and the account of the code, while asking. */
  let offer: { readonly guestId: string; readonly accountId: string } | null = null;
  let lastAdded: LocalProgress | null = null;
  /** D81: stops waiting for the server to confirm the merged rows. */
  let stopWaiting = () => undefined as void;

  /**
   * D81: what a guest's data on this phone holds, for signing in to another account; null when it is not
   * a guest's. progress: study rows. nothing: none, so nothing can be lost: an exam choice is not progress,
   * and a waiting change without a row has nothing left on the phone to lose. deleting: the user asked for
   * this guest to be deleted. unreadable: it cannot be told, so nothing may be cleared.
   */
  function guestStake(guestId: string | null): GuestStake | null {
    if (guestId === null || account.getState().kind !== 'guest') return null;
    try {
      if (downloads.deletionRequested()) return 'deleting';
      // After claim this guest owns the data, unless the database failed.
      if (!downloads.holdsGuest(guestId)) return 'unreadable';
      const { simulations, answers, reviews, cards } = downloads.progress();
      return simulations + answers + reviews + cards > 0 ? 'progress' : 'nothing';
    } catch {
      return 'unreadable';
    }
  }

  /**
   * D81: a guest signs in to another account. Only real progress gets the question; a guest never sees
   * the D79 warning. Every way that signs in deletes the old guest afterwards, under rules A and B.
   */
  async function guestSignIn(
    stake: GuestStake,
    guestId: string,
    accountId: string,
  ): Promise<SignInResult> {
    if (stake === 'unreadable') {
      await account.dropSignIn();
      sync.start();
      return { ok: false, code: 'progress_unreadable' };
    }
    // The token is kept to delete the guest later. Without it the guest stays for the clean-up (M10).
    await account.keepGuestKey();
    offer = { guestId, accountId };
    if (stake === 'progress') {
      waiting = true;
      return { ok: false, code: 'guest_progress' };
    }
    if (stake === 'deleting') return adopt(true);
    // Nothing to lose: no question. The exam choice moves with the merge; the account's wins (decision 3).
    try {
      if (downloads.markMerge(guestId, accountId, [])) return await adopt('merge');
    } catch {
      // Nothing was written: the phone stays as it was.
    }
    await leave();
    sync.start();
    return { ok: false, code: 'unknown' };
  }

  /** D81: true while this account is the one signed in. */
  function signedInAs(accountId: string): boolean {
    const state = account.getState();
    return state.kind === 'email' && state.userId === accountId;
  }

  /**
   * D81 (A): the old guest is deleted only once the server has confirmed every merged row. If one is
   * refused, the app closes or the deletion fails, the guest stays for the cleanup (M10).
   */
  function deleteGuestWhenSent(guestId: string, accountId: string, events: readonly string[]) {
    stopWaiting();
    let done = false;
    const check = () => {
      if (done) return;
      let state: ReturnType<DownloadStore['eventsState']>;
      try {
        state = signedInAs(accountId) ? downloads.eventsState(events) : 'failed';
      } catch {
        return;
      }
      if (state === 'waiting') return;
      done = true;
      stopWaiting();
      if (state === 'sent') void account.deleteKeptGuest(guestId, accountId);
      else account.forgetGuestKey();
    };
    const unsubscribe = sync.subscribe(check);
    stopWaiting = () => {
      unsubscribe();
      stopWaiting = () => undefined;
    };
    check();
  }

  /** True when this phone holds something a replacement would remove. Unknown counts as true. */
  function holdsProgress(): boolean {
    try {
      const { simulations, answers, reviews, cards } = downloads.progress();
      const { pending, failed } = sync.diagnostics();
      return simulations + answers + reviews + cards + pending + failed > 0;
    } catch {
      return true;
    }
  }

  /**
   * Makes the checked session the phone's, and clears this phone's data when it is another user's.
   * `answered`: the user agreed to the D79 warning. If this fails, the warning stays open with the
   * session still only in memory, so the user can try again without a new code (the code is used up).
   */
  async function adopt(replaces: boolean | 'merge', answered = false): Promise<EmailStepResult> {
    waiting = false;
    adopting = answered;
    saidNo = false;
    const adopted = await account.adoptSignIn().finally(() => {
      adopting = false;
    });
    const after = userId();
    if (!adopted.ok || after === null) {
      // Nothing was cleared: the phone stays as it was, its session (or none) included.
      if (answered && !saidNo) waiting = true;
      else {
        await leave();
        sync.start();
      }
      return adopted.ok ? { ok: false, code: 'unknown' } : adopted;
    }
    const guest = offer;
    offer = null;
    if (replaces === 'merge') {
      merged(guest, after);
      return { ok: true };
    }
    try {
      if (replaces) downloads.startOver(after);
    } catch {
      // The database refused. The sync clears the old data before it does anything else.
      account.forgetGuestKey();
      return { ok: true };
    }
    // D81 "Don't add it": the replacement has finished, so the old guest is not needed any more.
    if (guest !== null && guest.accountId === after)
      void account.deleteKeptGuest(guest.guestId, after);
    else account.forgetGuestKey();
    return { ok: true };
  }

  /** D81: the account's session is this phone's. Moves the guest's data, then waits to delete it. */
  function merged(guest: typeof offer, after: string): void {
    let result: ReturnType<DownloadStore['completeMerge']> = null;
    try {
      result = downloads.completeMerge(after, clock());
    } catch {
      // The database refused: the mark stays, and the sync's claim moves the data before anything else.
    }
    lastAdded = result?.added ?? null;
    if (result === null || guest === null || guest.accountId !== after) {
      account.forgetGuestKey();
      return;
    }
    deleteGuestWhenSent(guest.guestId, after, result.events);
  }

  /** The question is over without a sign-in: the checked session, the mark and the token go. */
  async function leave(): Promise<void> {
    if (offer !== null) {
      offer = null;
      account.forgetGuestKey();
      try {
        downloads.dropMerge();
      } catch {
        // A mark of another account is dropped at the next start, under this guest's session.
      }
    }
    await account.dropSignIn();
  }

  /** D79: the user said no to another user's code. Only its session ends; the sync goes on. */
  async function cancel(): Promise<void> {
    // Too late to say no while the session is being adopted: if that fails, it counts as no.
    if (adopting) saidNo = true;
    if (!waiting) return;
    waiting = false;
    await leave();
    sync.start();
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

    async signIn(email, code, agreed = false) {
      if (waiting) await cancel();
      lastAdded = null;
      const before = holder();
      sync.stop();
      try {
        // Written down before the session changes, so that this data can never pass for the new account's.
        if (before !== null) downloads.claim(before, account.getState().kind === 'guest', clock());
      } catch {
        sync.start();
        return { ok: false, code: 'unknown' };
      }
      const checked = await account.checkSignInCode(email, code);
      if (!checked.ok) {
        sync.start();
        return checked;
      }
      // D79: the user id decides, never the email. Another user's code replaces nothing unasked.
      const replaces = checked.userId !== before;
      const stake = replaces && !agreed ? guestStake(before) : null;
      if (stake !== null && before !== null) return guestSignIn(stake, before, checked.userId);
      // D79: only an email account's data, or an unknown owner's, gets this warning.
      if (replaces && !agreed && holdsProgress()) {
        waiting = true;
        return { ok: false, code: 'different_account' };
      }
      return adopt(replaces);
    },

    async confirmReplace() {
      if (!waiting) return { ok: false, code: 'unknown' };
      return adopt(true, true);
    },

    cancelReplace: () => cancel(),

    asksAfterCode: () => guestStake(holder()) === 'progress',

    async addGuestProgress() {
      const guest = offer;
      if (!waiting || guest === null) return { ok: false, code: 'unknown' };
      const port = account.checkedPort();
      if (port === null || port.userId !== guest.accountId) return { ok: false, code: 'unknown' };
      // C: every card of the account, before anything changes.
      const cards = await readAccountCards(port);
      if (!waiting || offer !== guest) return { ok: false, code: 'unknown' };
      if (cards === null) return { ok: false, code: 'offline' };
      try {
        if (!downloads.markMerge(guest.guestId, guest.accountId, cards)) {
          return { ok: false, code: 'unknown' };
        }
      } catch {
        return { ok: false, code: 'unknown' };
      }
      return adopt('merge', true);
    },

    added: () => lastAdded,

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
