import { Redirect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useServices } from '@/bootstrap/ServicesContext';
import type { DiagnosticResult } from '@/data/diagnostics';
import { BackendDiagnosticsSection } from '@/screens/dev/BackendDiagnostics';
import { DownloadDiagnosticsSection } from '@/screens/dev/DownloadDiagnostics';
import { OutboxDiagnosticsSection } from '@/screens/dev/OutboxDiagnostics';
import { devStrings } from '@/strings';
import { useTheme } from '@/theme';

/**
 * Developer-only diagnostics (PROMPT 008). In a production build __DEV__ is false and this route
 * only redirects home. Plain React Native components: no design system yet.
 */
export default function DiagnosticsRoute() {
  if (!__DEV__) return <Redirect href="/" />;
  return <DiagnosticsScreen />;
}

type State =
  | { readonly kind: 'running' }
  | { readonly kind: 'done'; readonly results: readonly DiagnosticResult[] }
  | { readonly kind: 'error' };

function DiagnosticsScreen() {
  const [state, setState] = useState<State>({ kind: 'running' });
  const [run, setRun] = useState(0);
  const { runDiagnostics, account, backup } = useServices();

  useEffect(() => {
    let active = true;
    runDiagnostics().then(
      (results) => {
        if (active) setState({ kind: 'done', results });
      },
      () => {
        if (active) setState({ kind: 'error' });
      },
    );
    return () => {
      active = false;
    };
  }, [run, runDiagnostics]);

  const runAgain = useCallback(() => {
    setState({ kind: 'running' });
    setRun((n) => n + 1);
  }, []);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title} accessibilityRole="header">
        {devStrings.diagnosticsTitle}
      </Text>
      <Text style={styles.intro}>{devStrings.diagnosticsIntro}</Text>
      {state.kind === 'running' ? <Text>{devStrings.running}</Text> : null}
      {state.kind === 'error' ? <Text>{devStrings.couldNotRun}</Text> : null}
      {state.kind === 'done' ? <Results results={state.results} /> : null}
      {/* A new key on every run, so "Run again" reads these again too. */}
      <BackendDiagnosticsSection key={`backend-${run}`} account={account} />
      <OutboxDiagnosticsSection key={`outbox-${run}`} backup={backup} />
      <DownloadDiagnosticsSection key={`download-${run}`} backup={backup} />
      <Pressable accessibilityRole="button" onPress={runAgain} style={styles.button}>
        <Text style={styles.buttonText}>{devStrings.runAgain}</Text>
      </Pressable>
    </ScrollView>
  );
}

function Results({ results }: { readonly results: readonly DiagnosticResult[] }) {
  const failed = results.filter((result) => !result.passed).length;
  return (
    <View>
      <Text style={styles.summary}>
        {failed === 0 ? devStrings.allPassed : devStrings.someFailed(failed)}
      </Text>
      {results.map((result) => (
        <CheckRow key={result.id} result={result} />
      ))}
    </View>
  );
}

function CheckRow({ result }: { readonly result: DiagnosticResult }) {
  const { colors } = useTheme();
  const reason = result.passed ? null : devStrings.reasons[result.reason];
  const detail = [reason, result.detail].filter((part) => part !== null).join(' ');
  return (
    <View style={styles.row} testID={`check-${result.id}`}>
      <Text style={[styles.badge, { color: result.passed ? colors.success : colors.error }]}>
        {result.passed ? devStrings.pass : devStrings.fail}
      </Text>
      <View style={styles.rowText}>
        <Text style={styles.label}>{devStrings.checks[result.id]}</Text>
        {detail.length > 0 ? <Text style={styles.detail}>{detail}</Text> : null}
        {__DEV__ && result.error !== undefined ? (
          <Text style={styles.detail} testID={`check-${result.id}-error`}>
            {devStrings.databaseSaid(result.error)}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 24, paddingTop: 64, gap: 12 },
  title: { fontSize: 24, fontWeight: '600' },
  intro: { fontSize: 14 },
  summary: { fontSize: 16, fontWeight: '600', marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 8 },
  badge: { fontWeight: '700', width: 48 },
  rowText: { flex: 1 },
  label: { fontSize: 15 },
  detail: { fontSize: 13, opacity: 0.75 },
  button: { marginTop: 16, padding: 12, borderWidth: 1, borderRadius: 8, alignItems: 'center' },
  buttonText: { fontSize: 15 },
});
