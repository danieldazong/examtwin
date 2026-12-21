import { useState } from 'react';
import { View } from 'react-native';

import { Text } from '@/components';
import type { SyncService } from '@/data/sync/syncService';
import { devStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

const st = devStrings.download;

const timeText = (at: number | null) => (at === null ? st.never : new Date(at).toLocaleString());

/**
 * The Download section of Diagnostics (PROMPT 022): times and counts only, never a row. The cursor is the
 * server's time of the newest row this phone has seen.
 */
export function DownloadDiagnosticsSection({ backup }: { readonly backup: SyncService }) {
  const theme = useTheme();
  const [{ lastFullAt, lastIncrementalAt, tables }] = useState(() => backup.downloadDiagnostics());
  const perTable = (text: (table: (typeof tables)[number]) => string) =>
    tables.length === 0 ? st.none : tables.map(text).join('\n');
  const rows = [
    ['full', st.lastFull, timeText(lastFullAt)],
    ['incremental', st.lastIncremental, timeText(lastIncrementalAt)],
    ['rows', st.rows, perTable((t) => st.count(t.table, t.rows))],
    ['skipped', st.skipped, perTable((t) => st.count(t.table, t.skipped))],
    ['cursor', st.cursor, perTable((t) => st.cursorOf(t.table, t.cursor ?? st.none))],
  ] as const;

  return (
    <View style={{ gap: theme.spacing.sm }} testID="download-diagnostics">
      <Text variant="titleLg" accessibilityRole="header">
        {st.title}
      </Text>
      {rows.map(([id, label, text]) => (
        <View key={id}>
          <Text variant="labelMd" color="onSurfaceVariant">
            {label}
          </Text>
          <Text testID={`download-${id}-value`}>{text}</Text>
        </View>
      ))}
    </View>
  );
}
