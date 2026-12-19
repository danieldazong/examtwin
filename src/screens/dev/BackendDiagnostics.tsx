import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Text } from '@/components';
import type { AccountService, BackendDiagnostics } from '@/data/backend/accountService';
import { devStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

const st = devStrings.backend;

/** The first letters of the state, never a token, a key or a full user id. */
function rowsOf(d: BackendDiagnostics) {
  const passFail = (ok: boolean) => (ok ? devStrings.pass : devStrings.fail);
  return [
    ['configured', st.configured, d.offReason === null ? st.yes : st.offReasons[d.offReason]],
    ['key', st.keySafe, d.keySafe === null ? st.notChecked : passFail(d.keySafe)],
    ['session', st.session, st.sessions[d.session]],
    ['user', st.userId, d.userIdStart ?? st.none],
    [
      'contact',
      st.lastContact,
      d.lastContactAt === null ? st.notYet : new Date(d.lastContactAt).toLocaleString(),
    ],
    ['profile', st.profile, d.offReason === null ? passFail(d.profileReadable) : st.notChecked],
  ] as const;
}

/** The Backend section of Diagnostics (PROMPT 020). Developer builds only, like the whole screen. */
export function BackendDiagnosticsSection({ account }: { readonly account: AccountService }) {
  const theme = useTheme();
  const [result, setResult] = useState<BackendDiagnostics | null>(null);

  useEffect(() => {
    let active = true;
    void account.diagnostics().then((next) => {
      if (active) setResult(next);
    });
    return () => {
      active = false;
    };
  }, [account]);

  return (
    <View style={{ gap: theme.spacing.sm }} testID="backend-diagnostics">
      <Text variant="titleLg" accessibilityRole="header">
        {st.title}
      </Text>
      {result === null ? (
        <Text>{devStrings.running}</Text>
      ) : (
        rowsOf(result).map(([id, label, text]) => (
          <View key={id} testID={`backend-${id}`}>
            <Text variant="labelMd" color="onSurfaceVariant">
              {label}
            </Text>
            <Text
              color={text === devStrings.fail ? 'error' : 'onSurface'}
              testID={`backend-${id}-value`}
            >
              {text}
            </Text>
          </View>
        ))
      )}
    </View>
  );
}
