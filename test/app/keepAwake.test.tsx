import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import { EXAM_KEEP_AWAKE_TAG } from '@/screens/exam/useExamKeepAwake';
import { resetFiveMinuteBanner } from '@/screens/exam/fiveMinuteBanner';

import { rows } from '../data/testDb';
import { testClock } from '../helpers/appServices';
import { keepAwakeActive, keepAwakeHistory, resetKeepAwake } from '../helpers/keepAwake';
import { captureHardwareBack, pressBack, tick } from './examHelpers';
import { examsRow, openExams } from './examsFlow';

/*
 * D44: the screen is kept awake only while the exam screen shows an attempt in progress. The
 * expo-keep-awake module is mocked (__mocks__/expo-keep-awake.ts) and records every call.
 */

jest.useFakeTimers();
captureHardwareBack();
beforeEach(() => {
  resetFiveMinuteBanner();
  resetKeepAwake();
});

const EXAM_PATH = /^\/exam\/([0-9a-f-]{36})$/;
const ON = [EXAM_KEEP_AWAKE_TAG];

type App = Awaited<ReturnType<typeof openExams>>;

async function startExam(app: App) {
  await fireEvent.press(examsRow(1));
  await fireEvent.press(await screen.findByTestId('intro-start'));
  await waitFor(() => expect(app.getPathname()).toMatch(EXAM_PATH));
  expect(await screen.findByTestId('exam-question')).toBeTruthy();
  return EXAM_PATH.exec(app.getPathname())![1]!;
}

async function setup() {
  const clock = testClock();
  const app = await openExams({ devContent: true, clock: clock.read });
  // Nothing before the exam screen keeps the screen awake: Exams and the Intro included.
  expect(keepAwakeHistory()).toEqual([]);
  const id = await startExam(app);
  return { app, clock, id };
}

const endsAt = (app: App, id: string) =>
  (
    JSON.parse(
      String(
        rows(app.raw, 'SELECT session_json FROM attempts WHERE id = ?', [id])[0]!.session_json,
      ),
    ) as { endsAt: number }
  ).endsAt;

describe('keep-awake during a simulation (D44)', () => {
  it('is on while the exam screen shows an attempt in progress, and in the review grid', async () => {
    await setup();
    expect(keepAwakeActive()).toEqual(ON);
    await fireEvent.press(screen.getByTestId('exam-option-1'));
    await fireEvent.press(screen.getByTestId('exam-review'));
    expect(screen.getByTestId('review-grid')).toBeTruthy();
    expect(keepAwakeActive()).toEqual(ON);
    // Activated once for the whole attempt, not on every answer or mode change.
    expect(keepAwakeHistory()).toEqual([`activate:${EXAM_KEEP_AWAKE_TAG}`]);
  });

  it('is released after Leave, and Exams does not keep the screen on', async () => {
    const { app } = await setup();
    expect(await pressBack()).toBe(true);
    await fireEvent.press(await screen.findByTestId('exam-leave-dialog-action'));
    await waitFor(() => expect(app.getPathname()).toBe('/exams'));
    expect(keepAwakeActive()).toEqual([]);
    expect(keepAwakeHistory().at(-1)).toBe(`deactivate:${EXAM_KEEP_AWAKE_TAG}`);
  });

  it('is released after submit, and the results screen does not keep the screen on', async () => {
    const { app, id } = await setup();
    await fireEvent.press(screen.getByTestId('exam-review'));
    await fireEvent.press(screen.getByTestId('grid-submit'));
    await fireEvent.press(screen.getByTestId('exam-submit-dialog-action'));
    await waitFor(() => expect(app.getPathname()).toBe(`/results/${id}`));
    expect(await screen.findByTestId('results-content')).toBeTruthy();
    expect(keepAwakeActive()).toEqual([]);
  });

  it('is released when time runs out (auto-submit)', async () => {
    const { app, id, clock } = await setup();
    clock.set(endsAt(app, id));
    await tick();
    await waitFor(() => expect(app.getPathname()).toBe(`/results/${id}`));
    expect(await screen.findByTestId('results-time-ran-out')).toBeTruthy();
    expect(keepAwakeActive()).toEqual([]);
  });

  it('is released when the exam screen unmounts', async () => {
    const { app } = await setup();
    expect(keepAwakeActive()).toEqual(ON);
    await app.unmount();
    expect(keepAwakeActive()).toEqual([]);
  });

  it('is never on for any other screen: Home, Exams, Intro, results, review, subtopics, Settings', async () => {
    const { app, id } = await setup();
    await fireEvent.press(screen.getByTestId('exam-review'));
    await fireEvent.press(screen.getByTestId('grid-submit'));
    await fireEvent.press(screen.getByTestId('exam-submit-dialog-action'));
    await waitFor(() => expect(app.getPathname()).toBe(`/results/${id}`));
    resetKeepAwake();

    const visit = async (path: string, testID: string) => {
      await act(() => router.push(path));
      expect(await screen.findByTestId(testID)).toBeTruthy();
      expect(keepAwakeActive()).toEqual([]);
    };
    await visit(`/review/${id}`, 'review-list');
    await visit(`/subtopics/${id}`, 'subtopics-list');
    await visit('/simulation/1', 'intro-start');
    await visit('/settings', 'settings');
    await visit('/home', 'home-content');
    await visit('/exams', 'tab-exams');
    expect(keepAwakeHistory()).toEqual([]);
  });
});
