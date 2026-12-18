import { describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import { ptceExamConfig } from '@exams/ptce/exam.config';
import { averageTenths, homeReadiness, READINESS_WINDOW } from '@/screens/home/homeData';
import { HomeCards } from '@/screens/HomeScreen';
import { appStrings, componentStrings } from '@/strings';

import { Themed } from '../components/renderWithTheme';
import { ptceDevContent, testClock } from '../helpers/appServices';
import { renderApp } from './renderApp';
import { seedingService, seedSimulation } from './resultsFlow';

/* Home's Continue and readiness cards (PROMPT 013, step 5; D41 provisional). */

jest.useFakeTimers();

const h = appStrings.home;
const ex = appStrings.exams;

async function openHome() {
  const clock = testClock();
  const app = await renderApp({
    field: 'pharmacy',
    seed: { examId: 'ptce', examDate: '2027-01-30' },
    devContent: ptceDevContent,
    preloadDevContent: true,
    clock: clock.read,
    initialUrl: '/home',
  });
  expect(await screen.findByTestId('tab-home')).toBeTruthy();
  return { app, clock, service: seedingService(app.db, clock) };
}

/** Home reads on focus: leave and come back after seeding. */
async function refocusHome() {
  await act(() => router.push('/paywall'));
  await act(() => router.dismissTo('/home'));
  expect(await screen.findByTestId('home-content')).toBeTruthy();
}

describe('Home with no simulation submitted yet', () => {
  it('invites the user to take Simulation 1, keeps the header, and has no Continue card', async () => {
    const { app } = await openHome();
    expect(await screen.findByTestId('home-no-readiness')).toBeTruthy();
    expect(screen.getByText(h.noReadinessTitle(1))).toBeTruthy();
    expect(screen.queryByTestId('home-continue')).toBeNull();
    expect(screen.queryByTestId('home-readiness')).toBeNull();
    // The header (D32) and its countdown stay.
    expect(screen.getByTestId('home-exam-pill').props.accessibilityLabel).toBe(
      h.examPillLabel('PTCE'),
    );
    expect(screen.getByTestId('home-countdown')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('home-start-first'));
    await waitFor(() => expect(app.getPathname()).toBe('/simulation/1'));
    expect(await screen.findByTestId('intro-start')).toBeTruthy();
  });
});

describe('the Continue card (5a)', () => {
  it('shows only while a simulation is in progress, with the Exams card content, and opens the exam', async () => {
    const { app, clock, service } = await openHome();
    const id = seedSimulation(service, clock, { correct: 20, unanswered: 56, inProgress: true });
    await refocusHome();
    const card = screen.getByTestId('home-continue');
    expect(card.props.accessibilityLabel).toBe(
      'Simulation 1, in progress, 67 minutes left, 34 of 90 answered',
    );
    expect(screen.getByText(h.activeExam)).toBeTruthy();
    expect(screen.getByTestId('home-continue-minutes-left').props.children).toBe(
      ex.minutesLeft(67),
    );
    expect(screen.getByTestId('home-continue-answered').props.children).toBe(ex.answeredOf(34, 90));
    expect(screen.getByTestId('home-continue-progress-value').props.children).toBe('38%');
    // No score yet: the readiness card still invites the first simulation.
    expect(screen.getByTestId('home-no-readiness')).toBeTruthy();

    await fireEvent.press(card);
    await waitFor(() => expect(app.getPathname()).toBe(`/exam/${id}`));
    expect(await screen.findByTestId('exam-question')).toBeTruthy();

    // Submitted: the Continue card goes, and the score counts.
    expect(service.submit(id).ok).toBe(true);
    await act(() => router.dismissTo('/home'));
    await refocusHome();
    expect(screen.queryByTestId('home-continue')).toBeNull();
    expect(screen.getByTestId('home-readiness')).toBeTruthy();
  });

  it('does not show an expired simulation: it is submitted and counts instead', async () => {
    const { clock, service } = await openHome();
    seedSimulation(service, clock, { correct: 61, inProgress: true });
    clock.set(clock.read() + 2 * 60 * 60_000);
    await refocusHome();
    expect(screen.queryByTestId('home-continue')).toBeNull();
    expect(screen.getByTestId('home-readiness-percent').props.children).toBe('76.3%');
  });
});

describe('the readiness card (5b, D41)', () => {
  it('with 1 simulation: its score, its readiness with an icon, and "Based on 1 simulation"', async () => {
    const { clock, service } = await openHome();
    seedSimulation(service, clock, { correct: 61 });
    await refocusHome();
    expect(screen.getByTestId('home-readiness-percent').props.children).toBe('76.3%');
    expect(screen.getByTestId('home-readiness-label').props.children).toBe(ex.readiness.ready);
    expect(screen.getByTestId('home-readiness-based-on').props.children).toBe(h.basedOn(1));
    expect(screen.getByText(h.target(75))).toBeTruthy();
    expect(screen.getByTestId('home-readiness-summary').props.accessibilityLabel).toBe(
      'Estimated readiness: Ready, 76.3%. Based on 1 simulation',
    );
  });

  it('with 2 simulations: the integer average of both', async () => {
    const { clock, service } = await openHome();
    seedSimulation(service, clock, { correct: 61 }); // 763
    seedSimulation(service, clock, { correct: 52 }); // 650
    await refocusHome();
    // (763 + 650) / 2 = 706.5, rounded half up to 707.
    expect(screen.getByTestId('home-readiness-percent').props.children).toBe('70.7%');
    expect(screen.getByTestId('home-readiness-label').props.children).toBe(ex.readiness.close);
    expect(screen.getByTestId('home-readiness-based-on').props.children).toBe(h.basedOn(2));
  });

  it('averages only the last 3 submitted simulations; abandoned ones never count', async () => {
    const { clock, service } = await openHome();
    seedSimulation(service, clock, { correct: 10 }); // 125, the oldest: left out
    seedSimulation(service, clock, { correct: 61 }); // 763
    const abandoned = seedSimulation(service, clock, { correct: 80, inProgress: true });
    expect(service.abandon(abandoned).ok).toBe(true);
    seedSimulation(service, clock, { correct: 52 }); // 650
    seedSimulation(service, clock, { correct: 51 }); // 638
    await refocusHome();
    // (763 + 650 + 638) / 3 = 683.67, rounded to 684.
    expect(screen.getByTestId('home-readiness-percent').props.children).toBe('68.4%');
    expect(screen.getByTestId('home-readiness-label').props.children).toBe(ex.readiness.close);
    expect(screen.getByTestId('home-readiness-based-on').props.children).toBe(h.basedOn(3));
  });
});

describe('Home readiness maths (D16, D41)', () => {
  it('averages with integer maths, rounding half up', () => {
    expect(averageTenths([])).toBeNull();
    expect(averageTenths([763])).toBe(763);
    expect(averageTenths([763, 650])).toBe(707);
    expect(averageTenths([1, 2])).toBe(2);
    expect(averageTenths([1, 1, 2])).toBe(1);
    expect(averageTenths([1, 2, 2])).toBe(2);
    expect(averageTenths([1000, 1000, 1000])).toBe(1000);
    expect(averageTenths([0, 0, 1])).toBe(0);
  });

  it('uses at most the latest 3, and the exam’s own readiness bands', () => {
    const bands = { readinessBands: { ready: 75, close: 65 } };
    expect(READINESS_WINDOW).toBe(3);
    expect(homeReadiness([750, 750, 750, 0], bands)).toEqual({
      tenths: 750,
      readiness: 'ready',
      count: 3,
    });
    expect(homeReadiness([749], bands)).toMatchObject({ readiness: 'close', count: 1 });
    expect(homeReadiness([649], bands)).toMatchObject({ readiness: 'not_ready' });
    expect(homeReadiness([], bands)).toBeNull();
    expect(homeReadiness([750], { readinessBands: { ready: 80, close: 60 } })).toMatchObject({
      readiness: 'close',
    });
  });

  it('HomeCards shows loading and an error with Retry', async () => {
    const onRetry = jest.fn();
    const props = { now: 0, onRetry, onContinue: jest.fn(), onStartFirst: jest.fn() };
    const view = await render(
      <Themed>
        <HomeCards {...props} state={{ kind: 'loading' }} />
      </Themed>,
    );
    expect(screen.getByTestId('home-loading')).toBeTruthy();
    await view.rerender(
      <Themed>
        <HomeCards {...props} state={{ kind: 'error' }} />
      </Themed>,
    );
    expect(screen.getByText(h.loadErrorTitle)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: componentStrings.retry }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe('domain mini bars on the readiness card (PROMPT 017, 4a)', () => {
  it('shows the four domains with their mastery in text, from simulation answers', async () => {
    const { clock, service } = await openHome();
    // Every scored question wrong: each domain is 0% over its scored answers (D56).
    seedSimulation(service, clock, { correct: 0 });
    await refocusHome();
    expect(screen.getByTestId('home-domains')).toBeTruthy();
    for (const { id, name } of ptceExamConfig.domains) {
      expect(screen.getByTestId(`home-domain-${id}-value`).props.children).toBe('0%');
      expect(screen.getByTestId(`home-domain-${id}`).props.accessibilityLabel).toBe(`${name}: 0%`);
    }
  });

  it('says "Not enough data" below 5 answers, and hides the bars when they cannot be read', async () => {
    const domains = [
      { domainId: 'medications', correct: 4, answered: 5, percent: 80 },
      { domainId: 'patient_safety', correct: 1, answered: 2, percent: null },
    ];
    const ready = {
      kind: 'ready' as const,
      exam: ptceExamConfig,
      active: null,
      readiness: { tenths: 700, readiness: 'close' as const, count: 1 },
      canStartFirst: true,
      qotd: null,
      domains,
      streak: 0,
      plan: null,
    };
    const props = { now: 0, onRetry: jest.fn(), onContinue: jest.fn(), onStartFirst: jest.fn() };
    const view = await render(
      <Themed>
        <HomeCards {...props} state={ready} />
      </Themed>,
    );
    expect(screen.getByTestId('home-domain-medications-value').props.children).toBe('80%');
    expect(screen.getByTestId('home-domain-patient_safety-value').props.children).toBe(
      appStrings.progress.notEnoughData,
    );
    expect(screen.getByTestId('home-domain-patient_safety').props.accessibilityLabel).toBe(
      `${ptceExamConfig.domains[1]!.name}: Not enough data`,
    );
    await view.rerender(
      <Themed>
        <HomeCards {...props} state={{ ...ready, domains: null }} />
      </Themed>,
    );
    expect(screen.getByTestId('home-readiness')).toBeTruthy();
    expect(screen.queryByTestId('home-domains')).toBeNull();
  });
});

describe('streak on the Question of the Day card (PROMPT 017, 4b)', () => {
  it('has no streak badge before any activity, and shows "1-day streak" once answered', async () => {
    await openHome();
    expect(await screen.findByTestId('home-qotd')).toBeTruthy();
    expect(screen.queryByTestId('home-qotd-streak')).toBeNull();
    await fireEvent.press(screen.getByTestId('home-qotd-option-0'));
    expect(await screen.findByTestId('home-qotd-answered')).toBeTruthy();
    expect(screen.getByTestId('home-qotd-streak').props.accessibilityLabel).toBe(
      'Study streak: 1 day',
    );
    expect(screen.getByText(appStrings.progress.streak(1))).toBeTruthy();
  });

  it('counts the days before today: a simulation yesterday and the day before makes 2', async () => {
    const { clock, service } = await openHome();
    const day = 24 * 60 * 60_000;
    const start = clock.read();
    clock.set(start - 2 * day);
    seedSimulation(service, clock, { correct: 40 });
    clock.set(start - day);
    seedSimulation(service, clock, { correct: 40 });
    clock.set(start);
    await refocusHome();
    expect(screen.getByTestId('home-qotd-streak').props.accessibilityLabel).toBe(
      'Study streak: 2 days',
    );
    expect(screen.getByText('2-day streak')).toBeTruthy();
  });
});
