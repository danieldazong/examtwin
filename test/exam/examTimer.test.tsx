import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, screen } from '@testing-library/react-native';
import { AccessibilityInfo, AppState } from 'react-native';

import { ExamTimer, TIMER_TICK_MS, TimerWatch } from '@/screens/exam/ExamTimer';
import { lightColors } from '@/theme/tokens';

import { renderWithTheme } from '../components/renderWithTheme';

/*
 * The timer reads the clock every tick (D36): moving the clock and ticking is all a test needs.
 * AppState is captured so a return from the background can be simulated.
 */

const M = 60_000;
/** Decorative icons are hidden from screen readers; tests still look for them. */
const HIDDEN = { includeHiddenElements: true } as const;
const END = 1_000_000_000_000;
let clock = 0;
const now = () => clock;

let appStateListeners: ((state: string) => void)[] = [];

beforeEach(() => {
  jest.useFakeTimers();
  appStateListeners = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appStateListeners.push(listener as (state: string) => void);
    return { remove: () => undefined } as ReturnType<typeof AppState.addEventListener>;
  });
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

async function at(remaining: number, how: 'tick' | 'foreground' = 'tick') {
  clock = END - remaining;
  await act(async () => {
    if (how === 'tick') jest.advanceTimersByTime(TIMER_TICK_MS);
    else for (const listener of appStateListeners) listener('active');
  });
}

const text = () => screen.getByTestId('exam-timer-text').props.children as string;
const pillColour = () =>
  (screen.getByTestId('exam-timer').props.style as { backgroundColor: string }).backgroundColor;

describe('ExamTimer', () => {
  it('counts down from the clock, not by counting ticks', async () => {
    clock = END - 62 * M;
    await renderWithTheme(<ExamTimer endsAt={END} now={now} />);
    expect(text()).toBe('1:02:00');
    // Five ticks but the clock jumped 30 minutes (for example the phone slept): 30 minutes pass.
    clock = END - 32 * M;
    await act(async () => {
      jest.advanceTimersByTime(5 * TIMER_TICK_MS);
    });
    expect(text()).toBe('32:00');
    expect(screen.getByTestId('exam-timer').props.accessibilityLabel).toBe(
      '32 minutes 0 seconds remaining',
    );
    expect(screen.getByTestId('exam-timer').props.accessibilityRole).toBe('timer');
  });

  it('changes style AND shows a warning icon at 10 and 5 minutes', async () => {
    clock = END - 11 * M;
    await renderWithTheme(<ExamTimer endsAt={END} now={now} />);
    expect(screen.getByTestId('exam-timer-icon', HIDDEN)).toBeTruthy();
    expect(screen.queryByTestId('exam-timer-warning-icon', HIDDEN)).toBeNull();
    expect(pillColour()).toBe(lightColors.primaryContainer);

    await at(10 * M);
    expect(screen.getByTestId('exam-timer-warning-icon', HIDDEN)).toBeTruthy();
    expect(screen.queryByTestId('exam-timer-icon', HIDDEN)).toBeNull();
    expect(pillColour()).toBe(lightColors.accentContainer);

    await at(5 * M);
    expect(screen.getByTestId('exam-timer-warning-icon', HIDDEN)).toBeTruthy();
    expect(pillColour()).toBe(lightColors.errorContainer);
  });

  it('updates at once when the app returns from the background', async () => {
    clock = END - 30 * M;
    await renderWithTheme(<ExamTimer endsAt={END} now={now} />);
    await at(12 * M, 'foreground');
    expect(text()).toBe('12:00');
  });
});

describe('TimerWatch', () => {
  function watch() {
    const onExpire = jest.fn();
    const onBanner = jest.fn();
    const announce = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => undefined);
    return { onExpire, onBanner, announce };
  }

  it('announces 10, 5 and 1 minute only, never on other ticks or on open', async () => {
    const { onExpire, onBanner, announce } = watch();
    clock = END - 10 * M; // Opened at exactly 10 minutes: no announcement.
    await renderWithTheme(
      <TimerWatch endsAt={END} now={now} onExpire={onExpire} onBanner={onBanner} />,
    );
    for (const left of [9.5, 7, 5.01, 5, 4.99, 3, 1.01, 1, 0.99, 0.5]) await at(left * M);
    expect(announce.mock.calls.map((call) => call[0])).toEqual([
      '5 minutes remaining.',
      '1 minute remaining.',
    ]);
    announce.mockClear();
    clock = END - 11 * M;
    await renderWithTheme(
      <TimerWatch endsAt={END} now={now} onExpire={onExpire} onBanner={onBanner} />,
    );
    await at(10 * M);
    expect(announce.mock.calls.map((call) => call[0])).toEqual(['10 minutes remaining.']);
  });

  it('raises the 5-minute banner once', async () => {
    const { onExpire, onBanner } = watch();
    clock = END - 6 * M;
    await renderWithTheme(
      <TimerWatch endsAt={END} now={now} onExpire={onExpire} onBanner={onBanner} />,
    );
    expect(onBanner).not.toHaveBeenCalled();
    for (const left of [5, 4, 3]) await at(left * M);
    expect(onBanner).toHaveBeenCalledTimes(1);
  });

  it('expires exactly once over two ticks at zero', async () => {
    const { onExpire, onBanner } = watch();
    clock = END - 2_000;
    await renderWithTheme(
      <TimerWatch endsAt={END} now={now} onExpire={onExpire} onBanner={onBanner} />,
    );
    await at(0);
    await at(-1_000);
    await at(-2_000);
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it('expires exactly once when the app returns from the background after the end', async () => {
    const { onExpire, onBanner } = watch();
    clock = END - 30 * M;
    await renderWithTheme(
      <TimerWatch endsAt={END} now={now} onExpire={onExpire} onBanner={onBanner} />,
    );
    await at(-10 * M, 'foreground');
    await at(-10 * M - 1_000);
    await at(-11 * M, 'foreground');
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it('expires at once when opened after the end', async () => {
    const { onExpire, onBanner } = watch();
    clock = END + M;
    await renderWithTheme(
      <TimerWatch endsAt={END} now={now} onExpire={onExpire} onBanner={onBanner} />,
    );
    await at(-M - 1_000);
    expect(onExpire).toHaveBeenCalledTimes(1);
  });
});
