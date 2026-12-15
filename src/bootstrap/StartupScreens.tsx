import { View } from 'react-native';

import { Card, ErrorState, Icon, LoadingState, Screen, Text } from '@/components';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

const s = appStrings.startup;

/** Shown only in development builds, under a start-up error. */
function DevDetails({ detail }: { readonly detail: string | null }) {
  if (detail === null) return null;
  return (
    <Card>
      <Text variant="labelMd" color="onSurfaceVariant">
        {s.devDetailsTitle}
      </Text>
      <Text variant="monoSm" testID="startup-dev-detail">
        {detail}
      </Text>
    </Card>
  );
}

/** The bundled config is invalid. Retrying cannot help, so there is no retry button. */
export function FatalErrorScreen({ devDetail }: { readonly devDetail: string | null }) {
  const theme = useTheme();
  return (
    <Screen scroll testID="startup-fatal">
      <View
        accessibilityLiveRegion="assertive"
        style={{ alignItems: 'center', gap: theme.spacing.md, paddingTop: theme.spacing.xl }}
      >
        <Icon name="error" size={40} color="error" />
        <Text variant="titleLg" align="center" accessibilityRole="header">
          {s.fatalTitle}
        </Text>
        <Text variant="bodyMd" color="onSurfaceVariant" align="center">
          {s.fatalMessage}
        </Text>
      </View>
      <DevDetails detail={devDetail} />
    </Screen>
  );
}

/** The database could not be opened or migrated. Retry runs start-up again. */
export function DatabaseErrorScreen({
  devDetail,
  onRetry,
}: {
  readonly devDetail: string | null;
  readonly onRetry: () => void;
}) {
  return (
    <Screen scroll testID="startup-database-error">
      <ErrorState
        title={s.databaseTitle}
        message={s.databaseMessage}
        retryLabel={s.retry}
        onRetry={onRetry}
      />
      <DevDetails detail={devDetail} />
    </Screen>
  );
}

/** Shown while start-up runs again (after Retry or Reset); the splash covers the first run. */
export function StartupLoadingScreen() {
  return (
    <Screen testID="startup-loading">
      <LoadingState label={s.loading} />
    </Screen>
  );
}
