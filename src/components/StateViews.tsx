import type { ReactNode } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { componentStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';
import type { ColorTokens } from '@/theme/tokens';

import { Button } from './Button';
import { Icon, type IconName } from './Icon';
import { ProgressBar } from './ProgressBar';
import { Text } from './Text';

interface StateFrameProps {
  readonly icon?: IconName;
  readonly iconColor?: keyof ColorTokens;
  readonly title: string;
  readonly message?: string;
  readonly children?: ReactNode;
  /** 'alert' makes screen readers announce the state as soon as it appears. */
  readonly live?: 'polite' | 'assertive';
  readonly testID?: string;
}

/** Shared centred layout of every state view. */
function StateFrame({
  icon,
  iconColor = 'primary',
  title,
  message,
  children,
  live,
  testID,
}: StateFrameProps) {
  const theme = useTheme();
  return (
    <View
      testID={testID}
      accessibilityLiveRegion={live}
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: theme.spacing.md,
        padding: theme.spacing.xl,
      }}
    >
      {icon === undefined ? null : <Icon name={icon} size={40} color={iconColor} />}
      <Text variant="titleLg" color="onSurface" align="center" accessibilityRole="header">
        {title}
      </Text>
      {message === undefined ? null : (
        <Text variant="bodyMd" color="onSurfaceVariant" align="center">
          {message}
        </Text>
      )}
      {children}
    </View>
  );
}

export interface LoadingStateProps {
  readonly label?: string;
  readonly testID?: string;
}

export function LoadingState({ label = componentStrings.loading, testID }: LoadingStateProps) {
  const theme = useTheme();
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityState={{ busy: true }}
      style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: theme.spacing.md }}
    >
      <ActivityIndicator size="large" color={theme.colors.primary} />
      <Text variant="bodyMd" color="onSurfaceVariant">
        {label}
      </Text>
    </View>
  );
}

export interface EmptyStateProps {
  readonly title?: string;
  readonly message?: string;
  readonly icon?: IconName;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
  readonly testID?: string;
}

export function EmptyState({
  title = componentStrings.emptyTitle,
  message,
  icon = 'empty',
  actionLabel,
  onAction,
  testID,
}: EmptyStateProps) {
  return (
    <StateFrame
      icon={icon}
      iconColor="onSurfaceVariant"
      title={title}
      message={message}
      testID={testID}
    >
      {actionLabel === undefined || onAction === undefined ? null : (
        <Button label={actionLabel} onPress={onAction} variant="secondary" />
      )}
    </StateFrame>
  );
}

export interface ErrorStateProps {
  readonly title?: string;
  readonly message?: string;
  readonly retryLabel?: string;
  readonly onRetry: () => void;
  /** True while the retry is running. */
  readonly retrying?: boolean;
  readonly testID?: string;
}

export function ErrorState({
  title = componentStrings.errorTitle,
  message = componentStrings.errorMessage,
  retryLabel = componentStrings.retry,
  onRetry,
  retrying = false,
  testID,
}: ErrorStateProps) {
  return (
    <StateFrame
      icon="error"
      iconColor="error"
      title={title}
      message={message}
      live="assertive"
      testID={testID}
    >
      <Button label={retryLabel} onPress={onRetry} icon="retry" loading={retrying} />
    </StateFrame>
  );
}

export interface OfflineStateProps {
  readonly title?: string;
  readonly message?: string;
  readonly retryLabel?: string;
  /** Optional: offer a retry when the connection may be back. */
  readonly onRetry?: () => void;
  readonly testID?: string;
}

export function OfflineState({
  title = componentStrings.offlineTitle,
  message = componentStrings.offlineMessage,
  retryLabel = componentStrings.retry,
  onRetry,
  testID,
}: OfflineStateProps) {
  return (
    <StateFrame
      icon="offline"
      iconColor="onSurfaceVariant"
      title={title}
      message={message}
      live="polite"
      testID={testID}
    >
      {onRetry === undefined ? null : (
        <Button label={retryLabel} onPress={onRetry} variant="outline" icon="retry" />
      )}
    </StateFrame>
  );
}

export interface DownloadingStateProps {
  /** Progress from 0 to 1. */
  readonly progress: number;
  readonly title?: string;
  readonly message?: string;
  readonly testID?: string;
}

export function DownloadingState({
  progress,
  title = componentStrings.downloadingTitle,
  message,
  testID,
}: DownloadingStateProps) {
  const theme = useTheme();
  const percent = Math.round(
    Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0)) * 100,
  );
  return (
    <StateFrame icon="download" title={title} message={message} live="polite" testID={testID}>
      <View style={{ alignSelf: 'stretch', gap: theme.spacing.sm }}>
        <ProgressBar
          value={progress}
          label={`${title}, ${componentStrings.percent(percent)}`}
          testID={testID === undefined ? undefined : `${testID}-bar`}
        />
        <Text variant="monoSm" color="onSurfaceVariant" align="center">
          {`${percent}%`}
        </Text>
      </View>
    </StateFrame>
  );
}
