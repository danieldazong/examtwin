import { describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { ScrollView } from 'react-native';

import { ptceExamConfig } from '@exams/ptce/exam.config';
import devFlashcards from '@exams/ptce/dev/dev-flashcards.json';
import devQuestions from '@exams/ptce/dev/dev-questions.json';
import type { Question } from '@/config/schemas/question';
import { createFlashcardRepository } from '@/data/repositories/flashcardRepository';
import { createPracticeRepository } from '@/data/repositories/practiceRepository';
import type { AccessPolicy } from '@/data/services/accessPolicy';
import { freeFormsOnlyPolicy } from '@/data/services/accessPolicy';
import type { HomeState } from '@/screens/home/homeData';
import { HomeCards } from '@/screens/HomeScreen';
import { appStrings } from '@/strings';

import { Themed } from '../components/renderWithTheme';
import { localTime, ptceDevContent, testClock } from '../helpers/appServices';
import { renderApp } from './renderApp';
import { seedingService, seedSimulation } from './resultsFlow';

/*
 * Today's plan on Home (PROMPT 018, F13, D59), over the PTCE development content. The clock starts
 * on 2026-12-15 (a Tuesday) at 10:00 local. Exam dates are set relative to it.
 */

jest.useFakeTimers();

const t = appStrings.home.plan;
const QUESTIONS = devQuestions as Question[];
const MED_CARDS = devFlashcards.filter((c) => c.domain === 'medications').map((c) => c.id);
/** Full access as M8 will grant it: every simulation, no practice or flashcard limit. */
const fullAccess: AccessPolicy = {
  canStartForm: () => ({ allowed: true }),
  canAccessSimulation: () => ({ allowed: true }),
  dailyPracticeLimit: () => null,
  flashcardsPerDomain: () => null,
};

type App = Awaited<ReturnType<typeof renderApp>>;
type Clock = ReturnType<typeof testClock>;

async function openHome(
  options: { examDate?: string | null; policy?: AccessPolicy; clock?: Clock } = {},
) {
  const clock = options.clock ?? testClock();
  const app = await renderApp({
    field: 'pharmacy',
    seed: {
      examId: 'ptce',
      examDate: options.examDate === undefined ? '2027-01-30' : options.examDate,
    },
    devContent: ptceDevContent,
    preloadDevContent: true,
    initialUrl: '/home',
    clock: clock.read,
    accessPolicy: options.policy ?? freeFormsOnlyPolicy,
  });
  expect(await screen.findByTestId('tab-home')).toBeTruthy();
  return { app, clock };
}

/** Home reads on focus: leave and come back. */
async function refocusHome() {
  await act(() => router.push('/paywall'));
  await act(() => router.dismissTo('/home'));
  expect(await screen.findByTestId('home-content')).toBeTruthy();
}

/** The plan's items as their accessibility labels, in order. */
function items(): string[] {
  const card = screen.getByTestId('home-plan');
  return within(card)
    .getAllByRole('button')
    .map((b) => b.props.accessibilityLabel as string)
    .filter((label) => label !== t.setDate && label !== t.qotdWaiting);
}
const count = () => screen.getByTestId('home-plan-count').props.children as string;

/** Practice answers checked at `at`, written straight to the log with ids of their own. */
function answerPractice(app: App, at: number, n: number, source: 'practice' | 'qotd' = 'practice') {
  const log = createPracticeRepository({ db: app.db });
  for (let i = 0; i < n; i += 1) {
    const saved = log.insert({
      id: `00000000-0000-4000-b000-${String(at % 1_000_000_000).padStart(9, '0')}${String(i).padStart(3, '0')}`,
      examId: 'ptce',
      questionId: QUESTIONS[i]!.id,
      selectedIndex: 0,
      isCorrect: true,
      answeredAt: at,
      source,
    });
    if (!saved.ok) throw new Error(JSON.stringify(saved));
  }
}

/** Submits Simulation 1, started at `at` (42 minutes long). */
function submitSimulation(app: App, clock: Clock, at: number) {
  const back = clock.read();
  clock.set(at);
  const id = seedSimulation(seedingService(app.db, clock), clock, { correct: 40 });
  clock.set(back);
  return id;
}

const practiseMeds = (n: number) => t.practice(n, 'Medications');
/**
 * After a seeded simulation (40 of 80 scored right) the weakest domain by D56 is Federal
 * Requirements (7 of 15, 47%; the others are 50% to 53%), so the focus moves there.
 */
const practiseFederal = (n: number) => t.practice(n, 'Federal Requirements');
const label = (text: string, done: boolean) => t.itemLabel(text, done);

describe("Today's plan: first day (4a, 4b)", () => {
  it('lists Take Simulation 1 and the practice goal, with x of y done and the date line', async () => {
    await openHome();
    expect(screen.getByText(t.title)).toBeTruthy();
    expect(items()).toEqual([label(t.take(1), false), label(practiseMeds(10), false)]);
    expect(count()).toBe('0 of 2 done');
    expect(screen.getByTestId('home-plan-ring').props.accessibilityLabel).toBe(t.ringLabel(0, 2));
    expect(screen.getByText(t.basedOnDate)).toBeTruthy();
    // Today's Question of the Day is not answered: a line points to it (not an item).
    expect(screen.getByRole('button', { name: t.qotdWaiting })).toBeTruthy();
    expect(screen.queryByTestId('home-plan-item-0-done')).toBeNull();
  });

  it('the practice item opens a Medications set; Take opens Simulation 1', async () => {
    const { app } = await openHome();
    await fireEvent.press(screen.getByTestId('home-plan-item-1'));
    await waitFor(() => expect(app.getPathname()).toBe('/practice/session'));
    expect(await screen.findByTestId('practice-session')).toBeTruthy();
    await act(() => router.dismissTo('/home'));
    await fireEvent.press(await screen.findByTestId('home-plan-item-0'));
    await waitFor(() => expect(app.getPathname()).toBe('/simulation/1'));
  });

  it('hides the Question of the Day line once it is answered', async () => {
    await openHome();
    await fireEvent.press(screen.getByTestId('home-qotd-option-0'));
    expect(await screen.findByTestId('home-qotd-result')).toBeTruthy();
    expect(screen.queryByTestId('home-plan-qotd')).toBeNull();
    // The Question of the Day does not count toward the practice goal.
    expect(items()).toContain(label(practiseMeds(10), false));
  });
});

describe('ticks (4a) and local midnight', () => {
  it('ticks practice after 10 answers today and the simulation once one is submitted today', async () => {
    const { app, clock } = await openHome();
    answerPractice(app, localTime(2026, 12, 15, 8), 9);
    await refocusHome();
    expect(count()).toBe('0 of 2 done');
    answerPractice(app, localTime(2026, 12, 15, 9), 1);
    await refocusHome();
    expect(items()).toEqual([label(t.take(1), false), label(practiseMeds(10), true)]);
    expect(screen.getByTestId('home-plan-item-1-done').props.children).toBe(t.done);
    expect(count()).toBe('1 of 2 done');

    submitSimulation(app, clock, localTime(2026, 12, 15, 8, 30));
    await refocusHome();
    expect(items()).toEqual([label(t.take(1), true), label(practiseFederal(10), true)]);
    expect(count()).toBe('2 of 2 done');
  });

  it('resets the ticks at local midnight; the simulation waits 7 days', async () => {
    const { app, clock } = await openHome();
    answerPractice(app, localTime(2026, 12, 15, 9), 10);
    submitSimulation(app, clock, localTime(2026, 12, 15, 8));
    clock.set(localTime(2026, 12, 15, 23, 59));
    await refocusHome();
    expect(count()).toBe('2 of 2 done');
    clock.set(localTime(2026, 12, 16, 0, 1));
    await refocusHome();
    // Submitted yesterday: inside the 7-day window, so no simulation item.
    expect(items()).toEqual([label(practiseFederal(10), false)]);
    expect(count()).toBe('0 of 1 done');
    // 6 days later (2026-12-21) it is still inside; 7 days later (2026-12-22) it is back.
    clock.set(localTime(2026, 12, 21, 10));
    await refocusHome();
    expect(items()).not.toContain(label(t.take(1), false));
    clock.set(localTime(2026, 12, 22, 10));
    await refocusHome();
    expect(items()[0]).toBe(label(t.take(1), false));
  });
});

describe('Finish Simulation N (4b)', () => {
  it('replaces Take while a simulation is in progress, and opens it', async () => {
    const { app, clock } = await openHome();
    const id = seedSimulation(seedingService(app.db, clock), clock, {
      correct: 10,
      unanswered: 70,
      inProgress: true,
    });
    await refocusHome();
    expect(items()[0]).toBe(label(t.finish(1), false));
    expect(items()).not.toContain(label(t.take(1), false));
    await fireEvent.press(screen.getByTestId('home-plan-item-0'));
    await waitFor(() => expect(app.getPathname()).toBe(`/exam/${id}`));
  });
});

describe('near the exam and full access (4b)', () => {
  it('asks full access for 20 questions, 30 within 14 days, and uses the 3-day simulation rule', async () => {
    const far = await openHome({ policy: fullAccess });
    expect(items()).toContain(label(practiseMeds(20), false));
    far.app.unmount();

    // The exam is 14 days away (2026-12-29): 30 questions, and a simulation 3 days ago is enough.
    const clock = testClock();
    const near = await openHome({ policy: fullAccess, examDate: '2026-12-29', clock });
    expect(items()).toEqual([label(t.take(1), false), label(practiseMeds(30), false)]);
    submitSimulation(near.app, clock, localTime(2026, 12, 13, 9)); // 2 days ago: inside 3 days
    await refocusHome();
    expect(items()).toEqual([label(practiseFederal(30), false)]);
    clock.set(localTime(2026, 12, 16, 10)); // now 3 days after it: outside 3 days
    await refocusHome();
    // Only Simulation 1's form is installed in the development content, so although it is
    // completed it is the lowest startable one and is offered again (the engine tests cover the
    // preference for one not completed).
    expect(items()[0]).toBe(label(t.take(1), false));
  });
});

describe('Review your due flashcards (4b)', () => {
  it('shows the due count, ticks when they are reviewed, and opens Flashcards', async () => {
    const { app, clock } = await openHome();
    const repo = createFlashcardRepository({ db: app.db });
    MED_CARDS.slice(0, 3).forEach((cardId, i) => {
      const saved = repo.insertReview({
        id: `00000000-0000-4000-a000-00000000000${i}`,
        examId: 'ptce',
        cardId,
        rating: 'good',
        reviewedAt: localTime(2026, 12, 14, 9),
        source: 'deck',
      });
      if (!saved.ok) throw new Error('review');
    });
    await refocusHome();
    expect(items()[2]).toBe(label(t.review(3), false));
    await fireEvent.press(screen.getByTestId('home-plan-item-2'));
    await waitFor(() => expect(app.getPathname()).toBe('/flashcards'));

    clock.set(localTime(2026, 12, 15, 11));
    MED_CARDS.slice(0, 3).forEach((cardId, i) => {
      const saved = repo.insertReview({
        id: `00000000-0000-4000-a000-00000000001${i}`,
        examId: 'ptce',
        cardId,
        rating: 'good',
        reviewedAt: localTime(2026, 12, 15, 10, 30),
        source: 'deck',
      });
      if (!saved.ok) throw new Error('review');
    });
    await act(() => router.dismissTo('/home'));
    await refocusHome();
    expect(items()[2]).toBe(label(t.review(3), true));
  });
});

describe('exam date states (4c)', () => {
  it('with no date: the plan plus a link to set one in Settings', async () => {
    const { app } = await openHome({ examDate: null });
    expect(items()).toEqual([label(t.take(1), false), label(practiseMeds(10), false)]);
    expect(screen.queryByText(t.basedOnDate)).toBeNull();
    await fireEvent.press(screen.getByTestId('home-plan-set-date'));
    await waitFor(() => expect(app.getPathname()).toBe('/settings'));
  });

  it('with a past date: says so and the plan continues', async () => {
    const clock = testClock();
    await openHome({ examDate: '2026-12-20', clock });
    clock.set(localTime(2026, 12, 21, 10)); // the date has passed
    await refocusHome();
    expect(screen.getByTestId('home-plan-date-passed').props.children).toBe(t.datePassed);
    expect(screen.queryByText(t.basedOnDate)).toBeNull();
    expect(items()).toEqual([label(t.take(1), false), label(practiseMeds(10), false)]);
  });
});

describe('Home order and the Question of the Day link (D60)', () => {
  /** The cards' test ids from top to bottom. */
  function order(): string[] {
    const cards = ['home-continue', 'home-plan', 'home-qotd', 'home-no-readiness'];
    const tree = JSON.stringify(screen.toJSON());
    return cards
      .map((id) => ({ id, at: tree.indexOf(`"testID":"${id}"`) }))
      .filter(({ at }) => at >= 0)
      .sort((a, b) => a.at - b.at)
      .map(({ id }) => id);
  }

  /** Presses the link with the card measured at `top` and returns what Home scrolled to. */
  async function pressLink(top: number) {
    const scrollTo = jest.spyOn(ScrollView.prototype as { scrollTo: () => void }, 'scrollTo');
    await fireEvent(screen.getByTestId('home-qotd-place'), 'layout', {
      nativeEvent: { layout: { x: 0, y: top, width: 300, height: 200 } },
    });
    await fireEvent.press(screen.getByTestId('home-plan-qotd'));
    const calls = [...scrollTo.mock.calls] as unknown[][];
    scrollTo.mockRestore();
    return calls;
  }

  it('with no simulation in progress: the plan is first, and its link scrolls to the card', async () => {
    await openHome();
    expect(order()).toEqual(['home-plan', 'home-qotd', 'home-no-readiness']);
    // The wording never says where the card is.
    expect(t.qotdWaiting).not.toMatch(/above|below/i);
    expect(await pressLink(420)).toEqual([[{ y: 420 - 16, animated: true }]]);
  });

  it('with a simulation in progress: Continue is first, and the link follows the card', async () => {
    const { app, clock } = await openHome();
    seedSimulation(seedingService(app.db, clock), clock, {
      correct: 10,
      unanswered: 70,
      inProgress: true,
    });
    await refocusHome();
    // Every development question is in the simulation, so no Question of the Day is eligible (D46):
    // no card, and no link to a card that is not there.
    expect(order()).toEqual(['home-continue', 'home-plan', 'home-no-readiness']);
    expect(screen.queryByTestId('home-plan-qotd')).toBeNull();
    await app.unmount();

    // With a real bank a question outside the simulation is eligible, and both cards show.
    const state: HomeState = {
      kind: 'ready',
      exam: ptceExamConfig,
      active: {
        kind: 'in_progress',
        number: 1,
        attemptId: 'a',
        endsAt: clock.read() + 60_000,
        answered: 20,
        total: 90,
      },
      readiness: null,
      canStartFirst: true,
      qotd: { question: QUESTIONS[0]!, answer: null },
      domains: null,
      streak: 0,
      plan: {
        items: [{ kind: 'finish_simulation', number: 1, attemptId: 'a', done: false }],
        done: 0,
        examDate: { kind: 'none' },
        qotdWaiting: true,
      },
    };
    await render(
      <Themed>
        <HomeCards
          state={state}
          now={clock.read()}
          onRetry={jest.fn()}
          onContinue={jest.fn()}
          onStartFirst={jest.fn()}
          onOpenPlanItem={jest.fn()}
        />
      </Themed>,
    );
    expect(order()).toEqual(['home-continue', 'home-plan', 'home-qotd', 'home-no-readiness']);
    expect(await pressLink(690)).toEqual([[{ y: 690 - 16, animated: true }]]);
  });
});
