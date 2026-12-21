import { TextInput, View, type TextInputProps } from 'react-native';

import { Text } from '@/components';
import { useTheme } from '@/theme/ThemeProvider';

export interface AccountFieldProps extends Pick<
  TextInputProps,
  'autoCapitalize' | 'autoComplete' | 'keyboardType' | 'maxLength' | 'textContentType'
> {
  readonly label: string;
  readonly value: string;
  readonly onChangeText: (value: string) => void;
  readonly onSubmit: () => void;
  readonly disabled: boolean;
  /** Shown under the field and read out, or null. */
  readonly error: string | null;
  readonly testID: string;
}

/** A labelled text field (PROMPT 020). The designs have none: built from the existing tokens. */
export function AccountField({
  label,
  value,
  onChangeText,
  onSubmit,
  disabled,
  error,
  testID,
  ...input
}: AccountFieldProps) {
  const theme = useTheme();
  return (
    <View style={{ gap: theme.spacing.xs }}>
      <Text variant="labelMd" color="onSurfaceVariant">
        {label}
      </Text>
      <TextInput
        autoCapitalize="none"
        {...input}
        accessibilityLabel={label}
        autoCorrect={false}
        editable={!disabled}
        maxFontSizeMultiplier={theme.layout.maxFontSizeMultiplier}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmit}
        returnKeyType="done"
        style={[
          theme.typography.bodyLg,
          {
            minHeight: theme.layout.minTouchTarget,
            paddingHorizontal: theme.spacing.md,
            paddingVertical: theme.spacing.sm,
            borderWidth: 1,
            borderRadius: theme.radii.sm,
            borderColor: error === null ? theme.colors.onSurfaceVariant : theme.colors.error,
            backgroundColor: theme.colors.surfaceCard,
            color: theme.colors.onSurface,
          },
        ]}
        testID={testID}
        value={value}
      />
      {error === null ? null : (
        <Text
          variant="bodySm"
          color="error"
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          testID={`${testID}-error`}
        >
          {error}
        </Text>
      )}
    </View>
  );
}
