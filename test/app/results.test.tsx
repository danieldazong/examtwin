import { describe, expect, it, jest } from '@jest/globals';
import { ptceExamConfig } from '@exams/ptce/exam.config';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import type { ExamConfig } from '@/config/schemas/examConfig';
import type { AttemptResult } from '@/data/services/attemptResult';
import { pctTenths } from '@/engine';
import { readinessLook } from '@/screens/results/readinessView';
import { minutesOf, weakestDomainId } from '@/screens/results/resultsData';
import { ResultsView, type ResultsViewProps } from '@/screens/results/ResultsScreen';
import { appStrings, componentStrings } from '@/strings';

import { Themed } from '../components/renderWithTheme';
import { rows } from '../data/testDb';
import { testClock } from '../helpers/appServices';
import { captureHardwareBack, pressBack } from './examHelpers';
import { openExams } from './examsFlow';
import {
  PTCE_FORM,
  PTCE_QUESTIONS,
  SCORED_ITEMS,
  seedingService,
  seedSimulation,
} from './resultsFlow';

/* The results screen (PROMPT 013, step 2) and the subtopic breakdown it opens. */

jest.useFakeTimers();
captureHardwareBack();

const s = appStrings.results;
const PTCE = ptceExamConfig as ExamConfig;
const SCORED = PTCE.totalQuestions - PTCE.unscoredQuestions;

async function appWith(plan: Parameters<typeof seedSimulation>[2]) {
  const clock = testClock();
  const app = await openExams({ devContent: true, clock: clock.read });
  const service = seedingService(app.db, clock);
  const id = seedSimulation(service, clock, plan);
  return { app, clock, service, id };
}

async function openResults(id: string) {
  await act(() => router.push(`/results/${id}`));
  return screen.findByTestId('results-content');
}

function storedResult(raw: Parameters<typeof rows>[0], id: string): AttemptResult {
  const row = rows(raw, 'SELECT result_json FROM attempts WHERE id = ?', [id])[0]!;
  return JSON.parse(String(row.result_json)) as AttemptResult;
}

describe('results screen (2a to 2e)', () => {
  it('shows the score to one decimal, the scored count, readiness, the note and time used', async () => {
    const { app, id } = await appWith({
      correct: 61,
      unanswered: 4,
      flags: [2, 7, 30],
      minutes: 42,
    });
    await openResults(id);
    expect(screen.getByTestId('results-title').props.children).toBe(s.title(1));
    expect(screen.getByTestId('results-exam-line').props.children).toBe('PTCE · Simulation 1');
    const tenths = pctTenths(61, SCORED);
    // 61 of 80 is 76.25%: integer maths rounds the half up (D16).
    expect(tenths).toBe(763);
    expect(screen.getByTestId('results-score').props.children).toBe('76.3%');
    expect(screen.getByTestId('results-ring').props.accessibilityLabel).toBe('Score 76.3%');
    expect(screen.getByTestId('results-correct-of').props.children).toBe(
      `61 of ${SCORED} scored questions correct`,
    );
    expect(screen.getByTestId('results-readiness').props.accessibilityLabel).toBe(
      'Estimated readiness: Ready',
    );
    expect(screen.getByTestId('results-note').props.children).toBe(
      'Estimated score from 80 scored questions. 10 unscored questions, as on the real exam, are not counted. This is not your official PTCB score.',
    );
    expect(screen.getByTestId('results-time').props.accessibilityLabel).toBe(
      'Time used: 42 of 110 minutes',
    );
    expect(screen.queryByTestId('results-time-ran-out')).toBeNull();
    // Never a scaled score: the only number shown for the score is the percentage.
    expect(screen.queryByText(/scaled|\b\d{4}\b/i)).toBeNull();
    // The summary (2e).
    const summary = (key: string) =>
      screen.getByTestId(`results-summary-${key}`).props.accessibilityLabel;
    expect(summary('answered')).toBe('Answered: 86');
    expect(summary('unanswered')).toBe('Unanswered: 4');
    expect(summary('flagged')).toBe('Flagged: 3');
    expect(summary('time')).toBe('Time used: 42 of 110 min');
    expect(storedResult(app.raw, id).scoreTenths).toBe(tenths);
  });

  it('shows Time ran out with its icon, and the time used capped at the limit', async () => {
    const clock = testClock();
    const app = await openExams({ devContent: true, clock: clock.read });
    const service = seedingService(app.db, clock);
    const id = seedSimulation(service, clock, { correct: 10, inProgress: true });
    clock.set(clock.read() + 3 * 24 * 60 * 60_000);
    await openResults(id);
    const badge = screen.getByTestId('results-time-ran-out');
    expect(badge.props.accessibilityLabel).toBe(s.timeRanOut);
    expect(screen.getByTestId('results-time').props.accessibilityLabel).toBe(
      'Time used: 110 of 110 minutes',
    );
    expect(rows(app.raw, 'SELECT status FROM attempts WHERE id = ?', [id])).toEqual([
      { status: 'expired_submitted' },
    ]);
  });

  // One test per boundary: each seeds and opens its own results (about 2.5 s each alone).
  it.each([
    { correct: 51, percent: '63.8%', readiness: 'not_ready' },
    { correct: 52, percent: '65.0%', readiness: 'close' },
    { correct: 59, percent: '73.8%', readiness: 'close' },
    { correct: 60, percent: '75.0%', readiness: 'ready' },
  ] as const)(
    'labels readiness with text and an icon at $percent ($readiness)',
    async ({ correct, percent, readiness }) => {
      const { id } = await appWith({ correct });
      await openResults(id);
      expect(screen.getByTestId('results-score').props.children).toBe(percent);
      const look = readinessLook(readiness);
      expect(screen.getByTestId('results-readiness').props.accessibilityLabel).toBe(
        s.readiness(look.label),
      );
      expect(look.icon).toBe(
        { ready: 'check', close: 'trending-up', not_ready: 'info' }[readiness],
      );
      expect(PTCE.readinessBands).toEqual({ ready: 75, close: 65 });
    },
  );

  it('shows every domain with correct of total and a bar with its value; no provisional label once verified', async () => {
    const { app, id } = await appWith({ correct: 40 });
    await openResults(id);
    // The PTCE outline is verified (PROMPT 026); an unverified exam: provisionalTopics.test.tsx.
    expect(screen.queryByTestId('results-provisional')).toBeNull();
    const result = storedResult(app.raw, id);
    const weakest = weakestDomainId(result);
    for (const domain of result.domains) {
      const config = PTCE.domains.find((d) => d.id === domain.domainId)!;
      expect(domain.total).toBe(config.scored);
      const percent = s.percent(pctTenths(domain.correct, domain.total));
      expect(screen.getByTestId(`results-domain-${domain.domainId}`).props.accessibilityLabel).toBe(
        s.domainLabel(
          config.name,
          domain.correct,
          domain.total,
          percent,
          domain.domainId === weakest,
        ),
      );
    }
    expect(result.domains.reduce((n, d) => n + d.total, 0)).toBe(SCORED);
    expect(screen.getAllByText(/^\d+ of \d+$/).length).toBeGreaterThanOrEqual(PTCE.domains.length);
  });

  it('opens the subtopic breakdown from a domain, with no provisional label once verified', async () => {
    const { app, id } = await appWith({ correct: 40 });
    await openResults(id);
    const domain = PTCE.domains[2]!;
    await fireEvent.press(screen.getByTestId(`results-domain-${domain.id}`));
    await waitFor(() => expect(app.getPathname()).toBe(`/subtopics/${id}`));
    expect(await screen.findByTestId('subtopics-list')).toBeTruthy();
    expect(screen.queryByTestId('subtopics-provisional')).toBeNull();
    // The tapped domain comes first, then the others in config order.
    const cards = screen.getAllByTestId(/^subtopics-domain-/).map((c) => c.props.testID);
    expect(cards).toEqual([
      `subtopics-domain-${domain.id}`,
      ...PTCE.domains.filter((d) => d.id !== domain.id).map((d) => `subtopics-domain-${d.id}`),
    ]);
    const result = storedResult(app.raw, id);
    for (const topic of result.subtopics) {
      const name = PTCE.domains.flatMap((d) => d.subtopics).find((t) => t.id === topic.subtopicId)!;
      expect(
        screen.getByTestId(`subtopics-topic-${topic.subtopicId}`).props.accessibilityLabel,
      ).toBe(
        appStrings.subtopics.subtopicLabel(
          name.name,
          topic.correct,
          topic.total,
          s.percent(pctTenths(topic.correct, topic.total)),
        ),
      );
    }
    await fireEvent.press(screen.getByTestId('subtopics-back'));
    await waitFor(() => expect(app.getPathname()).toBe(`/results/${id}`));
  });

  it('Review answers, Retake simulation and Back to Exams go where they say', async () => {
    const { app, id } = await appWith({ correct: 30 });
    await openResults(id);
    await fireEvent.press(screen.getByTestId('results-review'));
    await waitFor(() => expect(app.getPathname()).toBe(`/review/${id}`));
    await act(() => router.back());
    await waitFor(() => expect(app.getPathname()).toBe(`/results/${id}`));

    await fireEvent.press(await screen.findByTestId('results-retake'));
    await waitFor(() => expect(app.getPathname()).toBe('/simulation/1'));
    expect(await screen.findByTestId('intro-start')).toBeTruthy();
    await act(() => router.back());
    await waitFor(() => expect(app.getPathname()).toBe(`/results/${id}`));

    await fireEvent.press(await screen.findByTestId('results-back-to-exams'));
    await waitFor(() => expect(app.getPathname()).toBe('/exams'));
  });

  it('the close button and Android back go to Exams', async () => {
    const { app, id } = await appWith({ correct: 30 });
    await openResults(id);
    await fireEvent.press(screen.getByTestId('results-close'));
    await waitFor(() => expect(app.getPathname()).toBe('/exams'));
    await openResults(id);
    expect(await pressBack()).toBe(true);
    await waitFor(() => expect(app.getPathname()).toBe('/exams'));
  });
});

describe('results states (2f)', () => {
  it('redirects an attempt in progress to the exam screen', async () => {
    const { app, id } = await appWith({ correct: 5, inProgress: true });
    await act(() => router.push(`/results/${id}`));
    await waitFor(() => expect(app.getPathname()).toBe(`/exam/${id}`));
    expect(await screen.findByTestId('exam-question')).toBeTruthy();
  });

  it('redirects an abandoned attempt to Exams, and it has no results', async () => {
    const { app, service, id } = await appWith({ correct: 5, inProgress: true });
    expect(service.abandon(id).ok).toBe(true);
    await act(() => router.push(`/results/${id}`));
    await waitFor(() => expect(app.getPathname()).toBe('/exams'));
    expect(rows(app.raw, 'SELECT result_json FROM attempts WHERE id = ?', [id])).toEqual([
      { result_json: null },
    ]);
  });

  it("says the attempt's questions are no longer on this device when an old result cannot be made", async () => {
    const { app, id } = await appWith({ correct: 5 });
    // As an attempt submitted before PROMPT 013, whose content was removed since.
    app.raw.run('UPDATE attempts SET result_json = NULL WHERE id = ?', [id]);
    app.raw.run('DELETE FROM exam_form_items');
    app.raw.run('DELETE FROM exam_forms');
    app.raw.run('DELETE FROM questions');
    await act(() => router.push(`/results/${id}`));
    const missing = await screen.findByTestId('results-content-missing');
    expect(missing).toBeTruthy();
    expect(screen.getByText(s.contentMissingTitle)).toBeTruthy();
  });

  it('shows the stored result even after the content is removed', async () => {
    const { app, id } = await appWith({ correct: 61 });
    app.raw.run('DELETE FROM exam_form_items');
    app.raw.run('DELETE FROM exam_forms');
    app.raw.run('DELETE FROM questions');
    await openResults(id);
    expect(screen.getByTestId('results-score').props.children).toBe('76.3%');
    // The simulation number cannot be found any more: no Retake, a general title.
    expect(screen.getByTestId('results-title').props.children).toBe(s.titleUnknown);
    expect(screen.queryByTestId('results-retake')).toBeNull();
  });

  it('shows an error with Retry when the stored result cannot be read, and Retry reads again', async () => {
    const { app, id } = await appWith({ correct: 61 });
    const good = rows(app.raw, 'SELECT result_json FROM attempts WHERE id = ?', [id])[0]!
      .result_json;
    app.raw.run('UPDATE attempts SET result_json = ? WHERE id = ?', ['{broken', id]);
    await act(() => router.push(`/results/${id}`));
    expect(await screen.findByTestId('results-error')).toBeTruthy();
    app.raw.run('UPDATE attempts SET result_json = ? WHERE id = ?', [String(good), id]);
    await fireEvent.press(screen.getByRole('button', { name: componentStrings.retry }));
    expect(await screen.findByTestId('results-content')).toBeTruthy();
  });

  it('shows not found for an unknown or invalid id', async () => {
    await appWith({ correct: 1 });
    await act(() => router.push('/results/00000000-0000-4000-8000-0000000000ff'));
    expect(await screen.findByTestId('results-not-found')).toBeTruthy();
    await act(() => router.push('/results/nope'));
    expect(await screen.findByTestId('results-not-found')).toBeTruthy();
  });

  it('ResultsView shows the loading state with an accessible label', async () => {
    const noop = jest.fn();
    const props: ResultsViewProps = {
      state: { kind: 'loading' },
      onRetry: noop,
      onBackToExams: noop,
      onOpenDomain: noop,
      onReview: noop,
      onRetake: noop,
    };
    await render(
      <Themed>
        <ResultsView {...props} />
      </Themed>,
    );
    const loading = screen.getByTestId('results-loading');
    expect(loading.props.accessibilityLabel).toBe(s.loading);
    expect(loading.props.accessibilityState).toEqual({ busy: true });
  });
});

describe('results helpers', () => {
  it('formats tenths to one decimal, and minutes round up', () => {
    expect([0, 5, 650, 749, 750, 1000].map((t) => s.percent(t))).toEqual([
      '0.0%',
      '0.5%',
      '65.0%',
      '74.9%',
      '75.0%',
      '100.0%',
    ]);
    expect([0, 1, 60_000, 60_001, 110 * 60_000].map(minutesOf)).toEqual([0, 1, 1, 2, 110]);
  });

  it('marks no weakest domain when every domain scores the same', () => {
    const base = { correct: 0, total: 0 };
    const result = {
      domains: [
        { domainId: 'a', ...base, correct: 1, total: 2 },
        { domainId: 'b', ...base, correct: 2, total: 4 },
      ],
    } as unknown as AttemptResult; // only domains are read
    expect(weakestDomainId(result)).toBeNull();
    const uneven = {
      domains: [
        { domainId: 'a', correct: 1, total: 2 },
        { domainId: 'b', correct: 1, total: 4 },
        { domainId: 'c', correct: 0, total: 0 },
      ],
    } as unknown as AttemptResult; // only domains are read
    expect(weakestDomainId(uneven)).toBe('b');
  });

  it('the note leaves out the unscored sentence when an exam has none', () => {
    expect(s.note(20, 0, 'Fake Exam Board')).toBe(
      'Estimated score from 20 scored questions. This is not your official Fake Exam Board score.',
    );
    expect(SCORED_ITEMS).toHaveLength(SCORED);
    // The bank also holds 2 retired questions in no form (PROMPT 026): the form has a full exam.
    expect(new Set(PTCE_FORM.items.map((item) => item.questionId)).size).toBe(PTCE.totalQuestions);
    expect([...PTCE_QUESTIONS.values()].filter((q) => q.status === 'retired')).toHaveLength(2);
  });
});
