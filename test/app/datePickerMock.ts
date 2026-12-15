import { act, screen } from '@testing-library/react-native';

/** Simulates the user choosing a date in the (mocked) native date picker. */
export async function chooseDate(testID: string, date: Date): Promise<void> {
  const picker = screen.getByTestId(`${testID}-native`);
  await act(async () => {
    picker.props.onChange({ type: 'set', nativeEvent: { timestamp: date.getTime() } }, date);
  });
}

/** Simulates the user dismissing the native date picker without choosing. */
export async function dismissDatePicker(testID: string): Promise<void> {
  const picker = screen.getByTestId(`${testID}-native`);
  await act(async () => {
    picker.props.onChange({ type: 'dismissed', nativeEvent: {} }, undefined);
  });
}
