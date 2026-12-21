import { View } from 'react-native';

import { Button, Icon, Text } from '@/components';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

const s = appStrings.exam;

/** A small message above the content that never blocks it: a failed save (D37), five minutes left. */
export function Banner({
  tone,
  message,
  onDismiss,
  testID,
}: {
  readonly tone: 'error' | 'warning';
  readonly message: string;
  readonly onDismiss?: () => void;
  readonly testID: string;
}) {
  const theme = useTheme();
  const error = tone === 'error';
  return (
    <View
      accessibilityLiveRegion="polite"
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.sm,
        marginHorizontal: theme.spacing.pageMargin,
        marginTop: theme.spacing.sm,
        paddingHorizontal: theme.spacing.md,
        paddingVertical: theme.spacing.sm,
        borderRadius: theme.radii.sm,
        backgroundColor: error ? theme.colors.errorContainer : theme.colors.accentContainer,
      }}
    >
      <Icon
        name={error ? 'error' : 'warning'}
        size={18}
        color={error ? 'error' : 'onAccentContainer'}
      />
      <Text
        variant="bodySm"
        color={error ? 'onErrorContainer' : 'onAccentContainer'}
        style={{ flex: 1 }}
      >
        {message}
      </Text>
      {onDismiss === undefined ? null : (
        <Button
          label={s.dismiss}
          variant="text"
          size="sm"
          onPress={onDismiss}
          testID={`${testID}-dismiss`}
        />
      )}
    </View>
  );
}
