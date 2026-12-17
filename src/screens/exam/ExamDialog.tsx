import { Modal, View } from 'react-native';

import { Button, Card, Text } from '@/components';
import { useTheme } from '@/theme/ThemeProvider';

export interface ExamDialogProps {
  readonly visible: boolean;
  readonly title: string;
  readonly message: string;
  /** The safe choice (Stay, Keep reviewing): the primary button, and what back does. */
  readonly safeLabel: string;
  readonly onSafe: () => void;
  readonly actionLabel: string;
  readonly onAction: () => void;
  readonly busy?: boolean;
  /** An error shown inside the dialog, or null. */
  readonly error?: string | null;
  readonly testID: string;
}

/** A confirmation over the exam. The safe choice is the primary button and Android back. */
export function ExamDialog({
  visible,
  title,
  message,
  safeLabel,
  onSafe,
  actionLabel,
  onAction,
  busy = false,
  error = null,
  testID,
}: ExamDialogProps) {
  const theme = useTheme();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onSafe}>
      <View
        style={{
          flex: 1,
          justifyContent: 'center',
          padding: theme.spacing.xl,
          backgroundColor: theme.colors.scrim,
        }}
      >
        <Card testID={testID}>
          <View accessibilityRole="alert" style={{ gap: theme.spacing.sm }}>
            <Text variant="titleLg" color="primary" accessibilityRole="header">
              {title}
            </Text>
            <Text variant="bodyMd" color="onSurface" testID={`${testID}-message`}>
              {message}
            </Text>
            {error === null ? null : (
              <Text variant="bodyMd" color="error" testID={`${testID}-error`}>
                {error}
              </Text>
            )}
          </View>
          <View style={{ gap: theme.spacing.sm, marginTop: theme.spacing.md }}>
            <Button label={safeLabel} fullWidth onPress={onSafe} testID={`${testID}-safe`} />
            <Button
              label={actionLabel}
              variant="outline"
              fullWidth
              loading={busy}
              onPress={onAction}
              testID={`${testID}-action`}
            />
          </View>
        </Card>
      </View>
    </Modal>
  );
}
