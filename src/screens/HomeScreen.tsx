import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useServices } from '@/bootstrap/ServicesContext';
import { EmptyState, Icon, IconButton, Text } from '@/components';
import { examCountdown } from '@/lib/dates';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import { useCurrentExam } from './useCurrentExam';
import { useNow } from './useNow';

const h = appStrings.home;

/** Countdown pill text (D32): hidden without a date or once the date has passed. */
export function countdownText(examDate: string | null, nowMs: number): string | null {
  const days = examCountdown(examDate, nowMs);
  if (days === null) return null;
  return days === 0 ? h.countdownToday : h.countdownDays(days);
}

/** The Home header from design/home: exam pill, countdown pill and the Settings gear (D32). */
function HomeHeader({
  shortName,
  countdown,
  onChangeExam,
  onOpenSettings,
}: {
  readonly shortName: string | null;
  readonly countdown: string | null;
  readonly onChangeExam: () => void;
  readonly onOpenSettings: () => void;
}) {
  const theme = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: theme.spacing.sm,
        paddingHorizontal: theme.spacing.pageMargin,
        paddingVertical: theme.spacing.md,
        backgroundColor: theme.colors.surface,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: theme.colors.outline,
      }}
    >
      {shortName === null ? (
        <View />
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={h.examPillLabel(shortName)}
          onPress={onChangeExam}
          hitSlop={4}
          testID="home-exam-pill"
          style={({ pressed }) => ({
            minHeight: 36,
            flexDirection: 'row',
            alignItems: 'center',
            gap: theme.spacing.xs,
            backgroundColor: theme.colors.surfaceCard,
            borderWidth: 1,
            borderColor: pressed ? theme.colors.primary : theme.colors.outline,
            borderRadius: theme.radii.full,
            paddingHorizontal: theme.spacing.md,
            paddingVertical: theme.spacing.xs,
          })}
        >
          <View
            style={{
              width: 8,
              height: 8,
              borderRadius: theme.radii.full,
              backgroundColor: theme.colors.accent,
            }}
          />
          <Text variant="titleMd" color="primary">
            {shortName}
          </Text>
          <Icon name="expand-more" size={22} color="primary" />
        </Pressable>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs }}>
        {countdown === null ? null : (
          <View
            accessible
            accessibilityLabel={countdown}
            testID="home-countdown"
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: theme.spacing.xs,
              backgroundColor: theme.colors.primaryContainer,
              borderRadius: theme.radii.full,
              paddingHorizontal: theme.spacing.md,
              paddingVertical: theme.spacing.xs,
            }}
          >
            <Icon name="calendar" size={16} color="primary" />
            <Text variant="labelMd" color="primary">
              {countdown}
            </Text>
          </View>
        )}
        <IconButton
          icon="settings"
          label={h.settings}
          onPress={onOpenSettings}
          testID="home-settings"
        />
      </View>
    </View>
  );
}

/** Home tab (S2). Only the header is built in PROMPT 010; the content is a placeholder. */
export function HomeScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { clock } = useServices();
  const { current } = useCurrentExam();
  // Re-read on focus and when the app comes back to the foreground, so the countdown is right
  // after midnight passes in the background (PROMPT 011).
  const now = useNow(clock);
  return (
    <SafeAreaView
      edges={['top', 'right', 'left']}
      style={{ flex: 1, backgroundColor: theme.colors.surface }}
      testID="tab-home"
    >
      <HomeHeader
        shortName={current?.config.name ?? null}
        countdown={countdownText(current?.examDate ?? null, now)}
        onChangeExam={() => router.push('/exam-picker?mode=change')}
        onOpenSettings={() => router.push('/settings')}
      />
      <EmptyState
        title={appStrings.placeholders.home}
        message={appStrings.placeholders.message}
        icon="home"
      />
    </SafeAreaView>
  );
}
