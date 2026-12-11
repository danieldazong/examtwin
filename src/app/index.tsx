import { StyleSheet, Text, View } from 'react-native';

// Placeholder route that proves the app runs. Replaced in a later milestone.
export default function Index() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>ExamTwin</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 28, fontWeight: '600' },
});
