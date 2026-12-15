import DateTimePicker from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { Button, Icon, ListRow, Text } from '@/components';
import type { Clock } from '@/lib/clock';
import {
  formatLocalDate,
  isBeforeToday,
  isoDateOfLocalDate,
  localDateFromIso,
  localIsoDate,
} from '@/lib/dates';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

const p = appStrings.picker;

export interface ExamDateFieldProps {
  /** The chosen ISO date, or null. */
  readonly value: string | null;
  /** Called with a date that is today or later, or null when cleared. */
  readonly onChange: (isoDate: string | null) => void;
  readonly clock: Clock;
  /** field: the picker's date input; row: a Settings list row. */
  readonly variant?: 'field' | 'row';
  /** Title of the Settings row. */
  readonly rowTitle?: string;
  /** Text shown in the row when no date is set. */
  readonly emptyText?: string;
  readonly testID: string;
}

/**
 * The optional exam date, chosen with the platform's date picker. Dates before today (by the
 * injected clock, in the user's local time zone) are rejected with a message (D29).
 */
export function ExamDateField({
  value,
  onChange,
  clock,
  variant = 'field',
  rowTitle = '',
  emptyText = p.chooseDate,
  testID,
}: ExamDateFieldProps) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const formatted = value === null ? null : formatLocalDate(value);
  const today = localDateFromIso(localIsoDate(clock())) ?? undefined;

  // The picker's current API (9.x): onValueChange when a date is chosen, onDismiss when it is
  // closed without one. The old onChange is deprecated and logs a warning (PROMPT 011).
  const handleValueChange = (_event: unknown, date: Date) => {
    setOpen(false);
    const iso = isoDateOfLocalDate(date);
    if (isBeforeToday(iso, clock())) {
      setError(p.pastDate);
      return;
    }
    setError(null);
    onChange(iso);
  };

  const trigger =
    variant === 'row' ? (
      <ListRow
        title={rowTitle}
        trailingValue={formatted ?? emptyText}
        onPress={() => setOpen(true)}
        testID={`${testID}-open`}
      />
    ) : (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={formatted === null ? p.chooseDate : p.changeDate(formatted)}
        onPress={() => setOpen(true)}
        testID={`${testID}-open`}
        style={{
          minHeight: theme.layout.minTouchTarget,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: theme.spacing.sm,
          backgroundColor: theme.colors.surface,
          borderWidth: 1,
          borderColor: theme.colors.outline,
          borderRadius: theme.radii.sm,
          paddingHorizontal: theme.spacing.md,
          paddingVertical: theme.spacing.md,
        }}
      >
        <Text variant="bodyMd" color={formatted === null ? 'onSurfaceVariant' : 'onSurface'}>
          {formatted ?? p.chooseDate}
        </Text>
        <Icon name="calendar" size={20} color="primary" />
      </Pressable>
    );

  return (
    <View style={{ gap: theme.spacing.sm }}>
      {trigger}
      {open ? (
        <DateTimePicker
          testID={`${testID}-native`}
          mode="date"
          value={(value === null ? null : localDateFromIso(value)) ?? today ?? new Date(clock())}
          minimumDate={today}
          display={Platform.OS === 'ios' ? 'inline' : 'default'}
          onValueChange={handleValueChange}
          onDismiss={() => setOpen(false)}
        />
      ) : null}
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
      {value === null ? null : (
        <Button
          label={variant === 'row' ? appStrings.settings.clearExamDate : p.clearDate}
          variant="text"
          size="sm"
          onPress={() => {
            setError(null);
            onChange(null);
          }}
          testID={`${testID}-clear`}
        />
      )}
    </View>
  );
}
