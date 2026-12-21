import { describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import type { AccessPolicy } from '@/data/services/accessPolicy';
import { appStrings } from '@/strings';

import { fakeBank } from '../data/fixtures';
import { rows } from '../data/testDb';
import { testClock } from '../helpers/appServices';
import { renderApp } from './renderApp';

// Resume opens the question screen, whose timer ticks every second (PROMPT 012).
jest.useFakeTimers();

const s = appStrings.intro;
const UUID = /^\/exam\/([0-9a-f-]{36})$/;
const allowAll: AccessPolicy = {
  canStartForm: () => ({ allowed: true }),
  canAccessSimulation: () => ({ allowed: true }),
};

/** The fake exam with both of its forms installed as development content, all open. */
function twoForms() {
  const bank = fakeBank();
  return {
    fake: {
      questions: bank.questions.map((q) => ({ ...q, status: 'draft', reviewed_by: '' })),
      forms: bank.forms.slice(0, 2),
    },
  };
}

type App = Awaited<ReturnType<typeof renderApp>>;
const statuses = (app: App) =>
  rows(app.raw, 'SELECT id, status FROM attempts ORDER BY started_at, id') as {
    id: string;
    status: string;
  }[];
const inProgress = (app: App) =>
  statuses(app)
    .filter((row) => row.status === 'in_progress')
    .map((row) => row.id);

async function openIntro(n: number) {
  await act(() => router.push(`/simulation/${n}`));
  expect(await screen.findByTestId('intro')).toBeTruthy();
}

/** Starts Simulation 1, then opens the Intro of Simulation 2. Returns 1's attempt id. */
async function simulationOneRunning(options: { readonly clock?: () => number } = {}) {
  const app = await renderApp({
    seed: { examId: 'fake' },
    devContent: twoForms(),
    preloadDevContent: true,
    accessPolicy: allowAll,
    initialUrl: '/exams',
    ...options,
  });
  expect(await screen.findByTestId('tab-exams')).toBeTruthy();
  await openIntro(1);
  await fireEvent.press(screen.getByTestId('intro-start'));
  await waitFor(() => expect(app.getPathname()).toMatch(UUID));
  const first = UUID.exec(app.getPathname())![1]!;
  await act(() => router.dismissTo('/exams'));
  await openIntro(2);
  return { app, first };
}

describe('one simulation at a time on the Intro (D35)', () => {
  it('offers Resume Simulation 1, End and start, and Cancel instead of Start', async () => {
    await simulationOneRunning();
    expect(screen.getByTestId('intro-other-in-progress')).toBeTruthy();
    expect(screen.getByText(s.otherInProgress(1))).toBeTruthy();
    expect(screen.getByRole('button', { name: s.resumeOther(1) })).toBeTruthy();
    expect(screen.getByRole('button', { name: s.endAndStart(1, 2) })).toBeTruthy();
    expect(screen.getByRole('button', { name: s.cancel })).toBeTruthy();
    expect(screen.queryByTestId('intro-start')).toBeNull();
  });

  it('Resume opens Simulation 1, leaving exactly one in-progress attempt', async () => {
    const { app, first } = await simulationOneRunning();
    await fireEvent.press(screen.getByTestId('intro-resume-other'));
    await waitFor(() => expect(app.getPathname()).toBe(`/exam/${first}`));
    expect(inProgress(app)).toEqual([first]);
    expect(statuses(app)).toHaveLength(1);
  });

  it('End and start asks again; Keep changes nothing', async () => {
    const { app, first } = await simulationOneRunning();
    await fireEvent.press(screen.getByTestId('intro-end-and-start'));
    expect(screen.getByTestId('intro-end-confirmation')).toBeTruthy();
    expect(screen.getByText(s.endMessage(1, 2))).toBeTruthy();
    await fireEvent.press(screen.getByTestId('intro-end-keep'));
    expect(screen.getByTestId('intro-other-in-progress')).toBeTruthy();
    expect(inProgress(app)).toEqual([first]);
  });

  it('End and start abandons Simulation 1 and starts 2: one in-progress attempt, 1 unscored', async () => {
    const { app, first } = await simulationOneRunning();
    await fireEvent.press(screen.getByTestId('intro-end-and-start'));
    await fireEvent.press(screen.getByTestId('intro-end-confirm'));
    await waitFor(() => expect(app.getPathname()).toMatch(UUID));
    const second = UUID.exec(app.getPathname())![1]!;
    expect(second).not.toBe(first);
    expect(statuses(app)).toEqual([
      { id: first, status: 'abandoned' },
      { id: second, status: 'in_progress' },
    ]);
    expect(rows(app.raw, 'SELECT score_pct FROM attempts WHERE id = ?', [first])).toEqual([
      { score_pct: null },
    ]);

    // On Exams, 1 is not "completed" (abandoned attempts are excluded) and 2 is in progress.
    await act(() => router.dismissTo('/exams'));
    await waitFor(() =>
      expect(screen.getByTestId('exams-row-2').props.accessibilityLabel).toBe(
        'Simulation 2, in progress, 30 minutes left, 0 of 20 answered',
      ),
    );
    expect(screen.getByTestId('exams-row-1').props.accessibilityLabel).toBe(
      'Simulation 1, available',
    );
  });

  it('says that End and start could not be saved, and leaves Simulation 1 running (PROMPT 020.1)', async () => {
    const { app, first } = await simulationOneRunning();
    await fireEvent.press(screen.getByTestId('intro-end-and-start'));
    app.raw.run('PRAGMA query_only = ON');
    await fireEvent.press(screen.getByTestId('intro-end-confirm'));
    expect(screen.getByTestId('intro-message')).toHaveTextContent(s.startFailed);
    expect(statuses(app)).toEqual([{ id: first, status: 'in_progress' }]);
  });

  it('Cancel goes back and changes nothing', async () => {
    const { app, first } = await simulationOneRunning();
    const before = rows(app.raw, 'SELECT * FROM attempts');
    await fireEvent.press(screen.getByTestId('intro-cancel'));
    await waitFor(() => expect(app.getPathname()).toBe('/exams'));
    expect(rows(app.raw, 'SELECT * FROM attempts')).toEqual(before);
    expect(inProgress(app)).toEqual([first]);
  });

  it('submits an expired Simulation 1 and offers a plain Start for 2, without asking', async () => {
    const clock = testClock();
    const { app, first } = await simulationOneRunning({ clock: clock.read });
    // Time runs out while the Intro is in the background; it reads again on focus.
    clock.set(clock.read() + 24 * 60 * 60_000);
    await act(() => router.dismissTo('/exams'));
    await openIntro(2);
    expect(screen.queryByTestId('intro-other-in-progress')).toBeNull();
    await fireEvent.press(screen.getByTestId('intro-start'));
    await waitFor(() => expect(app.getPathname()).toMatch(UUID));
    const second = UUID.exec(app.getPathname())![1]!;
    expect(statuses(app)).toEqual([
      { id: first, status: 'expired_submitted' },
      { id: second, status: 'in_progress' },
    ]);
  });
});
