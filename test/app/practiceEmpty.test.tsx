import { describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import { appStrings } from '@/strings';

import { ptceDevContent, testClock } from '../helpers/appServices';
import { renderApp } from './renderApp';
import { PTCE_FORM, seedingService, seedSimulation } from './resultsFlow';

/* PROMPT 016, step 1: the Practice empty state names the simulation in progress (D46). */

jest.useFakeTimers();

const p = appStrings.practice;
const SCORED = PTCE_FORM.items.filter((item) => !item.isPretest).length;

async function appWithSimulation(plan: Parameters<typeof seedSimulation>[2]) {
  const clock = testClock();
  const app = await renderApp({
    field: 'pharmacy',
    seed: { examId: 'ptce' },
    devContent: ptceDevContent,
    preloadDevContent: true,
    initialUrl: '/exams',
    clock: clock.read,
  });
  expect(await screen.findByTestId('tab-exams')).toBeTruthy();
  const id = seedSimulation(seedingService(app.db, clock), clock, plan);
  return { app, id };
}

describe('Practice while Simulation 1 is in progress', () => {
  it('the tab says to finish or end Simulation 1, and the button opens it', async () => {
    const { app, id } = await appWithSimulation({ correct: 0, inProgress: true });
    await act(() => router.push('/practice'));
    expect(await screen.findByTestId('practice-in-simulation')).toBeTruthy();
    expect(screen.getByTestId('practice-in-simulation-message').props.children).toBe(
      'Finish or end Simulation 1 to practise these questions.',
    );
    expect(screen.queryByTestId('practice-quick-drill')).toBeNull();
    expect(screen.queryByText(p.emptyTitle)).toBeNull();
    await fireEvent.press(screen.getByTestId('practice-in-simulation-open'));
    await waitFor(() => expect(app.getPathname()).toBe(`/exam/${id}`));
  });

  it('a domain with no questions left because of it says the same', async () => {
    await appWithSimulation({ correct: 0, inProgress: true });
    await act(() => router.push('/practice/topic/medications'));
    expect(await screen.findByTestId('practice-topic-in-simulation')).toBeTruthy();
    expect(screen.getByTestId('practice-topic-in-simulation-message').props.children).toBe(
      p.inSimulation(1),
    );
    expect(screen.queryByTestId('practice-topic-all')).toBeNull();
  });

  it('a set started anyway says the same instead of "No questions to practise here"', async () => {
    const { app, id } = await appWithSimulation({ correct: 0, inProgress: true });
    await act(() => router.push('/practice/session?kind=mixed&size=10&source=practice'));
    expect(await screen.findByTestId('practice-session-in-simulation')).toBeTruthy();
    expect(screen.queryByText(p.emptyTitle)).toBeNull();
    await fireEvent.press(screen.getByTestId('practice-session-in-simulation-open'));
    await waitFor(() => expect(app.getPathname()).toBe(`/exam/${id}`));
  });
});

describe('Practice with nothing excluded', () => {
  it('keeps "No questions to practise here" for a set that is empty for another reason', async () => {
    // Every question right and submitted: no simulation in progress, nothing to retake.
    const { id } = await appWithSimulation({ correct: SCORED });
    await act(() => router.push('/practice'));
    expect(await screen.findByTestId('practice-quick-drill')).toBeTruthy();
    expect(screen.queryByTestId('practice-in-simulation')).toBeNull();
    await act(() => router.push(`/practice/session?kind=retake&id=${id}&size=10&source=retake`));
    expect(await screen.findByTestId('practice-session-empty')).toBeTruthy();
    expect(screen.getByText(p.emptyTitle)).toBeTruthy();
    expect(screen.queryByTestId('practice-session-in-simulation')).toBeNull();
  });
});
