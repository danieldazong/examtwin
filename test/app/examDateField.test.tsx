import { describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { useState } from 'react';

import { ExamDateField } from '@/screens/ExamDateField';
import { appStrings } from '@/strings';

import { renderWithTheme } from '../components/renderWithTheme';
import { localTime } from '../helpers/appServices';
import { allowConsole, consoleCalls } from '../setup/consoleGuard';

/*
 * ExamDateField with the REAL @react-native-community/datetimepicker (not mocked), so its
 * deprecation warning would reach the console guard and fail these tests. The native view is
 * driven the way iOS drives it: its onChange event for a chosen date, onPickerDismiss for a
 * dismissal (PROMPT 011).
 */

const p = appStrings.picker;
const NOW = localTime(2026, 12, 15, 10);

interface NativePickerProps {
  readonly onChange: (event: { nativeEvent: { timestamp: number } }) => void;
  readonly onPickerDismiss: () => void;
}

function Harness({ initial = null }: { readonly initial?: string | null }) {
  const [value, setValue] = useState<string | null>(initial);
  return <ExamDateField value={value} onChange={setValue} clock={() => NOW} testID="date-field" />;
}

async function openPicker() {
  await fireEvent.press(screen.getByTestId('date-field-open'));
  return screen.getByTestId('date-field-native').props as NativePickerProps;
}

async function nativeChoose(date: Date) {
  const native = await openPicker();
  await act(async () => native.onChange({ nativeEvent: { timestamp: date.getTime() } }));
}

describe('ExamDateField on the DateTimePicker 9 API (PROMPT 011)', () => {
  it('opens the real picker without the deprecation warning', async () => {
    await renderWithTheme(<Harness />);
    const native = await openPicker();
    expect(typeof native.onChange).toBe('function'); // the library's own native handler
    expect(consoleCalls('warn')).toEqual([]);
  });

  it('saves a date chosen today or later', async () => {
    await renderWithTheme(<Harness />);
    await nativeChoose(new Date(2027, 0, 7, 12));
    expect(screen.getByText('January 7, 2027')).toBeTruthy();
    expect(screen.queryByTestId('date-field-native')).toBeNull();
    expect(screen.queryByTestId('date-field-error')).toBeNull();
  });

  it('accepts today', async () => {
    await renderWithTheme(<Harness />);
    await nativeChoose(new Date(2026, 11, 15, 8));
    expect(screen.getByText('December 15, 2026')).toBeTruthy();
  });

  it('rejects a past date with a message and keeps the old value', async () => {
    await renderWithTheme(<Harness initial="2027-01-07" />);
    await nativeChoose(new Date(2026, 11, 14, 23, 59));
    expect(screen.getByTestId('date-field-error')).toBeTruthy();
    expect(screen.getByText(p.pastDate)).toBeTruthy();
    expect(screen.getByText('January 7, 2027')).toBeTruthy();
  });

  it('closes on dismiss without changing the value', async () => {
    await renderWithTheme(<Harness initial="2027-01-07" />);
    const native = await openPicker();
    await act(async () => native.onPickerDismiss());
    expect(screen.queryByTestId('date-field-native')).toBeNull();
    expect(screen.getByText('January 7, 2027')).toBeTruthy();
    expect(screen.queryByTestId('date-field-error')).toBeNull();
  });

  it('clears the date, and clears a past-date message', async () => {
    await renderWithTheme(<Harness initial="2027-01-07" />);
    await nativeChoose(new Date(2026, 0, 1, 12));
    expect(screen.getByTestId('date-field-error')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('date-field-clear'));
    expect(screen.getByText(p.chooseDate)).toBeTruthy();
    expect(screen.queryByTestId('date-field-error')).toBeNull();
    expect(screen.queryByTestId('date-field-clear')).toBeNull();
  });

  // Runs last: the library warns once per run, so this control would hide a later warning.
  it('control: the real library does warn when onChange is passed (so the checks above mean something)', async () => {
    allowConsole('warn', /`onChange` is deprecated/);
    const { default: DateTimePicker } = jest.requireActual<
      typeof import('@react-native-community/datetimepicker')
    >('@react-native-community/datetimepicker');
    await renderWithTheme(
      <DateTimePicker value={new Date(NOW)} mode="date" onChange={() => undefined} />,
    );
    expect(consoleCalls('warn').join('\n')).toMatch(/`onChange` is deprecated/);
  });
});
