import { jest } from '@jest/globals';

/** What the expo-keep-awake mock (__mocks__/expo-keep-awake.ts) records (D44). */
interface KeepAwakeRecorder {
  readonly active: () => readonly string[];
  readonly history: () => readonly string[];
  readonly reset: () => void;
}

const recorder = (): KeepAwakeRecorder =>
  jest.requireMock<{ __keepAwake: KeepAwakeRecorder }>('expo-keep-awake').__keepAwake;

/** The tags keeping the screen awake right now. */
export const keepAwakeActive = (): readonly string[] => recorder().active();

/** Every activate and deactivate call since the last reset, in order. */
export const keepAwakeHistory = (): readonly string[] => recorder().history();

export const resetKeepAwake = (): void => recorder().reset();
