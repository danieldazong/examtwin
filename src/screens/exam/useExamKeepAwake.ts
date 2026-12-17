import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useEffect } from 'react';

/** The one keep-awake tag in the app (D44). */
export const EXAM_KEEP_AWAKE_TAG = 'examtwin-simulation';

/**
 * D44: keeps the screen on while `active` is true, and releases it as soon as `active` turns false
 * or the screen unmounts. Only the exam screen calls this, with `active` true only while it shows an
 * attempt in progress; this file is the only importer of expo-keep-awake (ESLint).
 *
 * A failure to activate or release is ignored on purpose: the timer counts from the clock (D36), so
 * if the screen locks anyway no time is lost, and a failure here must never stop the exam.
 */
export function useExamKeepAwake(active: boolean): void {
  useEffect(() => {
    if (!active) return undefined;
    activateKeepAwakeAsync(EXAM_KEEP_AWAKE_TAG).catch(() => undefined);
    return () => {
      deactivateKeepAwake(EXAM_KEEP_AWAKE_TAG).catch(() => undefined);
    };
  }, [active]);
}
