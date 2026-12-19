import { useFonts } from 'expo-font';
import { useEffect, useState } from 'react';

import { log } from '@/lib/log';

import { fontAssets } from './fonts';

/** After this long the app starts with system fonts rather than wait any longer. */
export const FONT_LOAD_TIMEOUT_MS = 4000;

export type FontStatus = 'loading' | 'loaded' | 'fallback';

/**
 * Loads the bundled fonts. Never blocks the app: on an error, or if loading takes longer than the
 * timeout, it reports 'fallback' and the theme uses system fonts. Logs a short, safe message only.
 */
export function useAppFonts(timeoutMs = FONT_LOAD_TIMEOUT_MS): FontStatus {
  const [loaded, error] = useFonts(fontAssets);
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (loaded || error !== null) return undefined;
    const timer = setTimeout(() => setTimedOut(true), timeoutMs);
    return () => clearTimeout(timer);
  }, [loaded, error, timeoutMs]);

  useEffect(() => {
    if (error !== null) log.warn('[fonts] bundled fonts failed to load; using system fonts');
  }, [error]);

  if (loaded) return 'loaded';
  if (error !== null || timedOut) return 'fallback';
  return 'loading';
}
