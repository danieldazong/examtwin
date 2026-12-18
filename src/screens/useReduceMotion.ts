import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/**
 * Whether the system "Reduce Motion" setting is on (PROMPT 016, 4c), following changes while the
 * screen is open. Until the first answer arrives it reports false.
 */
export function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (live) setReduce(value === true);
      })
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) =>
      setReduce(value === true),
    );
    return () => {
      live = false;
      subscription.remove();
    };
  }, []);
  return reduce;
}
