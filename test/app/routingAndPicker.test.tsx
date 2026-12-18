import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { appStrings } from '@/strings';

import { localTime, testClock } from '../helpers/appServices';
import { chooseDate, dismissDatePicker } from './datePickerMock';
import { renderApp } from './renderApp';

jest.mock('@react-native-community/datetimepicker', () => {
  // The native picker cannot run in Jest: a View that keeps its props, so tests can "choose".
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { __esModule: true, default: (props: object) => createElement(View, props) };
});

const p = appStrings.picker;
const day = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12);

describe('first-run routing', () => {
  it('goes to the exam picker when no exam has been chosen', async () => {
    const app = await renderApp();
    expect(await screen.findByText(p.title)).toBeTruthy();
    expect(app.getPathname()).toBe('/exam-picker');
    expect(app.onSettled).toHaveBeenCalled();
  });

  it('goes to the tabs when a current exam is saved', async () => {
    const app = await renderApp({ seed: { examId: 'fake' } });
    expect(await screen.findByTestId('tab-home')).toBeTruthy();
    expect(app.getPathname()).toBe('/home');
  });

  it('goes to the picker when the saved exam is no longer in this field', async () => {
    const app = await renderApp({ seed: { examId: 'retired' } });
    expect(await screen.findByText(p.title)).toBeTruthy();
    expect(app.getPathname()).toBe('/exam-picker');
  });
});

describe('exam picker (S16)', () => {
  it('lists the exams of the field config with their names, body and facts', async () => {
    await renderApp();
    expect(await screen.findByText('Fake Exam · Fake Exam for Testing')).toBeTruthy();
    expect(screen.getByText('Fake Two · Second Fake Exam')).toBeTruthy();
    expect(screen.getByText('Fake Exam Board')).toBeTruthy();
    expect(screen.getByText('Second Fake Board')).toBeTruthy();
    expect(screen.getAllByText('20 questions')).toHaveLength(2);
    expect(screen.getByText('30 min')).toBeTruthy();
    expect(screen.getByText('45 min')).toBeTruthy();
    expect(screen.getAllByText('2 domains')).toHaveLength(2);
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(screen.queryByText(/coming soon/i)).toBeNull();
    expect(screen.queryByText(/notify me/i)).toBeNull();
    expect(screen.queryByText(/step 1 of 2/i)).toBeNull();
  });

  it('needs a selection; Continue saves the chosen exam and opens the tabs', async () => {
    const app = await renderApp();
    const continueButton = await screen.findByRole('button', { name: p.continue });
    expect(continueButton.props.accessibilityState).toMatchObject({ disabled: true });

    await fireEvent.press(screen.getByTestId('exam-card-fake2'));
    expect(screen.getByTestId('exam-card-fake2').props.accessibilityState).toMatchObject({
      checked: true,
    });
    expect(screen.getByText(p.selected)).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: p.continue }));
    expect(await screen.findByTestId('tab-home')).toBeTruthy();
    expect(app.getPathname()).toBe('/home');
    await waitFor(() => expect(screen.getByText('Fake Two')).toBeTruthy());
  });

  it('rejects a past date and accepts today, near midnight, by the local calendar', async () => {
    const clock = testClock(localTime(2026, 12, 15, 23, 59, 30));
    await renderApp({ clock: clock.read });
    await fireEvent.press(await screen.findByTestId('exam-card-fake'));

    await fireEvent.press(screen.getByTestId('picker-date-open'));
    await chooseDate('picker-date', new Date(2026, 11, 14, 23, 59));
    expect(screen.getByTestId('picker-date-error')).toHaveTextContent(p.pastDate);
    expect(screen.queryByTestId('picker-days-away')).toBeNull();

    await fireEvent.press(screen.getByTestId('picker-date-open'));
    await chooseDate('picker-date', day(2026, 12, 15));
    expect(screen.queryByTestId('picker-date-error')).toBeNull();
    expect(screen.getByTestId('picker-days-away')).toHaveTextContent(
      "Your exam is today. We'll set a daily study goal for you.",
    );

    // Thirty-one seconds later it is the 16th: the 15th is now in the past.
    clock.set(localTime(2026, 12, 16, 0, 0, 1));
    await fireEvent.press(screen.getByTestId('picker-date-open'));
    await chooseDate('picker-date', day(2026, 12, 15));
    expect(screen.getByTestId('picker-date-error')).toHaveTextContent(p.pastDate);
  });

  it('shows "N days away" and saves the date with the exam', async () => {
    const clock = testClock(localTime(2026, 12, 15, 9));
    const app = await renderApp({ clock: clock.read });
    await fireEvent.press(await screen.findByTestId('exam-card-fake'));

    await fireEvent.press(screen.getByTestId('picker-date-open'));
    await chooseDate('picker-date', day(2026, 12, 16));
    expect(screen.getByTestId('picker-days-away')).toHaveTextContent(
      "1 day away. We'll set a daily study goal for you.",
    );

    await fireEvent.press(screen.getByTestId('picker-date-open'));
    await dismissDatePicker('picker-date');
    expect(screen.getByTestId('picker-days-away')).toHaveTextContent(
      "1 day away. We'll set a daily study goal for you.",
    );

    await fireEvent.press(screen.getByTestId('picker-date-open'));
    await chooseDate('picker-date', day(2027, 1, 7));
    expect(screen.getByTestId('picker-days-away')).toHaveTextContent(
      "23 days away. We'll set a daily study goal for you.",
    );

    await fireEvent.press(screen.getByRole('button', { name: p.continue }));
    expect((await screen.findByTestId('home-countdown')).props.accessibilityLabel).toBe(
      '23 days to your exam',
    );
    expect(app.getPathname()).toBe('/home');
  });

  it('clears a chosen date', async () => {
    await renderApp();
    await fireEvent.press(await screen.findByTestId('exam-card-fake'));
    await fireEvent.press(screen.getByTestId('picker-date-open'));
    await chooseDate('picker-date', day(2027, 1, 7));
    await fireEvent.press(screen.getByTestId('picker-date-clear'));
    expect(screen.queryByTestId('picker-days-away')).toBeNull();
    expect(screen.getByText(p.chooseDate)).toBeTruthy();
  });
});

describe('changing the exam', () => {
  it('from Settings: pre-selects the current exam and returns to Settings', async () => {
    const app = await renderApp({ seed: { examId: 'fake', examDate: '2027-01-07' } });
    await fireEvent.press(await screen.findByTestId('home-settings'));
    expect(await screen.findByTestId('settings')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('settings-current-exam'));

    expect(await screen.findByTestId('exam-picker-change')).toBeTruthy();
    expect(screen.getByTestId('exam-card-fake').props.accessibilityState).toMatchObject({
      checked: true,
    });
    expect(screen.getByText('January 7, 2027')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('exam-card-fake2'));
    await fireEvent.press(screen.getByRole('button', { name: p.continue }));
    expect(await screen.findByTestId('settings')).toBeTruthy();
    expect(app.getPathname()).toBe('/settings');
    await waitFor(() => expect(screen.getByText('Second Fake Exam')).toBeTruthy());
  });

  it('from the Home exam pill: returns to Home; Back leaves without saving', async () => {
    const app = await renderApp({ seed: { examId: 'fake' } });
    const pill = await screen.findByRole('button', {
      name: 'Current exam: Fake Exam. Change exam',
    });
    await fireEvent.press(pill);
    expect(await screen.findByTestId('exam-picker-change')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('exam-card-fake2'));
    await fireEvent.press(screen.getByRole('button', { name: p.back }));
    expect(await screen.findByTestId('tab-home')).toBeTruthy();
    expect(app.getPathname()).toBe('/home');
    expect(
      screen.getByRole('button', { name: 'Current exam: Fake Exam. Change exam' }),
    ).toBeTruthy();

    await fireEvent.press(screen.getByTestId('home-exam-pill'));
    await fireEvent.press(await screen.findByTestId('exam-card-fake2'));
    await fireEvent.press(screen.getByRole('button', { name: p.continue }));
    expect(
      await screen.findByRole('button', { name: 'Current exam: Fake Two. Change exam' }),
    ).toBeTruthy();
    expect(app.getPathname()).toBe('/home');
  });
});

describe('no step counter (owner decision, PROMPT 014)', () => {
  it('shows no "Step N of M" counter or step bar, and Continue goes straight to Home', async () => {
    const app = await renderApp();
    expect(await screen.findByText(p.title)).toBeTruthy();
    expect(screen.queryByText(/step\s*\d+\s*of\s*\d+/i)).toBeNull();
    expect(screen.queryAllByRole('progressbar')).toEqual([]);
    // No picker text mentions steps at all.
    const values: readonly unknown[] = Object.values(p);
    const texts = values.filter((value): value is string => typeof value === 'string');
    expect(texts.filter((text) => /\bstep\b/i.test(text))).toEqual([]);

    await fireEvent.press(screen.getByTestId('exam-card-fake'));
    await fireEvent.press(screen.getByRole('button', { name: p.continue }));
    expect(await screen.findByTestId('tab-home')).toBeTruthy();
    expect(app.getPathname()).toBe('/home');
    // Home is the first screen after the picker: going back does not return to a second step.
    expect(screen.queryByText(p.title)).toBeNull();
  });
});
