import type { AppDatabase } from '../db/database';

/** Tells the sync that something was saved on the phone (PROMPT 021). */
export interface SaveListeners {
  notify(): void;
  /** Returns the function that stops it. */
  subscribe(listener: () => void): () => void;
}

export function createSaveListeners(): SaveListeners {
  const listeners = new Set<() => void>();
  return {
    notify() {
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/**
 * The same database, calling back after every transaction that was committed. Every change that is
 * sent to the server is saved in a transaction with its outbox event (D23), so none is missed.
 */
export function withSaveListener(db: AppDatabase, onSaved: () => void): AppDatabase {
  const watched = Object.create(db) as AppDatabase;
  watched.transaction = (work, config) => {
    const result = db.transaction(work, config);
    onSaved();
    return result;
  };
  return watched;
}
