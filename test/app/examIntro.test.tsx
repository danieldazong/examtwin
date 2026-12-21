import { describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import { ptceExamConfig } from '@exams/ptce/exam.config';
import type { AccessPolicy } from '@/data/services/accessPolicy';
import { parseSimulationNumber } from '@/screens/ExamIntroScreen';
import { appStrings } from '@/strings';

import { rows } from '../data/testDb';
import { testClock } from '../helpers/appServices';
import { captureHardwareBack, leaveExam, tick } from './examHelpers';
import { examsRow, openExams } from './examsFlow';

const s = appStrings.intro;
const e = appStrings.exam;

// The question screen's timer ticks every second: fake timers keep it inside the test (PROMPT 012).
jest.useFakeTimers();
captureHardwareBack();
const UUID = /^\/exam\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type App = Awaited<ReturnType<typeof openExams>>;
const attemptCount = (app: App) =>
  Number(rows(app.raw, 'SELECT count(*) AS n FROM attempts')[0]!.n);

async function openIntro(app: App, n: number) {
  await act(() => router.push(`/simulation/${n}`));
  expect(await screen.findByTestId('intro')).toBeTruthy();
}

describe('parseSimulationNumber', () => {
  it('accepts whole numbers from 1 to the simulation count only', () => {
    expect(parseSimulationNumber('1', 40)).toBe(1);
    expect(parseSimulationNumber('40', 40)).toBe(40);
    for (const raw of ['0', '41', '-1', '01', '1.5', '1e1', ' 1', 'abc', '', '9999999']) {
      expect(parseSimulationNumber(raw, 40)).toBeNull();
    }
    expect(parseSimulationNumber(undefined, 40)).toBeNull();
    expect(parseSimulationNumber(['1'], 40)).toBeNull();
  });
});

describe('Exam Intro (S4)', () => {
  it('shows the exam values from the config and the rules', async () => {
    await openExams({ devContent: true });
    await fireEvent.press(examsRow(1));
    expect(await screen.findByTestId('intro')).toBeTruthy();
    expect(screen.getByText(ptceExamConfig.fullName)).toBeTruthy();
    expect(screen.getByText('Simulation 1')).toBeTruthy();
    expect(screen.getByText(s.questions(ptceExamConfig.totalQuestions))).toBeTruthy();
    expect(screen.getByText(s.minutes(ptceExamConfig.minutes))).toBeTruthy();
    expect(screen.getByText('90 questions')).toBeTruthy();
    expect(screen.getByText('110 minutes')).toBeTruthy();
    expect(
      screen.getByText(
        ptceExamConfig.calculatorAllowed ? s.calculatorAllowed : s.calculatorNotAllowed,
      ),
    ).toBeTruthy();
    for (const rule of [s.ruleFlags, s.ruleTimer, s.ruleUnscored]) {
      expect(screen.getByText(rule)).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: s.start })).toBeTruthy();
  });

  it('shows an error state for a number that is not a simulation of the exam', async () => {
    const app = await openExams({ devContent: true });
    for (const bad of ['0', '41', 'abc', '1.5']) {
      await act(() => router.push(`/simulation/${bad}`));
      expect(await screen.findByTestId('intro-invalid')).toBeTruthy();
      expect(screen.getByText(s.invalidMessage(40))).toBeTruthy();
      expect(screen.queryByTestId('intro-start')).toBeNull();
      await act(() => router.back());
    }
    expect(attemptCount(app)).toBe(0);
  });

  it('starts one attempt on a double tap and opens the question screen', async () => {
    const app = await openExams({ devContent: true });
    await openIntro(app, 1);
    // A second tap on the same button (RNTL cannot overlap two presses in one frame).
    const start = screen.getByTestId('intro-start');
    await fireEvent.press(start);
    await fireEvent.press(start);
    await waitFor(() => expect(app.getPathname()).toMatch(UUID));
    expect(attemptCount(app)).toBe(1);
    expect(rows(app.raw, "SELECT count(*) AS n FROM outbox WHERE entity <> 'profile'")[0]!.n).toBe(
      1,
    );

    expect(await screen.findByTestId('exam-question')).toBeTruthy();
    const id = app.getPathname().slice('/exam/'.length);
    expect(rows(app.raw, 'SELECT id, status FROM attempts')).toEqual([
      { id, status: 'in_progress' },
    ]);
    expect(screen.getByTestId('exam-question-of').props.children).toBe(e.questionOf(1, 90));

    // Only one exam screen was opened: going back lands on the intro, not on a second one.
    await act(() => router.back());
    expect(await screen.findByTestId('intro')).toBeTruthy();
    expect(app.getPathname()).toBe('/simulation/1');
  });

  it('shows Simulation 1 in progress on Exams afterwards; Resume opens the same attempt', async () => {
    const app = await openExams({ devContent: true });
    await fireEvent.press(examsRow(1));
    await fireEvent.press(await screen.findByTestId('intro-start'));
    await waitFor(() => expect(app.getPathname()).toMatch(UUID));
    const first = app.getPathname();

    await leaveExam(app.getPathname);
    await waitFor(() =>
      expect(examsRow(1).props.accessibilityLabel).toBe(
        'Simulation 1, in progress, 110 minutes left, 0 of 90 answered',
      ),
    );
    expect(screen.getByText(appStrings.exams.continue(1))).toBeTruthy();

    await fireEvent.press(examsRow(1));
    const resume = await screen.findByRole('button', { name: s.resume });
    await fireEvent.press(resume);
    await waitFor(() => expect(app.getPathname()).toBe(first));
    expect(attemptCount(app)).toBe(1);
  });

  it('submits an expired simulation at the next tick and shows it completed on Exams', async () => {
    const clock = testClock();
    const app = await openExams({ devContent: true, clock: clock.read });
    await fireEvent.press(examsRow(1));
    await fireEvent.press(await screen.findByTestId('intro-start'));
    await waitFor(() => expect(app.getPathname()).toMatch(UUID));

    expect(await screen.findByTestId('exam-question')).toBeTruthy();
    clock.set(clock.read() + (ptceExamConfig.minutes + 1) * 60_000);
    await tick();
    await waitFor(() => expect(app.getPathname()).toMatch(/^\/results\//));
    expect((await screen.findByTestId('results-time-ran-out')).props.accessibilityLabel).toBe(
      appStrings.results.timeRanOut,
    );
    expect(screen.getByTestId('results-title').props.children).toBe(appStrings.results.title(1));
    await fireEvent.press(screen.getByTestId('results-back-to-exams'));
    await waitFor(() =>
      expect(examsRow(1).props.accessibilityLabel).toBe(
        'Simulation 1, completed, 0%, Not ready yet, 110 of 110 minutes used, 1 attempt',
      ),
    );
    const stored = rows(app.raw, 'SELECT status FROM attempts');
    expect(stored).toEqual([{ status: 'expired_submitted' }]);
  });

  it('sends a denied start to the paywall and creates no attempt', async () => {
    const opensButRefusesStart: AccessPolicy = {
      canAccessSimulation: () => ({ allowed: true }),
      canStartForm: () => ({ allowed: false, reason: 'premium_required' }),
    };
    const app = await openExams({ devContent: true, accessPolicy: opensButRefusesStart });
    await openIntro(app, 1);
    await fireEvent.press(screen.getByTestId('intro-start'));
    expect(await screen.findByTestId('paywall')).toBeTruthy();
    expect(app.getPathname()).toBe('/paywall');
    expect(attemptCount(app)).toBe(0);
    await fireEvent.press(screen.getByTestId('paywall-back'));
    expect((await screen.findByTestId('intro-message')).props.children).toBe(s.accessDenied);
  });

  it('offers Go Premium, not Start, for a locked simulation', async () => {
    const app = await openExams({ devContent: true });
    await openIntro(app, 3);
    expect(screen.getByTestId('intro-locked')).toBeTruthy();
    expect(screen.queryByTestId('intro-start')).toBeNull();
    await fireEvent.press(screen.getByTestId('intro-go-premium'));
    expect(await screen.findByTestId('paywall')).toBeTruthy();
    expect(attemptCount(app)).toBe(0);
  });

  it('says a simulation is not downloaded and offers no Start', async () => {
    const app = await openExams({ devContent: true });
    await openIntro(app, 2);
    expect(screen.getByText(s.notDownloaded)).toBeTruthy();
    expect(screen.queryByTestId('intro-start')).toBeNull();
  });
});

describe('one active attempt in the database (PROMPT 011 review)', () => {
  it('leaves exactly one in-progress attempt row after a double tap and a Resume', async () => {
    const app = await openExams({ devContent: true });
    const inProgress = () =>
      rows(app.raw, `SELECT id FROM attempts WHERE status = 'in_progress'`).map((r) => r.id);
    await openIntro(app, 1);
    const start = screen.getByTestId('intro-start');
    await fireEvent.press(start);
    await fireEvent.press(start);
    await waitFor(() => expect(app.getPathname()).toMatch(UUID));
    const id = app.getPathname().slice('/exam/'.length);
    expect(inProgress()).toEqual([id]);

    await leaveExam(app.getPathname);
    await fireEvent.press(examsRow(1));
    await fireEvent.press(await screen.findByRole('button', { name: s.resume }));
    await waitFor(() => expect(app.getPathname()).toBe(`/exam/${id}`));
    expect(inProgress()).toEqual([id]);
    expect(attemptCount(app)).toBe(1);
  });
});

describe('Question screen for an unknown attempt', () => {
  it('shows "not found" for an unknown or malformed attempt id, with a way back', async () => {
    const app = await openExams({ devContent: true });
    for (const id of ['00000000-0000-4000-8000-000000000000', 'not-an-id']) {
      await act(() => router.push(`/exam/${id}`));
      expect(await screen.findByTestId('exam-not-found')).toBeTruthy();
      expect(screen.getByText(e.notFoundTitle)).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: e.backToExams }));
      await waitFor(() => expect(app.getPathname()).toBe('/exams'));
    }
  });
});
