import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import { useServices } from '@/bootstrap/ServicesContext';

/**
 * Reads a screen's data again when it comes into focus and, while it is in focus, when a download brought
 * something new from another phone (PROMPT 022). `reload` must keep its identity between renders.
 */
export function useFocusReload(reload: () => void): void {
  const { backup } = useServices();
  useFocusEffect(
    useCallback(() => {
      reload();
      return backup.onDownloaded(reload);
    }, [reload, backup]),
  );
}
