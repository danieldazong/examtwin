import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import type { Clock } from '@/lib/clock';

/**
 * The current time from the injected clock (D29), read again whenever the screen comes into focus
 * and whenever the app returns to the foreground (AppState "active"). So a date shown on screen,
 * such as Home's countdown, is right after midnight passes while the app was in the background.
 */
export function useNow(clock: Clock): number {
  const [now, setNow] = useState(clock);
  const refresh = useCallback(() => setNow(clock()), [clock]);

  useFocusEffect(refresh);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') refresh();
    });
    return () => subscription.remove();
  }, [refresh]);

  return now;
}
