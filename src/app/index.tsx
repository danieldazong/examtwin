import { Link } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { devStrings } from '@/strings';

// Placeholder route that proves the app runs. Replaced in a later milestone.
export default function Index() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>ExamTwin</Text>
      {__DEV__ ? (
        <>
          <Link href="/dev/diagnostics" style={styles.devLink}>
            {devStrings.diagnosticsLink}
          </Link>
          <Link href="/dev/components" style={styles.devLink}>
            {devStrings.galleryLink}
          </Link>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 28, fontWeight: '600' },
  devLink: { marginTop: 24, fontSize: 14, textDecorationLine: 'underline' },
});
