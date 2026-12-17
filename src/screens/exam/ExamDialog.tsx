import { Modal, View } from 'react-native';

import { Button, Card, Text, type ButtonVariant } from '@/components';
import { useTheme } from '@/theme/ThemeProvider';

export interface ExamDialogButton {
  /** Becomes the button's testID: `${dialog testID}-${id}`. */
  readonly id: string;
  readonly label: string;
  readonly onPress: () => void;
  readonly variant: Extract<ButtonVariant, 'primary' | 'outline' | 'destructive'>;
  readonly loading?: boolean;
}

export interface ExamDialogProps {
  readonly visible: boolean;
  readonly title: string;
  readonly message: string;
  /** Top to bottom. The first is the safe choice and should be the primary button. */
  readonly buttons: readonly ExamDialogButton[];
  /** What Android back (and closing the modal) does: the safe choice. */
  readonly onDismiss: () => void;
  /** An error shown inside the dialog, or null. */
  readonly error?: string | null;
  readonly testID: string;
}

/** A confirmation over the exam. The safe choice comes first and is what back does. */
export function ExamDialog({
  visible,
  title,
  message,
  buttons,
  onDismiss,
  error = null,
  testID,
}: ExamDialogProps) {
  const theme = useTheme();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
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
            {buttons.map((button) => (
              <Button
                key={button.id}
                label={button.label}
                variant={button.variant}
                fullWidth
                loading={button.loading === true}
                onPress={button.onPress}
                testID={`${testID}-${button.id}`}
              />
            ))}
          </View>
        </Card>
      </View>
    </Modal>
  );
}
