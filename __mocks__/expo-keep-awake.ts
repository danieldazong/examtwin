/*
 * Jest mock of expo-keep-awake (D44), used automatically in every test (a root __mocks__ file for a
 * node module). It records which tags are keeping the screen awake, so a test can check that the
 * screen is kept on during a simulation and released everywhere else. Tests read the state through
 * test/helpers/keepAwake.ts.
 */

const active = new Set<string>();
const history: string[] = [];

const DEFAULT_TAG = 'ExpoKeepAwakeDefaultTag';

export async function activateKeepAwakeAsync(tag: string = DEFAULT_TAG): Promise<void> {
  active.add(tag);
  history.push(`activate:${tag}`);
}

/** The deprecated synchronous name: kept so a call to it is recorded too (the app never uses it). */
export function activateKeepAwake(tag: string = DEFAULT_TAG): Promise<void> {
  return activateKeepAwakeAsync(tag);
}

export async function deactivateKeepAwake(tag: string = DEFAULT_TAG): Promise<void> {
  active.delete(tag);
  history.push(`deactivate:${tag}`);
}

export function useKeepAwake(tag: string = DEFAULT_TAG): void {
  // The app never uses the hook (it would hide when keep-awake is active). Recorded if it did.
  active.add(tag);
  history.push(`hook:${tag}`);
}

export async function isAvailableAsync(): Promise<boolean> {
  return true;
}

export function addListener() {
  return { remove: () => undefined };
}

export const ExpoKeepAwakeTag = DEFAULT_TAG;

/** Test-only: the tags keeping the screen awake now, and every call so far. */
export const __keepAwake = {
  active: (): readonly string[] => [...active],
  history: (): readonly string[] => [...history],
  reset: (): void => {
    active.clear();
    history.length = 0;
  },
};
