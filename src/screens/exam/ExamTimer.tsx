import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, View } from 'react-native';

import { Icon, Text } from '@/components';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';
import type { ColorTokens } from '@/theme/tokens';

import {
  crossedMark,
  formatRemaining,
  spokenRemaining,
  TIMER_BANNER_MINUTES,
  timerLevel,
  type TimerLevel,
} from './timerText';

/** How often the timer reads the clock. The time left is never counted, only computed (D36). */
export const TIMER_TICK_MS = 1000;
const MINUTE = 60_000;

/**
 * Calls `read` every tick and whenever the app comes back to the foreground (AppState "active"),
 * so the value is right at once after the phone was locked or the app was in the background.
 */
function useTicking<T>(read: () => T): T {
  const readRef = useRef(read);
  useEffect(() => {
    readRef.current = read;
  }, [read]);
  const [value, setValue] = useState(read);
  useEffect(() => {
    const refresh = () => setValue(readRef.current());
    const interval = setInterval(refresh, TIMER_TICK_MS);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, []);
  return value;
}

interface Colors {
  readonly background: keyof ColorTokens;
  readonly foreground: keyof ColorTokens;
  readonly border: keyof ColorTokens | null;
}

const LEVELS: Record<TimerLevel, Colors> = {
  normal: { background: 'primaryContainer', foreground: 'primary', border: null },
  warning: { background: 'accentContainer', foreground: 'onAccentContainer', border: 'accent' },
  critical: { background: 'errorContainer', foreground: 'onErrorContainer', border: 'error' },
};

export interface ExamTimerProps {
  /** The session's end time (epoch ms). */
  readonly endsAt: number;
  /** The effective time now (D24, D29). */
  readonly now: () => number;
  readonly size?: 'md' | 'sm';
  readonly testID?: string;
}

/**
 * The timer pill. Only this component re-renders every second. From 10 minutes left it changes
 * colour AND shows a warning icon instead of the timer icon (never colour alone); from 5 minutes it
 * turns red.
 */
export function ExamTimer({ endsAt, now, size = 'md', testID = 'exam-timer' }: ExamTimerProps) {
  const theme = useTheme();
  const remaining = useTicking(() => Math.max(0, endsAt - now()));
  const level = timerLevel(remaining);
  const colors = LEVELS[level];
  return (
    <View
      accessible
      accessibilityRole="timer"
      accessibilityLabel={spokenRemaining(remaining)}
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.xs,
        paddingHorizontal: theme.spacing.md,
        minHeight: 32,
        borderRadius: theme.radii.full,
        backgroundColor: theme.colors[colors.background],
        borderWidth: colors.border === null ? 0 : 1,
        borderColor: colors.border === null ? undefined : theme.colors[colors.border],
      }}
    >
      {level === 'normal' ? (
        <Icon name="timer" size={18} color={colors.foreground} testID={`${testID}-icon`} />
      ) : (
        <Icon
          name="warning"
          size={18}
          color={colors.foreground}
          label={appStrings.timer.warning}
          testID={`${testID}-warning-icon`}
        />
      )}
      <Text
        variant={size === 'sm' ? 'monoSm' : 'monoMd'}
        color={colors.foreground}
        style={{ fontVariant: ['tabular-nums'] }}
        testID={`${testID}-text`}
      >
        {formatRemaining(remaining)}
      </Text>
    </View>
  );
}

export interface TimerWatchProps {
  readonly endsAt: number;
  readonly now: () => number;
  /** Called once when the time is up (also when it was already up on mount). */
  readonly onExpire: () => void;
  /** Called once when 5 minutes or less are left. */
  readonly onBanner: () => void;
}

/**
 * Renders nothing. Watches the time left for the screen: announces 10, 5 and 1 minute to screen
 * readers, raises the 5-minute banner once, and calls onExpire exactly once at zero, however many
 * ticks or returns from the background reach it (D36).
 */
export function TimerWatch({ endsAt, now, onExpire, onBanner }: TimerWatchProps) {
  const callbacks = useRef({ onExpire, onBanner });
  useEffect(() => {
    callbacks.current = { onExpire, onBanner };
  }, [onExpire, onBanner]);
  const state = useRef({ previous: Number.POSITIVE_INFINITY, expired: false, banner: false });
  const remaining = useTicking(() => Math.max(0, endsAt - now()));

  useEffect(() => {
    const seen = state.current;
    const previous = seen.previous;
    seen.previous = remaining;
    if (seen.expired) return;
    if (remaining <= 0) {
      seen.expired = true;
      callbacks.current.onExpire();
      return;
    }
    if (!seen.banner && remaining <= TIMER_BANNER_MINUTES * MINUTE) {
      seen.banner = true;
      callbacks.current.onBanner();
    }
    // The first reading (previous = Infinity) is not a crossing: no announcement on open.
    const mark = Number.isFinite(previous) ? crossedMark(previous, remaining) : null;
    if (mark !== null) AccessibilityInfo.announceForAccessibility(appStrings.timer.announce(mark));
  }, [remaining]);

  return null;
}
