import { describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactElement } from 'react';
import { AccessibilityInfo } from 'react-native';

import devForm from '@exams/ptce/dev/dev-form-1.json';
import { ptceExamConfig } from '@exams/ptce/exam.config';
import type { OptionButtonProps } from '@/components/OptionButton';
import { appStrings } from '@/strings';

import { rows } from '../data/testDb';
import { testClock } from '../helpers/appServices';
import { captureHardwareBack, leaveExam, pressBack, tick } from './examHelpers';
import { examsRow, openExams } from './examsFlow';

/*
 * The question screen (PROMPT 012, steps 2 to 4) over the shipped PTCE config and its development
 * content: 90 questions, 110 minutes, calculator allowed. Fake timers keep the 1-second timer
 * inside each test; the clock is moved by hand (D29).
 */

// Counts OptionButton renders, to prove the timer's ticks do not re-render the question (2g).
const mockOptionRenders = { count: 0 };
jest.mock('@/components/OptionButton', () => {
  const actual = jest.requireActual<{
    OptionButton: (props: OptionButtonProps) => ReactElement;
  }>('@/components/OptionButton');
  return {
    ...actual,
    OptionButton: (props: OptionButtonProps) => {
      mockOptionRenders.count += 1;
      return actual.OptionButton(props);
    },
  };
});

jest.useFakeTimers();
captureHardwareBack();

const e = appStrings.exam;
const MINUTE = 60_000;
const EXAM_PATH = /^\/exam\/([0-9a-f-]{36})$/;
const HIDDEN = { includeHiddenElements: true } as const;

type App = Awaited<ReturnType<typeof openExams>>;

interface StoredAnswer {
  readonly selectedIndex: number | null;
  readonly flagged: boolean;
}
function stored(app: App, id: string) {
  const row = rows(
    app.raw,
    'SELECT status, current_position, session_json FROM attempts WHERE id = ?',
    [id],
  )[0]!;
  const session = JSON.parse(String(row.session_json)) as {
    answers: StoredAnswer[];
    endsAt: number;
  };
  return { status: row.status, position: row.current_position, session };
}

async function startExam() {
  const clock = testClock();
  const app = await openExams({ devContent: true, clock: clock.read });
  await fireEvent.press(examsRow(1));
  await fireEvent.press(await screen.findByTestId('intro-start'));
  await waitFor(() => expect(app.getPathname()).toMatch(EXAM_PATH));
  expect(await screen.findByTestId('exam-question')).toBeTruthy();
  const id = EXAM_PATH.exec(app.getPathname())![1]!;
  return { app, clock, id };
}

const questionOf = () => screen.getByTestId('exam-question-of').props.children as string;
const timerText = () => screen.getByTestId('exam-timer-text').props.children as string;
const option = (i: number) => screen.getByTestId(`exam-option-${i}`);
const checked = (i: number) => option(i).props.accessibilityState.checked as boolean;

describe('question screen layout (2b)', () => {
  it('shows the header, timer, flag, stem, four options and the footer', async () => {
    await startExam();
    expect(questionOf()).toBe(e.questionOf(1, ptceExamConfig.totalQuestions));
    expect(timerText()).toBe('1:50:00');
    expect(screen.getByTestId('exam-flag-text').props.children).toBe(e.flag);
    expect(String(screen.getByTestId('exam-stem').props.children).length).toBeGreaterThan(0);
    for (const i of [0, 1, 2, 3]) expect(checked(i)).toBe(false);
    expect(screen.queryByTestId('exam-option-4')).toBeNull();
    expect(screen.getByTestId('exam-previous')).toBeTruthy();
    expect(screen.getByTestId('exam-calculator')).toBeTruthy();
    expect(screen.getByTestId('exam-review')).toBeTruthy();
    expect(screen.getByTestId('exam-next')).toBeTruthy();
    // The footer sits inside the safe area, above the home indicator (PROMPT 012.2).
    expect(screen.getByTestId('exam-screen').props.edges).toMatchObject({ bottom: 'additive' });
    expect(screen.getByTestId('exam-footer')).toBeTruthy();
    expect(screen.getByTestId('exam-progress').props.accessibilityLabel).toBe(e.questionOf(1, 90));
  });
});

describe('answering (2c, 4a)', () => {
  it('saves a selection at once; tapping it again keeps it; Clear answer removes it', async () => {
    const { app, id } = await startExam();
    await fireEvent.press(option(2));
    expect(checked(2)).toBe(true);
    expect(stored(app, id).session.answers[0]!.selectedIndex).toBe(2);

    await fireEvent.press(option(2));
    expect(checked(2)).toBe(true);
    expect(stored(app, id).session.answers[0]!.selectedIndex).toBe(2);

    await fireEvent.press(option(0));
    expect([checked(0), checked(2)]).toEqual([true, false]);
    expect(stored(app, id).session.answers[0]!.selectedIndex).toBe(0);

    await fireEvent.press(screen.getByTestId('exam-clear'));
    expect([0, 1, 2, 3].map(checked)).toEqual([false, false, false, false]);
    expect(stored(app, id).session.answers[0]!.selectedIndex).toBeNull();
    expect(screen.queryByTestId('exam-clear')).toBeNull();
  });

  it('never shows whether an answer is correct', async () => {
    await startExam();
    for (const i of [0, 1, 2, 3]) {
      await fireEvent.press(option(i));
      expect(screen.queryByTestId(`exam-option-${i}-correct-icon`, HIDDEN)).toBeNull();
      expect(screen.queryByTestId(`exam-option-${i}-incorrect-icon`, HIDDEN)).toBeNull();
    }
    expect(screen.queryByText(/correct|explanation|unscored/i)).toBeNull();
  });
});

describe('unscored questions are not identified (PTCB guidebook, PROMPT 026.1)', () => {
  /**
   * Every testID and every text of the exam screen, with numbers blanked so positions compare equal.
   * Only the exam screen: the Exam Intro under it states the general rule, which names no question.
   */
  function visible(): { ids: string[]; words: string[] } {
    const ids: string[] = [];
    const words: string[] = [];
    const walk = (node: unknown): void => {
      if (node === null || node === undefined) return;
      if (typeof node === 'string') {
        words.push(node);
        return;
      }
      if (Array.isArray(node)) {
        node.forEach(walk);
        return;
      }
      const el = node as { props?: Record<string, unknown>; children?: unknown; type?: unknown };
      const props = el.props ?? {};
      if (typeof props.testID === 'string') ids.push(props.testID.replace(/[0-9]+/g, '#'));
      for (const key of ['accessibilityLabel', 'accessibilityHint']) {
        if (typeof props[key] === 'string') words.push(props[key]);
      }
      walk(el.children);
    };
    const root = screen.getByTestId('exam-screen');
    const toTree = (n: typeof root): unknown => ({
      props: n.props,
      children: n.children.map((c) => (typeof c === 'string' ? c : toTree(c))),
    });
    walk(toTree(root));
    return { ids: ids.sort(), words };
  }
  // In PTCE-DEV-1, position 10 is unscored and position 9 is scored.
  const PRETEST = 10;
  const SCORED = 9;
  const isPretest = (position: number) =>
    devForm.items.find((item) => item.position === position)!.isPretest;

  it('uses one unscored and one scored position of the development form', () => {
    expect([isPretest(PRETEST), isPretest(SCORED)]).toEqual([true, false]);
  });
  const TELLS = /pretest|unscored|not scored|not counted|experimental/i;

  it('a pretest question looks like a scored one: same parts, no word that tells', async () => {
    await startExam();
    const seen: Record<number, string[]> = {};
    for (const position of [SCORED, PRETEST]) {
      await fireEvent.press(screen.getByTestId('exam-review'));
      await fireEvent.press(screen.getByTestId(`grid-cell-${position}`));
      expect(questionOf()).toBe(e.questionOf(position, 90));
      const { ids, words } = visible();
      expect(ids).toEqual(expect.arrayContaining(['exam-stem', 'exam-option-#', 'exam-flag']));
      expect(words.filter((w) => TELLS.test(w))).toEqual([]);
      seen[position] = ids;
    }
    expect(seen[PRETEST]).toEqual(seen[SCORED]);
  });

  it('the review grid shows pretest and scored cells the same way', async () => {
    await startExam();
    await fireEvent.press(screen.getByTestId('exam-review'));
    const label = (position: number) =>
      String(screen.getByTestId(`grid-cell-${position}`).props.accessibilityLabel).replace(
        /[0-9]+/g,
        '#',
      );
    expect(label(PRETEST)).toBe(label(SCORED));
    const grid = visible();
    expect(grid.ids).toContain('grid-cell-#');
    expect(grid.words.filter((w) => TELLS.test(w))).toEqual([]);
  });
});

describe('flag (2d)', () => {
  it('changes both the icon and the label, and is saved', async () => {
    const { app, id } = await startExam();
    expect(screen.getByTestId('exam-flag-icon-off', HIDDEN)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('exam-flag'));
    expect(screen.getByTestId('exam-flag-text').props.children).toBe(e.flagged);
    expect(screen.getByTestId('exam-flag-icon-on', HIDDEN)).toBeTruthy();
    expect(screen.getByTestId('exam-flag').props.accessibilityState.checked).toBe(true);
    expect(screen.getByTestId('exam-flag').props.accessibilityLabel).toBe(e.unflagLabel);
    expect(stored(app, id).session.answers[0]!.flagged).toBe(true);

    await fireEvent.press(screen.getByTestId('exam-flag'));
    expect(screen.getByTestId('exam-flag-text').props.children).toBe(e.flag);
    expect(stored(app, id).session.answers[0]!.flagged).toBe(false);
  });
});

describe('navigation (2e)', () => {
  it('moves with Next and Previous, saving the question; Previous is disabled on question 1', async () => {
    const { app, id } = await startExam();
    expect(screen.getByTestId('exam-previous').props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByTestId('exam-next'));
    expect(questionOf()).toBe(e.questionOf(2, 90));
    expect(stored(app, id).position).toBe(2);
    expect(screen.getByTestId('exam-previous').props.accessibilityState.disabled).toBe(false);
    await fireEvent.press(screen.getByTestId('exam-previous'));
    expect(questionOf()).toBe(e.questionOf(1, 90));
    expect(stored(app, id).position).toBe(1);
  });

  it('opens the review grid from Next on the last question', async () => {
    const { app, id } = await startExam();
    await fireEvent.press(screen.getByTestId('exam-review'));
    await fireEvent.press(screen.getByTestId('grid-cell-90'));
    expect(questionOf()).toBe(e.questionOf(90, 90));
    expect(stored(app, id).position).toBe(90);
    await fireEvent.press(screen.getByTestId('exam-next'));
    expect(screen.getByTestId('review-grid')).toBeTruthy();
    expect(stored(app, id).position).toBe(90);
  });
});

describe('leaving (2f)', () => {
  it('asks first: Stay keeps the exam open, Leave goes to Exams with it in progress', async () => {
    const { app, id } = await startExam();
    expect(await pressBack()).toBe(true);
    expect(screen.getByTestId('exam-leave-dialog')).toBeTruthy();
    expect(screen.getByText(e.leaveTitle)).toBeTruthy();
    expect(screen.getByText(e.leaveMessage)).toBeTruthy();
    expect(screen.getByTestId('exam-leave-dialog-safe').props.accessibilityLabel).toBe(e.stay);

    await fireEvent.press(screen.getByTestId('exam-leave-dialog-safe'));
    expect(screen.queryByTestId('exam-leave-dialog')).toBeNull();
    expect(app.getPathname()).toBe(`/exam/${id}`);

    await leaveExam(app.getPathname);
    await waitFor(() =>
      expect(examsRow(1).props.accessibilityLabel).toBe(
        'Simulation 1, in progress, 110 minutes left, 0 of 90 answered',
      ),
    );
    expect(stored(app, id).status).toBe('in_progress');
  });

  it('goes from the grid back to the question with Android back, without the dialog', async () => {
    await startExam();
    await fireEvent.press(screen.getByTestId('exam-review'));
    expect(await pressBack()).toBe(true);
    expect(screen.getByTestId('exam-question')).toBeTruthy();
    expect(screen.queryByTestId('exam-leave-dialog')).toBeNull();
  });
});

describe('timer on the screen (2g, 3)', () => {
  it('counts down from the clock and re-renders only the timer each second', async () => {
    const { clock } = await startExam();
    const renders = mockOptionRenders.count;
    // The mock is live: the four options rendered at least once.
    expect(renders).toBeGreaterThanOrEqual(4);
    for (let i = 1; i <= 5; i += 1) {
      clock.set(clock.read() + 1000);
      await tick();
    }
    expect(timerText()).toBe('1:49:55');
    expect(mockOptionRenders.count).toBe(renders);
  });

  it('warns with an icon at 10 minutes, shows the 5-minute banner once, announces 10/5/1', async () => {
    const announce = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => undefined);
    const { app, id, clock } = await startExam();
    const endsAt = stored(app, id).session.endsAt;
    const at = async (minutesLeft: number) => {
      clock.set(endsAt - minutesLeft * MINUTE);
      await tick();
    };
    await at(10.5);
    expect(screen.queryByTestId('exam-timer-warning-icon', HIDDEN)).toBeNull();
    await at(10);
    expect(screen.getByTestId('exam-timer-warning-icon', HIDDEN)).toBeTruthy();
    expect(screen.queryByTestId('exam-five-minutes')).toBeNull();
    await at(5);
    expect(screen.getByTestId('exam-five-minutes')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('exam-five-minutes-dismiss'));
    await at(4);
    await at(1);
    await at(0.5);
    expect(screen.queryByTestId('exam-five-minutes')).toBeNull();
    expect(announce.mock.calls.map((call) => call[0])).toEqual([
      '10 minutes remaining.',
      '5 minutes remaining.',
      '1 minute remaining.',
    ]);
  });

  it('auto-submits exactly once at zero, even over two ticks, and shows Time ran out', async () => {
    const { app, id, clock } = await startExam();
    await fireEvent.press(option(1));
    clock.set(stored(app, id).session.endsAt);
    await tick();
    await tick();
    await waitFor(() => expect(app.getPathname()).toBe(`/results/${id}`));
    expect((await screen.findByTestId('results-time-ran-out')).props.accessibilityLabel).toBe(
      appStrings.results.timeRanOut,
    );
    expect(screen.getByTestId('results-title').props.children).toBe(appStrings.results.title(1));
    expect(stored(app, id).status).toBe('expired_submitted');
    expect(stored(app, id).session.answers[0]!.selectedIndex).toBe(1);
    const queued = rows(app.raw, "SELECT payload_json FROM outbox WHERE entity <> 'profile'").map(
      (row) => (JSON.parse(String(row.payload_json)) as { status: string }).status,
    );
    expect(queued).toEqual(['expired_submitted']);
    await tick();
    expect(app.getPathname()).toBe(`/results/${id}`);
  });

  it('auto-submits once when the time ran out while the app was in the background', async () => {
    const { app, id, clock } = await startExam();
    clock.set(stored(app, id).session.endsAt + 20 * MINUTE);
    await tick(5000);
    await waitFor(() => expect(app.getPathname()).toBe(`/results/${id}`));
    expect(stored(app, id).status).toBe('expired_submitted');
  });
});

describe('restore (4c)', () => {
  it('reopens on the same question with the same answers and flags, minus the time away', async () => {
    const { app, id, clock } = await startExam();
    await fireEvent.press(option(3));
    await fireEvent.press(screen.getByTestId('exam-next'));
    await fireEvent.press(screen.getByTestId('exam-flag'));
    await fireEvent.press(screen.getByTestId('exam-next'));
    await fireEvent.press(option(1));
    await leaveExam(app.getPathname);

    clock.set(clock.read() + 10 * MINUTE);
    await act(() => router.push(`/exam/${id}`));
    expect(await screen.findByTestId('exam-question')).toBeTruthy();
    expect(questionOf()).toBe(e.questionOf(3, 90));
    expect(checked(1)).toBe(true);
    expect(timerText()).toBe('1:40:00');
    await fireEvent.press(screen.getByTestId('exam-previous'));
    expect(screen.getByTestId('exam-flag-text').props.children).toBe(e.flagged);
    await fireEvent.press(screen.getByTestId('exam-previous'));
    expect(checked(3)).toBe(true);
  });

  it('submits an attempt whose time ran out while it was closed, as soon as it opens', async () => {
    const { app, id, clock } = await startExam();
    await leaveExam(app.getPathname);
    clock.set(stored(app, id).session.endsAt + MINUTE);
    await act(() => router.push(`/exam/${id}`));
    await waitFor(() => expect(app.getPathname()).toBe(`/results/${id}`));
    expect((await screen.findByTestId('results-time-ran-out')).props.accessibilityLabel).toBe(
      appStrings.results.timeRanOut,
    );
    expect(screen.getByTestId('results-title').props.children).toBe(appStrings.results.title(1));
    expect(stored(app, id).status).toBe('expired_submitted');
  });

  it('shows a finished attempt as results, not as questions', async () => {
    const { app, id, clock } = await startExam();
    clock.set(stored(app, id).session.endsAt);
    await tick();
    await waitFor(() => expect(app.getPathname()).toBe(`/results/${id}`));
    await act(() => router.push(`/exam/${id}`));
    await waitFor(() => expect(screen.queryByTestId('exam-question')).toBeNull());
    expect(screen.getByTestId('results-title')).toBeTruthy();
  });
});

describe('save failure (4b)', () => {
  const block = (app: App) =>
    app.raw.run(
      `CREATE TRIGGER no_attempt_update BEFORE UPDATE ON attempts BEGIN SELECT RAISE(ABORT, 'x'); END;`,
    );
  const unblock = (app: App) => app.raw.run('DROP TRIGGER no_attempt_update');

  it('keeps the change in memory with a small banner, and saves it with the next action', async () => {
    const { app, id } = await startExam();
    block(app);
    await fireEvent.press(option(2));
    expect(screen.getByTestId('exam-save-failed')).toBeTruthy();
    expect(screen.getByText(e.saveFailed)).toBeTruthy();
    expect(checked(2)).toBe(true);
    expect(stored(app, id).session.answers[0]!.selectedIndex).toBeNull();

    // Still failing: both changes stay in memory and the screen keeps working.
    await fireEvent.press(screen.getByTestId('exam-flag'));
    expect(screen.getByTestId('exam-flag-text').props.children).toBe(e.flagged);
    expect(stored(app, id).session.answers[0]!.flagged).toBe(false);

    unblock(app);
    await fireEvent.press(screen.getByTestId('exam-next'));
    expect(screen.queryByTestId('exam-save-failed')).toBeNull();
    expect(stored(app, id).session.answers[0]).toMatchObject({ selectedIndex: 2, flagged: true });
    expect(stored(app, id).position).toBe(2);
  });

  it('asks to Retry, Leave anyway or Stay while a change is unsaved (D39)', async () => {
    const { app, id } = await startExam();
    block(app);
    await fireEvent.press(option(0));
    expect(await pressBack()).toBe(true);
    expect(screen.getByTestId('exam-leave-dialog-message').props.children).toBe(e.unsavedMessage);
    await fireEvent.press(screen.getByTestId('exam-leave-dialog-retry'));
    expect(screen.getByTestId('exam-leave-dialog-error').props.children).toBe(e.retryFailed);
    expect(app.getPathname()).toBe(`/exam/${id}`);

    unblock(app);
    await fireEvent.press(screen.getByTestId('exam-leave-dialog-retry'));
    await waitFor(() => expect(app.getPathname()).toBe('/exams'));
    expect(stored(app, id).session.answers[0]!.selectedIndex).toBe(0);
  });
});

describe('unknown attempts (2a)', () => {
  it('shows an error state for an id that is not an attempt', async () => {
    const app = await openExams({ devContent: true });
    await act(() => router.push('/exam/00000000-0000-4000-8000-0000000000aa'));
    expect(await screen.findByTestId('exam-not-found')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: e.backToExams }));
    await waitFor(() => expect(app.getPathname()).toBe('/exams'));
  });
});
