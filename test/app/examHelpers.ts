import { afterEach, beforeEach, expect, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { BackHandler } from 'react-native';

/*
 * Helpers for tests that open the question screen. Jest runs as iOS, where BackHandler does
 * nothing, so the Android hardware back button is simulated by capturing the screen's listeners.
 */

type Listener = () => boolean | null | undefined;
let listeners: { readonly handler: Listener; removed: boolean }[] = [];

/** Call once at the top of a test file: captures hardware-back listeners for pressBack(). */
export function captureHardwareBack(): void {
  beforeEach(() => {
    listeners = [];
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
      const entry = { handler: handler as Listener, removed: false };
      listeners.push(entry);
      return {
        remove: () => {
          entry.removed = true;
        },
      };
    });
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });
}

/** Presses Android's back button: the newest listener first, as React Native does. */
export async function pressBack(): Promise<boolean> {
  let handled = false;
  await act(async () => {
    for (const entry of [...listeners].reverse()) {
      if (!entry.removed && entry.handler() === true) {
        handled = true;
        return;
      }
    }
  });
  return handled;
}

/** Leaves the question screen the way a user does: back, then Leave in the dialog. */
export async function leaveExam(pathname: () => string): Promise<void> {
  expect(await pressBack()).toBe(true);
  await fireEvent.press(await screen.findByTestId('exam-leave-dialog-action'));
  await waitFor(() => expect(pathname()).toBe('/exams'));
}

/** Moves the fake timers on, so the exam timer reads the clock again. */
export async function tick(ms = 1000): Promise<void> {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}
