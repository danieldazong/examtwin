import { describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import type { AccessPolicy } from '@/data/services/accessPolicy';
import { createExamSessionService } from '@/data/services/examSessionService';
import { appStrings } from '@/strings';

import { fakeBank } from '../data/fixtures';
import { rows } from '../data/testDb';
import { fakeExamConfig } from '../fixtures/fakeExam.config';
import { testClock } from '../helpers/appServices';
import { examsRow, openExams } from './examsFlow';
import { renderApp } from './renderApp';
import { seedingService, seedSimulation } from './resultsFlow';

/* The Exams tab with results (PROMPT 013, step 4): completed rows and the in-progress card. */

jest.useFakeTimers();

const s = appStrings.exams;
const MINUTE = 60_000;
const UUID = /^\/exam\/([0-9a-f-]{36})$/;
const allowAll: AccessPolicy = {
  canStartForm: () => ({ allowed: true }),
  canAccessSimulation: () => ({ allowed: true }),
};

/** Exams reads on focus: leave and come back after seeding. */
async function refocusExams() {
  await act(() => router.push('/paywall'));
  await act(() => router.dismissTo('/exams'));
  expect(await screen.findByTestId('exams-list')).toBeTruthy();
}

async function ptceWithAttempts() {
  const clock = testClock();
  const app = await openExams({ devContent: true, clock: clock.read });
  const service = seedingService(app.db, clock);
  const older = seedSimulation(service, clock, { correct: 30, minutes: 50 });
  const abandoned = seedSimulation(service, clock, { correct: 70, inProgress: true });
  expect(service.abandon(abandoned).ok).toBe(true);
  const latest = seedSimulation(service, clock, { correct: 61, minutes: 98 });
  await refocusExams();
  return { app, clock, service, older, latest };
}

describe('completed simulations on Exams (4a)', () => {
  it('show the latest score and readiness, its time used and the attempt count', async () => {
    await ptceWithAttempts();
    // 2 scored attempts; the abandoned one never counts.
    expect(examsRow(1).props.accessibilityLabel).toBe(
      'Simulation 1, completed, 76.3%, Ready, 98 of 110 minutes used, 2 attempts',
    );
    expect(screen.getByTestId('exams-row-1-details').props.children).toBe(
      'Ready · 98 of 110 min · 2 attempts',
    );
    expect(screen.getByText('76.3%')).toBeTruthy();
  });

  it('Review opens the latest results', async () => {
    const { app, latest } = await ptceWithAttempts();
    await fireEvent.press(screen.getByTestId('exams-review-1'));
    await waitFor(() => expect(app.getPathname()).toBe(`/results/${latest}`));
    expect(await screen.findByTestId('results-content')).toBeTruthy();
    expect(screen.getByTestId('results-score').props.children).toBe('76.3%');
  });

  it('Retake opens the Intro and starts a new attempt; previous attempts are kept', async () => {
    const { app, older, latest } = await ptceWithAttempts();
    await fireEvent.press(screen.getByTestId('exams-retake-1'));
    await waitFor(() => expect(app.getPathname()).toBe('/simulation/1'));
    await fireEvent.press(await screen.findByTestId('intro-start'));
    await waitFor(() => expect(app.getPathname()).toMatch(UUID));
    const fresh = UUID.exec(app.getPathname())![1]!;
    expect([older, latest]).not.toContain(fresh);
    const kept = rows(app.raw, 'SELECT id, status, result_json IS NOT NULL AS has FROM attempts');
    expect(kept).toEqual(
      expect.arrayContaining([
        { id: older, status: 'submitted', has: 1 },
        { id: latest, status: 'submitted', has: 1 },
        { id: fresh, status: 'in_progress', has: 0 },
      ]),
    );
  });
});

describe('Retake goes through the Intro, so one simulation at a time applies (D35)', () => {
  it('offers Resume, End and start, or Cancel when another simulation is in progress', async () => {
    const clock = testClock();
    const bank = fakeBank();
    const app = await renderApp({
      seed: { examId: 'fake' },
      devContent: {
        fake: {
          questions: bank.questions.map((q) => ({ ...q, status: 'draft', reviewed_by: '' })),
          forms: bank.forms.slice(0, 2),
        },
      },
      preloadDevContent: true,
      accessPolicy: allowAll,
      clock: clock.read,
      initialUrl: '/exams',
    });
    expect(await screen.findByTestId('tab-exams')).toBeTruthy();
    let next = 0;
    const service = createExamSessionService({
      db: app.db,
      clock: clock.read,
      newId: () => `00000000-0000-4000-9000-${String((next += 1)).padStart(12, '0')}`,
      getExamConfig: (id) => (id === 'fake' ? fakeExamConfig : undefined),
      accessPolicy: allowAll,
    });
    const one = service.startSimulation('fake', 1);
    if (!one.ok) throw new Error(one.error.code);
    expect(service.submit(one.attemptId).ok).toBe(true);
    const two = service.startSimulation('fake', 2);
    if (!two.ok) throw new Error(two.error.code);
    await refocusExams();

    await fireEvent.press(screen.getByTestId('exams-retake-1'));
    await waitFor(() => expect(app.getPathname()).toBe('/simulation/1'));
    expect(await screen.findByTestId('intro-other-in-progress')).toBeTruthy();
    expect(screen.getByText(appStrings.intro.otherInProgress(2))).toBeTruthy();
    expect(screen.queryByTestId('intro-start')).toBeNull();
  });
});

describe('the in-progress card (4b)', () => {
  it('shows minutes left from the clock, x of N answered and a bar with its value', async () => {
    const clock = testClock();
    const app = await openExams({ devContent: true, clock: clock.read });
    const service = seedingService(app.db, clock);
    // 34 answered, 42 minutes in (the helper then moves the clock 1 more minute).
    const id = seedSimulation(service, clock, { correct: 20, unanswered: 56, inProgress: true });
    await refocusExams();
    expect(screen.getByTestId('exams-row-1-minutes-left').props.children).toBe(s.minutesLeft(67));
    expect(screen.getByTestId('exams-row-1-answered').props.children).toBe(s.answeredOf(34, 90));
    const bar = screen.getByTestId('exams-row-1-progress');
    expect(bar.props.accessibilityLabel).toBe(s.progressLabel(1, 34, 90));
    expect(bar.props.accessibilityValue).toMatchObject({ now: 38, text: '38%' });
    expect(screen.getByTestId('exams-row-1-progress-value').props.children).toBe('38%');
    expect(examsRow(1).props.accessibilityLabel).toBe(
      'Simulation 1, in progress, 67 minutes left, 34 of 90 answered',
    );

    // The clock moves on 20 minutes and 30 seconds: 46.5 minutes left shows as 47.
    clock.set(clock.read() + 20 * MINUTE + 30_000);
    await refocusExams();
    expect(screen.getByTestId('exams-row-1-minutes-left').props.children).toBe(s.minutesLeft(47));

    // Continue still works as before: through the Intro, whose Resume opens the same attempt.
    await fireEvent.press(examsRow(1));
    await waitFor(() => expect(app.getPathname()).toBe('/simulation/1'));
    await fireEvent.press(await screen.findByTestId('intro-start'));
    await waitFor(() => expect(app.getPathname()).toBe(`/exam/${id}`));
  });
});
