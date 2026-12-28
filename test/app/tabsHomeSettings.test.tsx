import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import { countdownText } from '@/screens/HomeScreen';
import { appStrings, devStrings } from '@/strings';

import { createAppData } from '@/data/appData';
import { freeFormsOnlyPolicy } from '@/data/services/accessPolicy';

import { getExamConfig, sequentialUuids } from '../data/fixtures';
import { createTestDatabase, rows } from '../data/testDb';
import { fakeDevContent, localTime, testClock } from '../helpers/appServices';
import { chooseDate } from './datePickerMock';
import { renderApp } from './renderApp';

jest.mock('@react-native-community/datetimepicker', () => {
  // The native picker cannot run in Jest: a View that keeps its props, so tests can "choose".
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { __esModule: true, default: (props: object) => createElement(View, props) };
});

const globals = globalThis as unknown as { __DEV__: boolean };
const originalDev = globals.__DEV__;
afterEach(() => {
  globals.__DEV__ = originalDev;
});

const st = appStrings.settings;
const TABS = ['home', 'exams', 'practice', 'flashcards', 'progress'] as const;

describe('tabs', () => {
  it('shows five tabs with accessible labels, each opening its screen', async () => {
    await renderApp({ seed: { examId: 'fake' } });
    expect(await screen.findByTestId('tab-home')).toBeTruthy();
    for (const tab of TABS) {
      const button = screen.getByTestId(`tab-button-${tab}`);
      expect(button.props.accessibilityLabel).toBe(appStrings.tabs[tab]);
      expect(screen.getByText(appStrings.tabs[tab])).toBeTruthy();
    }
    // Exams (PROMPT 011), Practice (PROMPT 015), Flashcards (PROMPT 016) and Progress (PROMPT 017)
    // are built.
    await fireEvent.press(screen.getByTestId('tab-button-exams'));
    expect(await screen.findByText(appStrings.exams.title)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('tab-button-practice'));
    expect(await screen.findByText(appStrings.practice.title)).toBeTruthy();
    expect(screen.queryByText('Practice by topic will appear here')).toBeNull();
    await fireEvent.press(screen.getByTestId('tab-button-flashcards'));
    // The fake exam has no flashcards: the built tab shows its empty state.
    expect(await screen.findByTestId('flashcards-empty')).toBeTruthy();
    expect(screen.queryByText(appStrings.placeholders.flashcards)).toBeNull();
    await fireEvent.press(screen.getByTestId('tab-button-progress'));
    expect(await screen.findByTestId('progress-content')).toBeTruthy();
    expect(screen.queryByText(appStrings.placeholders.progress)).toBeNull();
    expect(screen.queryByText('ExamTwin')).toBeNull();
  });
});

describe('Home countdown pill (D32)', () => {
  const now = localTime(2026, 12, 15, 10);

  it('follows the countdown rules', () => {
    expect(countdownText(null, now)).toBeNull();
    expect(countdownText('2026-12-15', now)).toBe('Exam today');
    expect(countdownText('2026-12-16', now)).toBe('1 day to your exam');
    expect(countdownText('2027-01-07', now)).toBe('23 days to your exam');
    expect(countdownText('2026-12-14', now)).toBeNull();
    expect(countdownText('not-a-date', now)).toBeNull();
  });

  it('is hidden on Home without an exam date', async () => {
    await renderApp({ seed: { examId: 'fake' } });
    expect(await screen.findByTestId('tab-home')).toBeTruthy();
    expect(screen.queryByTestId('home-countdown')).toBeNull();
    expect(screen.getByRole('button', { name: appStrings.home.settings })).toBeTruthy();
  });

  it('changes across local midnight and hides once the date has passed', async () => {
    const clock = testClock(localTime(2026, 12, 15, 23, 59, 59));
    await renderApp({ clock: clock.read, seed: { examId: 'fake', examDate: '2026-12-16' } });
    const label = () => screen.getByTestId('home-countdown').props.accessibilityLabel;
    expect(await screen.findByTestId('home-countdown')).toBeTruthy();
    expect(label()).toBe('1 day to your exam');

    // Leave Home and come back after midnight: Home reads the clock again on focus.
    clock.set(localTime(2026, 12, 16, 0, 0, 0));
    await fireEvent.press(screen.getByTestId('tab-button-exams'));
    await fireEvent.press(screen.getByTestId('tab-button-home'));
    await waitFor(() => expect(label()).toBe('Exam today'));

    clock.set(localTime(2026, 12, 17, 0, 0, 0));
    await fireEvent.press(screen.getByTestId('tab-button-exams'));
    await fireEvent.press(screen.getByTestId('tab-button-home'));
    await waitFor(() => expect(screen.queryByTestId('home-countdown')).toBeNull());
  });
});

describe('Home countdown refresh on returning to the foreground (PROMPT 011)', () => {
  type Listener = (state: AppStateStatus) => void;

  /** Captures the AppState listeners the app registers, so the test can "foreground" the app. */
  function mockAppState() {
    const listeners = new Set<Listener>();
    const spy = jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_type: string, listener: Listener) => {
        listeners.add(listener);
        return { remove: () => listeners.delete(listener) } as ReturnType<
          typeof AppState.addEventListener
        >;
      });
    const emit = async (state: AppStateStatus) => {
      await act(async () => {
        for (const listener of [...listeners]) listener(state);
      });
    };
    return { spy, listeners, emit };
  }

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('recomputes when the app becomes active, across midnight, without leaving Home', async () => {
    const appState = mockAppState();
    const clock = testClock(localTime(2026, 12, 15, 23, 59, 59));
    await renderApp({ clock: clock.read, seed: { examId: 'fake', examDate: '2026-12-16' } });
    const label = () => screen.getByTestId('home-countdown').props.accessibilityLabel;
    expect(await screen.findByTestId('home-countdown')).toBeTruthy();
    expect(label()).toBe('1 day to your exam');
    expect(appState.listeners.size).toBeGreaterThan(0);

    // The phone sleeps past midnight with the app in the background, then the user returns.
    await appState.emit('background');
    clock.set(localTime(2026, 12, 16, 0, 0, 1));
    expect(label()).toBe('1 day to your exam'); // nothing re-read while in the background
    await appState.emit('active');
    await waitFor(() => expect(label()).toBe('Exam today'));

    // The next midnight passes in the background too: the date has passed, so the pill hides.
    await appState.emit('background');
    clock.set(localTime(2026, 12, 17, 7, 30));
    await appState.emit('active');
    await waitFor(() => expect(screen.queryByTestId('home-countdown')).toBeNull());
  });

  it('ignores the app going to the background or inactive', async () => {
    const appState = mockAppState();
    const clock = testClock(localTime(2026, 12, 15, 23, 59, 59));
    await renderApp({ clock: clock.read, seed: { examId: 'fake', examDate: '2026-12-16' } });
    expect(await screen.findByTestId('home-countdown')).toBeTruthy();
    clock.set(localTime(2026, 12, 16, 9, 0));
    await appState.emit('inactive');
    await appState.emit('background');
    expect(screen.getByTestId('home-countdown').props.accessibilityLabel).toBe(
      '1 day to your exam',
    );
  });
});

describe('Settings (S14, provisional)', () => {
  async function openSettings(options: Parameters<typeof renderApp>[0]) {
    const app = await renderApp(options);
    await fireEvent.press(await screen.findByTestId('home-settings'));
    expect(await screen.findByTestId('settings')).toBeTruthy();
    return app;
  }

  it('shows the current exam, its date, the app name and version, and the disclaimer', async () => {
    await openSettings({ seed: { examId: 'fake', examDate: '2027-01-07' } });
    expect(screen.getByText('Fake Exam')).toBeTruthy();
    expect(screen.getByText('Fake Exam for Testing')).toBeTruthy();
    expect(screen.getByText('January 7, 2027')).toBeTruthy();
    expect(screen.getByText('Test App')).toBeTruthy();
    expect(screen.getByText('9.8.7')).toBeTruthy();
    expect(screen.getByText('Test fixture only. Not a real exam.')).toBeTruthy();
    expect(screen.queryByText(/sign in|reminder|privacy|delete account/i)).toBeNull();
  });

  it('edits the date (rejecting a past one) and clears it', async () => {
    const clock = testClock(localTime(2026, 12, 15, 10));
    await openSettings({ clock: clock.read, seed: { examId: 'fake' } });
    expect(screen.getByText(st.noExamDate)).toBeTruthy();

    await fireEvent.press(screen.getByTestId('settings-date-open'));
    await chooseDate('settings-date', new Date(2026, 11, 1, 12));
    expect(screen.getByTestId('settings-date-error')).toHaveTextContent(appStrings.picker.pastDate);
    expect(screen.getByText(st.noExamDate)).toBeTruthy();

    await fireEvent.press(screen.getByTestId('settings-date-open'));
    await chooseDate('settings-date', new Date(2027, 1, 20, 12));
    expect(await screen.findByText('February 20, 2027')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: st.clearExamDate }));
    expect(await screen.findByText(st.noExamDate)).toBeTruthy();

    // Saved: Home shows no countdown after the date was cleared.
    await fireEvent.press(screen.getByTestId('settings-back'));
    expect(await screen.findByTestId('tab-home')).toBeTruthy();
    expect(screen.queryByTestId('home-countdown')).toBeNull();
  });

  it('shows the Developer section in development builds; its links open Diagnostics', async () => {
    const app = await openSettings({ seed: { examId: 'fake' }, isDev: true });
    expect(screen.getByTestId('settings-developer')).toBeTruthy();
    expect(screen.getByRole('button', { name: st.diagnostics })).toBeTruthy();
    expect(screen.getByRole('button', { name: st.componentGallery })).toBeTruthy();
    expect(screen.getByRole('button', { name: st.resetLocalData })).toBeTruthy();

    await fireEvent.press(screen.getByTestId('settings-diagnostics'));
    expect(await screen.findByText(devStrings.diagnosticsTitle)).toBeTruthy();
    expect(app.getPathname()).toBe('/dev/diagnostics');
  });

  it('opens the Component gallery from the Developer section', async () => {
    const app = await openSettings({ seed: { examId: 'fake' }, isDev: true });
    await fireEvent.press(screen.getByTestId('settings-gallery'));
    expect(await screen.findByText(devStrings.gallery.title)).toBeTruthy();
    expect(app.getPathname()).toBe('/dev/components');
  });

  it('hides the Developer section and Reset when __DEV__ is false', async () => {
    globals.__DEV__ = false;
    await openSettings({ seed: { examId: 'fake' }, isDev: false });
    expect(screen.queryByTestId('settings-developer')).toBeNull();
    expect(screen.queryByText(st.resetLocalData)).toBeNull();
    expect(screen.queryByText(st.diagnostics)).toBeNull();
  });

  it('hides Reset when the build is not a development build, even if __DEV__ were true', async () => {
    await openSettings({ seed: { examId: 'fake' }, isDev: false });
    expect(screen.queryByText(st.resetLocalData)).toBeNull();
  });

  it('asks before Reset; Cancel keeps everything', async () => {
    const app = await openSettings({ seed: { examId: 'fake' } });
    await fireEvent.press(screen.getByTestId('settings-reset'));
    expect(screen.getByTestId('reset-confirmation')).toBeTruthy();
    expect(screen.getByText(st.resetTitle)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: st.resetCancel }));
    expect(screen.queryByTestId('reset-confirmation')).toBeNull();
    expect(app.deleteData).not.toHaveBeenCalled();
  });

  it('Reset deletes local data and restarts at first-run routing', async () => {
    const app = await openSettings({ seed: { examId: 'fake', examDate: '2027-01-07' } });
    await fireEvent.press(screen.getByTestId('settings-reset'));
    await fireEvent.press(screen.getByRole('button', { name: st.resetConfirm }));
    expect(await screen.findByText(appStrings.picker.title)).toBeTruthy();
    expect(app.deleteData).toHaveBeenCalledTimes(1);
    expect(app.getPathname()).toBe('/exam-picker');
    expect(screen.getByTestId('exam-picker-first-run')).toBeTruthy();
    expect(screen.queryByTestId('exam-picker-back')).toBeNull();
  });
});

describe('Settings > Developer: development content (PROMPT 011, D33)', () => {
  async function openSettings(options: Parameters<typeof renderApp>[0]) {
    const app = await renderApp(options);
    await fireEvent.press(await screen.findByTestId('home-settings'));
    expect(await screen.findByTestId('settings')).toBeTruthy();
    return app;
  }
  const result = () => screen.getByTestId('settings-dev-result');

  it('loads the bundled development content and says how much', async () => {
    await openSettings({ seed: { examId: 'fake' }, devContent: fakeDevContent() });
    await fireEvent.press(screen.getByRole('button', { name: st.loadDevContent }));
    expect(result().props.children).toBe('Loaded 20 questions, 1 form and 0 flashcards');
    // Loading again gives the same result (no duplicates).
    await fireEvent.press(screen.getByRole('button', { name: st.loadDevContent }));
    expect(result().props.children).toBe('Loaded 20 questions, 1 form and 0 flashcards');
  });

  it('explains how to enable it when this build only has the stub (the default in Jest)', async () => {
    await openSettings({ seed: { examId: 'fake' } });
    await fireEvent.press(screen.getByRole('button', { name: st.loadDevContent }));
    expect(result().props.children).toBe(st.devContentErrors.not_bundled);
    expect(result().props.accessibilityRole).toBe('alert');
  });

  it('shows the validation error and loads nothing when the content is invalid', async () => {
    const content = fakeDevContent();
    const broken = { fake: { ...content.fake, forms: [{ ...content.fake.forms[0]!, items: [] }] } };
    const app = await openSettings({ seed: { examId: 'fake' }, devContent: broken });
    await fireEvent.press(screen.getByRole('button', { name: st.loadDevContent }));
    expect(result().props.children).toBe(st.devContentErrors.invalid_content);
    expect(rows(app.raw, 'SELECT COUNT(*) AS n FROM questions')).toEqual([{ n: 0 }]);
  });

  it('refuses content that changes the form of a simulation in progress, and says why (PROMPT 026)', async () => {
    const database = await createTestDatabase();
    const content = fakeDevContent();
    const clock = testClock().read;
    const before = createAppData(database.db, {
      clock,
      newId: sequentialUuids(90),
      getExamConfig,
      accessPolicy: freeFormsOnlyPolicy,
      isDev: true,
      devContentBundle: content,
    });
    before.devContent!.load();
    expect(before.sessions.startSimulation('fake', 1).ok).toBe(true);
    // The next content swaps two questions of that form.
    const form = content.fake.forms[0]!;
    const [first, second, ...rest] = form.items;
    const swapped = [
      { ...first!, questionId: second!.questionId },
      { ...second!, questionId: first!.questionId },
      ...rest,
    ];
    content.fake.forms = [{ ...form, items: swapped }];
    const itemsBefore = rows(database.raw, 'SELECT * FROM exam_form_items ORDER BY position');

    await openSettings({ seed: { examId: 'fake' }, devContent: content, database });
    await fireEvent.press(screen.getByRole('button', { name: st.loadDevContent }));
    expect(result().props.children).toBe(st.devContentErrors.simulation_in_progress);
    expect(result().props.accessibilityRole).toBe('alert');
    expect(rows(database.raw, 'SELECT * FROM exam_form_items ORDER BY position')).toEqual(
      itemsBefore,
    );
  });

  it('asks before removing; Cancel keeps the content, Remove deletes it', async () => {
    await openSettings({ seed: { examId: 'fake' }, devContent: fakeDevContent() });
    await fireEvent.press(screen.getByRole('button', { name: st.loadDevContent }));

    await fireEvent.press(screen.getByTestId('settings-remove-dev'));
    expect(screen.getByTestId('remove-dev-confirmation')).toBeTruthy();
    expect(screen.getByText(st.removeDevTitle)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: st.removeDevCancel }));
    expect(screen.queryByTestId('remove-dev-confirmation')).toBeNull();

    await fireEvent.press(screen.getByTestId('settings-remove-dev'));
    await fireEvent.press(screen.getByTestId('remove-dev-confirm'));
    expect(screen.queryByTestId('remove-dev-confirmation')).toBeNull();
    expect(result().props.children).toBe('Removed 20 questions, 1 form and 0 attempts');
  });

  it('is not offered outside development builds', async () => {
    globals.__DEV__ = false;
    await openSettings({ seed: { examId: 'fake' }, isDev: false, devContent: fakeDevContent() });
    expect(screen.queryByText(st.loadDevContent)).toBeNull();
    expect(screen.queryByText(st.removeDevContent)).toBeNull();
  });

  it('is not offered when the service is missing, even with __DEV__ true', async () => {
    await openSettings({ seed: { examId: 'fake' }, isDev: false, devContent: fakeDevContent() });
    expect(screen.queryByText(st.loadDevContent)).toBeNull();
  });
});
