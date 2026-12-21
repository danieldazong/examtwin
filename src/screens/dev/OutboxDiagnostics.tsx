import { useState } from 'react';
import { View } from 'react-native';

import { Text } from '@/components';
import type { BackupDiagnostics, SyncService } from '@/data/sync/syncService';
import { devStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

const st = devStrings.outbox;

function rowsOf(d: BackupDiagnostics) {
  const failures = d.failures.map((f) => st.failure(f.eventType, f.code, f.count)).join('\n');
  return [
    ['pending', st.pending, String(d.pending)],
    ['sent', st.sent, String(d.sent)],
    ['failed', st.failed, String(d.failed)],
    [
      'last',
      st.lastSent,
      d.lastSentAt === null ? st.never : new Date(d.lastSentAt).toLocaleString(),
    ],
    ['failures', st.failures, failures === '' ? st.none : failures],
  ] as const;
}

/**
 * The Outbox section of Diagnostics (PROMPT 021): counts, times, event types and error codes, never
 * what an event holds. Developer builds only, like the whole screen.
 */
export function OutboxDiagnosticsSection({ backup }: { readonly backup: SyncService }) {
  const theme = useTheme();
  const [result] = useState(() => backup.diagnostics());

  return (
    <View style={{ gap: theme.spacing.sm }} testID="outbox-diagnostics">
      <Text variant="titleLg" accessibilityRole="header">
        {st.title}
      </Text>
      {rowsOf(result).map(([id, label, text]) => (
        <View key={id}>
          <Text variant="labelMd" color="onSurfaceVariant">
            {label}
          </Text>
          <Text testID={`outbox-${id}-value`}>{text}</Text>
        </View>
      ))}
    </View>
  );
}
