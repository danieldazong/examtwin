import { describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { appStrings } from '@/strings';

import { ptceDevContent, testClock } from '../helpers/appServices';
import { captureHardwareBack } from './examHelpers';
import { openExams } from './examsFlow';
import { renderApp } from './renderApp';
import { seedingService, seedSimulation } from './resultsFlow';

/*
 * The PTCE outline is verified (PROMPT 026), so its topics are no longer labelled provisional. The
 * label is still the rule for an exam whose outline is not verified: here the PTCE config with
 * blueprintVerified false (everything else as shipped).
 */
jest.mock('@exams/ptce/exam.config', () => {
  const actual =
    jest.requireActual<typeof import('@exams/ptce/exam.config')>('@exams/ptce/exam.config');
  return { ...actual, ptceExamConfig: { ...actual.ptceExamConfig, blueprintVerified: false } };
});

jest.useFakeTimers();
captureHardwareBack();

const p = appStrings.practice;

describe('an exam whose outline is not verified', () => {
  it('labels the topics provisional on the practice topic screen', async () => {
    await renderApp({
      field: 'pharmacy',
      seed: { examId: 'ptce' },
      devContent: ptceDevContent,
      preloadDevContent: true,
      initialUrl: '/practice',
      clock: testClock().read,
    });
    await fireEvent.press(await screen.findByTestId('practice-domain-medications'));
    expect(await screen.findByTestId('practice-topic-provisional')).toBeTruthy();
    expect(screen.getByText(p.provisional)).toBeTruthy();
  });

  it('labels them on the results screen and the subtopic breakdown', async () => {
    const clock = testClock();
    const app = await openExams({ devContent: true, clock: clock.read });
    const id = seedSimulation(seedingService(app.db, clock), clock, { correct: 50 });
    await act(() => router.push(`/results/${id}`));
    expect(await screen.findByTestId('results-provisional')).toBeTruthy();
    await act(() => router.push(`/subtopics/${id}`));
    expect(await screen.findByTestId('subtopics-provisional')).toBeTruthy();
  });
});
