import { describe, expect, it, jest } from '@jest/globals';
import devQuestions from '@exams/ptce/dev/dev-questions.json';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { StyleSheet } from 'react-native';

import { ptceExamConfig } from '@exams/ptce/exam.config';
import type { Question } from '@/config/schemas/question';
import { createAppData } from '@/data/appData';
import { freeFormsOnlyPolicy } from '@/data/services/accessPolicy';
import { createPracticeRepository } from '@/data/repositories/practiceRepository';
import { appStrings } from '@/strings';

import { localTime, ptceDevContent, testClock } from '../helpers/appServices';
import { keepAwakeActive } from '../helpers/keepAwake';
import { renderApp } from './renderApp';
import { seedingService, seedSimulation } from './resultsFlow';

/* The Progress tab and a domain's topics (PROMPT 017, step 3), over the PTCE development content. */

jest.useFakeTimers();

const p = appStrings.progress;
const QUESTIONS = devQuestions as Question[];
const MED = QUESTIONS.filter((q) => q.domain === 'medications');

type App = Awaited<ReturnType<typeof renderApp>>;
type Clock = ReturnType<typeof testClock>;

async function openApp(options: { examDate?: string } = {}) {
  const clock = testClock(); // 2026-12-15 (a Tuesday) 10:00 local
  const app = await renderApp({
    field: 'pharmacy',
    seed: {
      examId: 'ptce',
      ...(options.examDate === undefined ? {} : { examDate: options.examDate }),
    },
    devContent: ptceDevContent,
    preloadDevContent: true,
    initialUrl: '/home',
    clock: clock.read,
  });
  expect(await screen.findByTestId('tab-home')).toBeTruthy();
  return { app, clock };
}

async function openProgress(app: App) {
  await act(() => router.push('/progress'));
  expect(await screen.findByTestId('progress-content')).toBeTruthy();
}

/** Practice answers written straight to the log, with ids of their own. */
function answerPractice(app: App, at: number, answers: readonly [Question, boolean][]) {
  const log = createPracticeRepository({ db: app.db });
  answers.forEach(([question, isCorrect], i) => {
    const saved = log.insert({
      id: `00000000-0000-4000-b000-${String(at % 1_000_000_000).padStart(9, '0')}${String(i).padStart(3, '0')}`,
      examId: 'ptce',
      questionId: question.id,
      selectedIndex: 0,
      isCorrect,
      answeredAt: at,
      source: 'practice',
    });
    if (!saved.ok) throw new Error(JSON.stringify(saved));
  });
}

/** Two submitted simulations: yesterday (50.0%) and today (62.5%). */
function seedTwoSimulations(app: App, clock: Clock) {
  const service = seedingService(app.db, clock);
  clock.set(localTime(2026, 12, 14, 9));
  seedSimulation(service, clock, { correct: 40 });
  clock.set(localTime(2026, 12, 15, 9));
  seedSimulation(service, clock, { correct: 50 });
}

/** The same Progress data the screen reads, for comparing what it shows. */
function expected(app: App, clock: Clock) {
  const data = createAppData(app.db, {
    clock: clock.read,
    newId: () => '00000000-0000-4000-c000-000000000001',
    getExamConfig: (id) => (id === ptceExamConfig.id ? ptceExamConfig : undefined),
    accessPolicy: freeFormsOnlyPolicy,
  }).progress.progress('ptce');
  if (!data.ok) throw new Error('progress');
  return data.progress;
}

const text = (testID: string) => screen.getByTestId(testID).props.children as string;

describe('Progress tab, empty (3)', () => {
  it('shows every section with a hint, and no streak', async () => {
    const { app } = await openApp();
    await openProgress(app);
    expect(text('progress-exam-line')).toBe('PTCE Study Analytics');
    expect(screen.getByText(p.title)).toBeTruthy();
    expect(screen.queryByTestId('progress-streak')).toBeNull();
    // Readiness: the invitation, and the trend hint.
    expect(screen.getByText(appStrings.home.noReadinessTitle(1))).toBeTruthy();
    expect(text('progress-trend-empty')).toBe(p.trendEmpty);
    expect(screen.queryByTestId('progress-trend')).toBeNull();
    expect(text('progress-questions-done-value')).toBe('0');
    expect(text('progress-to-exam-value')).toBe(p.noExamDate);
    // Mastery: every domain says "Not enough data" in words.
    expect(text('progress-mastery-empty')).toBe(p.masteryEmpty);
    for (const domain of ptceExamConfig.domains) {
      expect(text(`progress-domain-${domain.id}-value`)).toBe(p.notEnoughData);
    }
    // Activity and streak.
    expect(text('progress-activity-empty')).toBe(p.activityEmpty);
    expect(text('progress-no-streak')).toBe(p.noStreak);
    // Flashcards: all new, none locked counted.
    expect(Number(text('progress-cards-new-value'))).toBeGreaterThan(0);
    expect(text('progress-cards-learning-value')).toBe('0');
    expect(text('progress-cards-mastered-value')).toBe('0');
  });

  it('shows a hint when no flashcards are installed', async () => {
    const clock = testClock();
    const app = await renderApp({
      field: 'pharmacy',
      seed: { examId: 'ptce' },
      devContent: { ptce: { ...ptceDevContent.ptce, flashcards: [] } },
      preloadDevContent: true,
      initialUrl: '/home',
      clock: clock.read,
    });
    expect(await screen.findByTestId('tab-home')).toBeTruthy();
    await openProgress(app);
    expect(text('progress-flashcards-empty')).toBe(p.flashcardsEmpty);
  });
});

describe('Progress tab with activity (3)', () => {
  it('shows readiness, the trend with its text alternative, and the stats', async () => {
    const { app, clock } = await openApp({ examDate: '2027-01-07' });
    seedTwoSimulations(app, clock);
    await openProgress(app);
    // D41: the average of 50.0% and 62.5%.
    expect(text('progress-readiness-percent')).toBe('56.3%');
    expect(screen.getByTestId('progress-trend').props.accessibilityLabel).toBe(
      'Simulation scores, oldest to newest: 50.0%, 62.5%',
    );
    expect(text('progress-trend-0-value')).toBe('50.0%');
    expect(text('progress-trend-1-value')).toBe('62.5%');
    expect(text('progress-questions-done-value')).toBe('180');
    expect(text('progress-to-exam-value')).toBe('23 days');
    expect(screen.getByTestId('progress-to-exam').props.accessibilityLabel).toBe(
      'To exam: 23 days',
    );
  });

  it('shows domain mastery with value labels and the weakest domain in words', async () => {
    const { app, clock } = await openApp();
    const right = (domain: string, correct: number) =>
      QUESTIONS.filter((q) => q.domain === domain)
        .slice(0, 5)
        .map((q, i): [Question, boolean] => [q, i < correct]);
    answerPractice(app, clock.read() - 60_000, [
      ...right('medications', 5),
      ...right('patient_safety', 4),
      ...right('order_entry', 3),
      ...right('federal_requirements', 2),
    ]);
    await openProgress(app);
    expect(text('progress-domain-medications-value')).toBe('100%');
    expect(text('progress-domain-patient_safety-value')).toBe('80%');
    expect(text('progress-domain-order_entry-value')).toBe('60%');
    expect(text('progress-domain-federal_requirements-value')).toBe('40%');
    expect(screen.queryByTestId('progress-mastery-empty')).toBeNull();
    expect(screen.getByTestId('progress-domain-federal_requirements-weakest')).toBeTruthy();
    expect(screen.queryByTestId('progress-domain-medications-weakest')).toBeNull();
    expect(screen.getAllByText(p.weakest)).toHaveLength(1);
    expect(
      screen.getByTestId('progress-domain-federal_requirements').props.accessibilityLabel,
    ).toBe('Federal Requirements: 40%, 2 of 5 correct in the last 30 days. Your weakest domain');
    // Every bar has its value as visible text next to it (D28).
    expect(screen.getByTestId('progress-domain-order_entry-bar')).toBeTruthy();
  });

  it('matches the service for simulation answers, unscored ones left out', async () => {
    const { app, clock } = await openApp();
    seedTwoSimulations(app, clock);
    await openProgress(app);
    for (const domain of expected(app, clock).domains) {
      expect(text(`progress-domain-${domain.domainId}-value`)).toBe(`${domain.percent}%`);
    }
  });

  it('says "Not enough data" below 5 answers, and the value from 5', async () => {
    const { app, clock } = await openApp();
    answerPractice(app, clock.read() - 60_000, [
      [MED[0]!, true],
      [MED[1]!, true],
      [MED[2]!, true],
      [MED[3]!, false],
    ]);
    await openProgress(app);
    expect(text('progress-domain-medications-value')).toBe(p.notEnoughData);
    expect(screen.getByTestId('progress-domain-medications').props.accessibilityLabel).toBe(
      'Medications: Not enough data, 3 of 4 correct in the last 30 days',
    );
    answerPractice(app, clock.read() - 30_000, [[MED[4]!, true]]);
    await act(() => router.push('/home'));
    await openProgress(app);
    expect(text('progress-domain-medications-value')).toBe('80%');
  });

  it('shows the last 7 days with counts in text, a text alternative and the streak', async () => {
    const { app, clock } = await openApp();
    seedTwoSimulations(app, clock);
    await openProgress(app);
    expect(text('progress-day-6-counts')).toBe('90 · 0');
    expect(text('progress-day-5-counts')).toBe('90 · 0');
    expect(text('progress-day-0-counts')).toBe('0 · 0');
    expect(screen.getByTestId('progress-activity-days').props.accessibilityLabel).toBe(
      'Last 7 days, questions answered and cards reviewed: ' +
        'Wednesday 0 questions, 0 cards; Thursday 0 questions, 0 cards; ' +
        'Friday 0 questions, 0 cards; Saturday 0 questions, 0 cards; ' +
        'Sunday 0 questions, 0 cards; Monday 90 questions, 0 cards; Today 90 questions, 0 cards',
    );
    expect(screen.getAllByText(p.streak(2)).length).toBeGreaterThan(0);
    expect(screen.getByTestId('progress-streak').props.accessibilityLabel).toBe(
      'Study streak: 2 days',
    );
  });
});

describe('subtopics (3, 2c)', () => {
  it('a tap on a domain opens its provisional topics, and back returns', async () => {
    const { app, clock } = await openApp();
    seedTwoSimulations(app, clock);
    await openProgress(app);
    await fireEvent.press(screen.getByTestId('progress-domain-medications'));
    await waitFor(() => expect(app.getPathname()).toBe('/progress/topics/medications'));
    expect(await screen.findByTestId('progress-topics')).toBeTruthy();
    expect(text('progress-topics-title')).toBe('Medications');
    expect(screen.getByText(p.topicsTitle)).toBeTruthy();
    expect(text('progress-topics-note')).toBe(p.topicsNote);
    const data = expected(app, clock);
    const medications = ptceExamConfig.domains.find((d) => d.id === 'medications')!;
    for (const subtopic of medications.subtopics) {
      const mastery = data.subtopics.find(
        (s) => s.domainId === 'medications' && s.subtopicId === subtopic.id,
      )!;
      const value = mastery.percent === null ? p.notEnoughData : `${mastery.percent}%`;
      expect(text(`progress-topic-${subtopic.id}-value`)).toBe(value);
      expect(screen.getByTestId(`progress-topic-${subtopic.id}`).props.accessibilityLabel).toMatch(
        new RegExp(`^${subtopic.name}: `),
      );
      // The short name is shown; the long description is for writers only (PROMPT 026.1).
      if (subtopic.description !== subtopic.name) {
        expect(screen.queryByText(subtopic.description!)).toBeNull();
      }
    }
    await fireEvent.press(screen.getByTestId('progress-topics-back'));
    await waitFor(() => expect(app.getPathname()).toBe('/progress'));
  });

  it('shows not found for a domain the exam does not have', async () => {
    const { app } = await openApp();
    await act(() => router.push('/progress/topics/nope'));
    expect(await screen.findByTestId('progress-topics-not-found')).toBeTruthy();
    expect(app.getPathname()).toBe('/progress/topics/nope');
  });
});

describe('Progress and the screen (D44)', () => {
  it('never keeps the screen awake', async () => {
    const { app } = await openApp();
    await openProgress(app);
    expect(keepAwakeActive()).toEqual([]);
  });
});

describe('Avg pace (PROMPT 018, D58)', () => {
  it('says "Not enough data" before any simulation, next to the exam pace', async () => {
    const { app } = await openApp();
    await openProgress(app);
    expect(text('progress-avg-pace-value')).toBe(p.notEnoughData);
    expect(screen.getByLabelText(`${p.avgPace}: ${p.notEnoughData}`)).toBeTruthy();
    expect(text('progress-exam-pace')).toBe('Exam pace: 1 min 13 s');
    expect(screen.queryByTestId('progress-pace-slower')).toBeNull();
  });

  it('centres "Not enough data" above its label, also when it wraps (PROMPT 024.2)', async () => {
    const { app } = await openApp();
    await openProgress(app);
    for (const id of ['progress-avg-pace', 'progress-to-exam', 'progress-questions-done']) {
      const value = StyleSheet.flatten(screen.getByTestId(`${id}-value`).props.style);
      expect({ id, textAlign: value.textAlign }).toEqual({ id, textAlign: 'center' });
    }
  });

  it('shows a slower pace in words, never colour alone', async () => {
    const { app, clock } = await openApp();
    const service = seedingService(app.db, clock);
    clock.set(localTime(2026, 12, 15, 7));
    seedSimulation(service, clock, { correct: 40, minutes: 110, unanswered: 10 });
    await openProgress(app);
    expect(text('progress-avg-pace-value')).toBe('1 min 23 s');
    expect(screen.getByText(p.avgPace)).toBeTruthy();
    expect(text('progress-pace-slower')).toBe('Slower than exam pace');
  });

  it('shows no cue at or under the exam pace', async () => {
    const { app, clock } = await openApp();
    seedTwoSimulations(app, clock); // 42 minutes each for 90 answers: 28 s
    await openProgress(app);
    expect(text('progress-avg-pace-value')).toBe('28 s');
    expect(text('progress-exam-pace')).toBe('Exam pace: 1 min 13 s');
    expect(screen.queryByTestId('progress-pace-slower')).toBeNull();
  });
});
