import { expect } from '@jest/globals';
import { act, screen } from '@testing-library/react-native';

/*
 * Drives the (mocked) native date picker through its current API (9.x): onValueChange when the user
 * chooses a date, onDismiss when they close it. The deprecated onChange is never passed, which
 * tests check, because passing it logs a warning in Metro (PROMPT 011).
 */

/** Simulates the user choosing a date in the (mocked) native date picker. */
export async function chooseDate(testID: string, date: Date): Promise<void> {
  const picker = screen.getByTestId(`${testID}-native`);
  expect(picker.props.onChange).toBeUndefined();
  await act(async () => {
    picker.props.onValueChange(
      { nativeEvent: { timestamp: date.getTime(), utcOffset: -date.getTimezoneOffset() } },
      date,
    );
  });
}

/** Simulates the user dismissing the native date picker without choosing. */
export async function dismissDatePicker(testID: string): Promise<void> {
  const picker = screen.getByTestId(`${testID}-native`);
  expect(picker.props.onChange).toBeUndefined();
  await act(async () => {
    picker.props.onDismiss();
  });
}
