import { useRouter } from 'expo-router';
import { View } from 'react-native';

import { EmptyState, IconButton, Screen, Text } from '@/components';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

const p = appStrings.paywall;

/**
 * Paywall placeholder (S13). Purchases arrive in M8: this screen has no purchase code, sells
 * nothing and never writes entitlements.
 */
export function PaywallScreen() {
  const theme = useTheme();
  const router = useRouter();
  return (
    <Screen testID="paywall">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
        <IconButton
          icon="back"
          label={p.back}
          onPress={() => router.back()}
          testID="paywall-back"
        />
        <Text variant="headlineMd" color="primary" accessibilityRole="header">
          {p.title}
        </Text>
      </View>
      <EmptyState title={p.title} message={p.message} icon="lock" testID="paywall-message" />
    </Screen>
  );
}
