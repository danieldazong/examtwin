import { describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import { appStrings } from '@/strings';

import { rows } from '../data/testDb';
import { ptceDevContent, testClock } from '../helpers/appServices';
import { chooseDate } from './datePickerMock';
import { captureHardwareBack, tick } from './examHelpers';
import { renderApp } from './renderApp';

/*
 * PROMPT 020.1: no save may fail in silence. Every test makes the real database refuse writes while
 * reads keep working, exactly what the Diagnostics bug did on the phone, and looks for the message.
 *
 * Tested elsewhere: an exam answer and leaving (examScreen, examLeave), Submit (reviewGrid) and the
 * profile row on the server (account, backend/accountService).
 */

jest.mock('@react-native-community/datetimepicker', () => {
  // The native picker cannot run in Jest; datePickerMock drives this stand-in.
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { __esModule: true, default: (props: object) => createElement(View, props) };
});

jest.useFakeTimers();
captureHardwareBack();

type App = Awaited<ReturnType<typeof renderApp>>;
const EXAM_PATH = /^\/exam\/([0-9a-f-]{36})$/;

const refuseWrites = (app: App) => app.raw.run('PRAGMA query_only = ON');
const allowWrites = (app: App) => app.raw.run('PRAGMA query_only = OFF');
const count = (app: App, table: string) =>
  Number(rows(app.raw, `SELECT COUNT(*) AS n FROM ${table}`)[0]!.n);
const press = (testID: string) => fireEvent.press(screen.getByTestId(testID));

async function open(initialUrl: string, preloadDevContent = true) {
  const clock = testClock();
  const app = await renderApp({
    field: 'pharmacy',
    seed: { examId: 'ptce' },
    devContent: ptceDevContent,
    preloadDevContent,
    initialUrl,
    clock: clock.read,
  });
  return { app, clock };
}

describe('simulations', () => {
  async function startExam() {
    const opened = await open('/simulation/1');
    await fireEvent.press(await screen.findByTestId('intro-start'));
    await waitFor(() => expect(opened.app.getPathname()).toMatch(EXAM_PATH));
    expect(await screen.findByTestId('exam-question')).toBeTruthy();
    const id = EXAM_PATH.exec(opened.app.getPathname())![1]!;
    const session = JSON.parse(
      String(rows(opened.app.raw, 'SELECT session_json FROM attempts')[0]!.session_json),
    ) as { endsAt: number };
    return { ...opened, id, endsAt: session.endsAt };
  }

  it('says that a simulation could not be started, and starts it when asked again', async () => {
    const { app } = await open('/simulation/1');
    expect(await screen.findByTestId('intro-start')).toBeTruthy();
    refuseWrites(app);
    await press('intro-start');
    expect(screen.getByTestId('intro-message')).toHaveTextContent(appStrings.intro.startFailed);
    expect(count(app, 'attempts')).toBe(0);
    allowWrites(app);
    await press('intro-start');
    await waitFor(() => expect(app.getPathname()).toMatch(EXAM_PATH));
  });

  it('says so too when the database throws, instead of a button that never stops loading', async () => {
    const { app } = await open('/simulation/1');
    expect(await screen.findByTestId('intro-start')).toBeTruthy();
    app.raw.run('ALTER TABLE attempts RENAME TO hidden');
    await press('intro-start');
    expect(screen.getByTestId('intro-message')).toHaveTextContent(appStrings.intro.startFailed);
    app.raw.run('ALTER TABLE hidden RENAME TO attempts');
    await press('intro-start');
    await waitFor(() => expect(app.getPathname()).toMatch(EXAM_PATH));
  });

  it('says in the results that the last changes were lost when time ran out', async () => {
    const { app, clock, id, endsAt } = await startExam();
    refuseWrites(app);
    await press('exam-option-0');
    expect(screen.getByTestId('exam-save-failed')).toBeTruthy();
    allowWrites(app);
    clock.set(endsAt);
    await tick();
    await waitFor(() => expect(app.getPathname()).toBe(`/results/${id}`));
    expect(await screen.findByTestId('results-content')).toBeTruthy();
    const banner = screen.getByTestId('results-unsaved');
    expect(within(banner).getByText(appStrings.results.unsavedChanges)).toBeTruthy();
    // Nothing is blocked: the results and their buttons are there.
    expect(screen.getByTestId('results-score')).toBeTruthy();
  });

  it('says nothing in the results when every change was saved, or only the question changed', async () => {
    const { app, clock, id, endsAt } = await startExam();
    await press('exam-option-0');
    refuseWrites(app);
    await press('exam-next');
    allowWrites(app);
    clock.set(endsAt);
    await tick();
    await waitFor(() => expect(app.getPathname()).toBe(`/results/${id}`));
    expect(await screen.findByTestId('results-content')).toBeTruthy();
    expect(screen.queryByTestId('results-unsaved')).toBeNull();
  });
});

describe('practice', () => {
  it('says next to the Check button that an answer was not saved, and saves it on retry', async () => {
    const { app } = await open('/practice');
    await fireEvent.press(await screen.findByTestId('practice-start-mixed'));
    const question = await screen.findByTestId('practice-session-question');
    await press('practice-option-0');
    refuseWrites(app);
    await press('practice-check');
    expect(screen.getByTestId('practice-check-error')).toHaveTextContent(
      appStrings.practice.checkError,
    );
    // Outside the scrolling question, so a long one cannot hide it.
    expect(within(question).queryByTestId('practice-check-error')).toBeNull();
    expect(screen.queryByTestId('practice-result')).toBeNull();
    allowWrites(app);
    await press('practice-check');
    expect(screen.getByTestId('practice-result')).toBeTruthy();
    expect(screen.queryByTestId('practice-check-error')).toBeNull();
    expect(count(app, 'practice_answers')).toBe(1);
  });

  it('says that the Question of the Day answer was not saved', async () => {
    const { app } = await open('/home');
    expect(await screen.findByTestId('home-qotd')).toBeTruthy();
    refuseWrites(app);
    await press('home-qotd-option-0');
    expect(screen.getByTestId('home-qotd-error')).toBeTruthy();
    expect(screen.queryByTestId('home-qotd-result')).toBeNull();
    allowWrites(app);
    await press('home-qotd-option-0');
    expect(await screen.findByTestId('home-qotd-result')).toBeTruthy();
    expect(screen.queryByTestId('home-qotd-error')).toBeNull();
  });
});

describe('flashcards', () => {
  it('says next to the rating buttons that a rating was not saved, and keeps the card', async () => {
    const { app } = await open('/flashcards');
    await fireEvent.press(await screen.findByTestId('flashcards-deck-medications-study'));
    const card = await screen.findByTestId('flashcards-study');
    await press('flashcards-show-answer');
    refuseWrites(app);
    await press('flashcards-rate-good');
    expect(screen.getByTestId('flashcards-rate-error')).toHaveTextContent(
      appStrings.flashcards.rateError,
    );
    expect(within(card).queryByTestId('flashcards-rate-error')).toBeNull();
    expect(screen.getByTestId('flashcards-back')).toBeTruthy();
    allowWrites(app);
    await press('flashcards-rate-good');
    expect(screen.queryByTestId('flashcards-rate-error')).toBeNull();
    expect(count(app, 'flashcard_reviews')).toBe(1);
  });

  it('says that a card was not added, not removed in a session, and not removed in the list', async () => {
    const { app } = await open('/practice');
    await fireEvent.press(await screen.findByTestId('practice-start-mixed'));
    expect(await screen.findByTestId('practice-session-question')).toBeTruthy();
    await press('practice-option-0');
    await press('practice-check');
    refuseWrites(app);
    await press('practice-add-card-add');
    const error = appStrings.flashcards.addError;
    expect(screen.getByTestId('practice-add-card-message')).toHaveTextContent(error);
    expect(count(app, 'personal_cards')).toBe(0);
    allowWrites(app);
    await press('practice-add-card-add');
    expect(count(app, 'personal_cards')).toBe(1);
    refuseWrites(app);

    await press('practice-add-card-remove');
    expect(screen.getByTestId('practice-add-card-message')).toHaveTextContent(error);

    await act(() => router.push('/flashcards/study?deck=my-cards'));
    const session = await screen.findByTestId('flashcards-study');
    await press('flashcards-remove');
    await press('flashcards-remove-dialog-remove');
    expect(screen.getByTestId('flashcards-remove-error')).toHaveTextContent(error);
    expect(within(session).queryByTestId('flashcards-remove-error')).toBeNull();

    await act(() => router.push('/flashcards/my-cards'));
    const list = await screen.findByTestId('my-cards-list');
    await press('my-cards-item-0-remove');
    await press('my-cards-remove-dialog-remove');
    expect(screen.getByTestId('my-cards-error-message')).toHaveTextContent(error);
    expect(within(list).queryByTestId('my-cards-error-message')).toBeNull();
    expect(count(app, 'personal_cards')).toBe(1);
  });
});

describe('the exam and its date', () => {
  it('says that the choice was not saved in the exam picker, and stays there', async () => {
    const { app } = await open('/exam-picker?mode=change', false);
    expect(await screen.findByTestId('exam-picker-change')).toBeTruthy();
    refuseWrites(app);
    await press('exam-picker-continue');
    expect(screen.getByText(appStrings.picker.saveFailed)).toBeTruthy();
    expect(screen.getByTestId('exam-picker-change')).toBeTruthy();
  });

  it('says that the exam date was not saved in Settings', async () => {
    const { app } = await open('/settings', false);
    await fireEvent.press(await screen.findByTestId('settings-date-open'));
    refuseWrites(app);
    await chooseDate('settings-date', new Date(2027, 1, 20, 12));
    expect(await screen.findByText(appStrings.settings.saveFailed)).toBeTruthy();
    expect(screen.getByText(appStrings.settings.noExamDate)).toBeTruthy();
  });
});

describe('developer actions', () => {
  it('says that development content was not loaded, and not removed', async () => {
    const { app } = await open('/settings', false);
    expect(await screen.findByTestId('settings-load-dev')).toBeTruthy();
    const failed = appStrings.settings.devContentErrors.storage_error;
    refuseWrites(app);
    await press('settings-load-dev');
    expect(screen.getByTestId('settings-dev-result')).toHaveTextContent(failed);
    allowWrites(app);
    await press('settings-load-dev');
    const loaded = count(app, 'questions');
    expect(loaded).toBeGreaterThan(0);
    refuseWrites(app);
    await press('settings-remove-dev');
    await press('remove-dev-confirm');
    expect(screen.getByTestId('settings-dev-result')).toHaveTextContent(failed);
    expect(count(app, 'questions')).toBe(loaded);
  });

  it('says that the local data was not reset', async () => {
    const { app } = await open('/settings', false);
    app.deleteData.mockRejectedValueOnce(new Error('refused'));
    await fireEvent.press(await screen.findByTestId('settings-reset'));
    await press('reset-confirm');
    expect(await screen.findByText(appStrings.settings.resetFailed)).toBeTruthy();
  });
});
