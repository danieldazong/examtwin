import { describe, expect, it, jest } from '@jest/globals';
import { ptceExamConfig } from '@exams/ptce/exam.config';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import type { ExamConfig } from '@/config/schemas/examConfig';
import { pctTenths, readinessFor } from '@/engine';
import { resetFiveMinuteBanner } from '@/screens/exam/fiveMinuteBanner';
import { EXAM_KEEP_AWAKE_TAG } from '@/screens/exam/useExamKeepAwake';
import { averageTenths } from '@/screens/home/homeData';
import { readinessLook } from '@/screens/results/readinessView';
import { appStrings } from '@/strings';

import { ptceDevContent, testClock } from '../helpers/appServices';
import { keepAwakeActive, resetKeepAwake } from '../helpers/keepAwake';
import { captureHardwareBack } from './examHelpers';
import { renderApp } from './renderApp';
import { PTCE_FORM, PTCE_QUESTIONS } from './resultsFlow';

/*
 * PROMPT 014, step 4: the whole exam journey, driven like a user, on a fresh in-memory database
 * with a fake clock. It closes M4 in place of Maestro (moved to M10). Expected values are worked
 * out from the PTCE config and the development content, never typed in by hand.
 */

jest.useFakeTimers();
captureHardwareBack();

const PTCE = ptceExamConfig as ExamConfig;
const SCORED = PTCE.totalQuestions - PTCE.unscoredQuestions;
const r = appStrings.results;
const h = appStrings.home;
const EXAM_PATH = /^\/exam\/([0-9a-f-]{36})$/;
const MINUTE = 60_000;

/** The plan: answer the first 10 questions, right or wrong as listed, and flag two of them. */
const RIGHT = new Set([1, 2, 3, 5, 8, 10]);
const ANSWERED = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const FLAGGED = [4, 7];

const item = (position: number) => PTCE_FORM.items[position - 1]!;
const question = (position: number) => PTCE_QUESTIONS.get(item(position).questionId)!;
const chosen = (position: number) => {
  const q = question(position);
  return RIGHT.has(position) ? q.correct_index : (q.correct_index + 1) % q.options.length;
};

/** What the first simulation must score: scored questions only (position 10 is unscored). */
function expected() {
  const scoredRight = ANSWERED.filter((p) => !item(p).isPretest && RIGHT.has(p)).length;
  const tenths = pctTenths(scoredRight, SCORED);
  const domains = PTCE.domains.map((domain) => {
    const scored = PTCE_FORM.items.filter(
      (i) => !i.isPretest && PTCE_QUESTIONS.get(i.questionId)!.domain === domain.id,
    );
    const correct = scored.filter(
      (i) => ANSWERED.includes(i.position) && RIGHT.has(i.position),
    ).length;
    return { id: domain.id, correct, total: scored.length };
  });
  return { scoredRight, tenths, domains };
}

const press = async (testID: string) => fireEvent.press(await screen.findByTestId(testID));

async function answerPlanned() {
  for (const position of ANSWERED) {
    expect(screen.getByTestId('exam-question-of').props.children).toBe(
      appStrings.exam.questionOf(position, PTCE.totalQuestions),
    );
    await press(`exam-option-${chosen(position)}`);
    if (FLAGGED.includes(position)) await press('exam-flag');
    if (position < ANSWERED.length) await press('exam-next');
  }
}

async function submitFromGrid() {
  await press('exam-review');
  await press('grid-submit');
  await press('exam-submit-dialog-action');
}

describe('full exam journey (PROMPT 014, closes M4)', () => {
  it('first launch to a second simulation, across an app restart', async () => {
    resetFiveMinuteBanner();
    resetKeepAwake();
    const clock = testClock();
    const launch = (database?: Awaited<ReturnType<typeof renderApp>>) =>
      renderApp({
        field: 'pharmacy',
        devContent: ptceDevContent,
        clock: clock.read,
        ...(database === undefined ? {} : { database: { db: database.db, raw: database.raw } }),
      });

    // 1. First launch: the exam picker, with no step counter.
    const first = await launch();
    expect(await screen.findByText(appStrings.picker.title)).toBeTruthy();
    expect(first.getPathname()).toBe('/exam-picker');
    expect(screen.queryByText(/step\s*\d+\s*of\s*\d+/i)).toBeNull();

    // 2. Choose the PTCE: straight to Home, with the empty readiness state. Simulation 1 is not
    //    on the phone yet, so there is no button to start it (3h).
    await press(`exam-card-${PTCE.id}`);
    await fireEvent.press(screen.getByRole('button', { name: appStrings.picker.continue }));
    expect(await screen.findByTestId('home-no-readiness')).toBeTruthy();
    expect(first.getPathname()).toBe('/home');
    expect(screen.queryByTestId('home-start-first')).toBeNull();

    // 3. Load the development content through the real loader (Settings > Developer).
    await press('home-settings');
    await press('settings-load-dev');
    expect(await screen.findByText(/loaded/i)).toBeTruthy();
    await press('settings-back');
    expect(await screen.findByTestId('home-start-first')).toBeTruthy();

    // 4. Exams > Simulation 1 > Intro > Start.
    await press('tab-button-exams');
    await press('exams-row-1');
    await press('intro-start');
    await waitFor(() => expect(first.getPathname()).toMatch(EXAM_PATH));
    const firstId = EXAM_PATH.exec(first.getPathname())![1]!;
    expect(keepAwakeActive()).toEqual([EXAM_KEEP_AWAKE_TAG]);

    // 5. Answer 10 questions (a known mix of right and wrong), flag 2, then Leave.
    await answerPlanned();
    clock.set(clock.read() + 12 * MINUTE);
    await press('exam-close');
    await press('exam-leave-dialog-action');
    await waitFor(() => expect(first.getPathname()).toBe('/exams'));
    expect(keepAwakeActive()).toEqual([]);

    // 6. The app is closed and opened again on the same phone (same database).
    await first.unmount();
    const second = await launch(first);
    expect(await screen.findByTestId('home-continue')).toBeTruthy();
    expect(second.getPathname()).toBe('/home');
    expect(screen.getByTestId('home-continue').props.accessibilityLabel).toContain(
      `${ANSWERED.length} of ${PTCE.totalQuestions} answered`,
    );

    // 7. Continue opens the exam on the same question; the grid shows 10 answered, 2 flagged.
    await press('home-continue');
    await waitFor(() => expect(second.getPathname()).toBe(`/exam/${firstId}`));
    expect((await screen.findByTestId('exam-question-of')).props.children).toBe(
      appStrings.exam.questionOf(ANSWERED.length, PTCE.totalQuestions),
    );
    await press('exam-review');
    expect(screen.getByTestId('grid-counts').props.children).toBe(
      appStrings.grid.counts(
        ANSWERED.length,
        PTCE.totalQuestions - ANSWERED.length,
        FLAGGED.length,
      ),
    );

    // 8. Submit with the confirmation.
    await press('grid-submit');
    await press('exam-submit-dialog-action');
    await waitFor(() => expect(second.getPathname()).toBe(`/results/${firstId}`));
    expect(keepAwakeActive()).toEqual([]);

    // 9. Results: the exact score, "x of 80", readiness and every domain's counts.
    const want = expected();
    expect(await screen.findByTestId('results-score')).toHaveTextContent(r.percent(want.tenths));
    expect(screen.getByTestId('results-correct-of')).toHaveTextContent(
      r.correctOf(want.scoredRight, SCORED),
    );
    const look = readinessLook(readinessFor(want.tenths / 10, PTCE.readinessBands));
    expect(screen.getByText(r.readiness(look.label))).toBeTruthy();
    for (const domain of want.domains) {
      const row = screen.getByTestId(`results-domain-${domain.id}`);
      expect(within(row).getByText(r.domainValue(domain.correct, domain.total))).toBeTruthy();
    }

    // 10. Open a domain: its subtopic breakdown comes first.
    const opened = want.domains[0]!.id;
    await press(`results-domain-${opened}`);
    expect(await screen.findByTestId(`subtopics-domain-${opened}`)).toBeTruthy();
    await press('subtopics-back');

    // 11. Answer review: each filter shows exactly the expected questions.
    await press('results-review');
    expect(await screen.findByTestId('review-list')).toBeTruthy();
    const listed = () =>
      screen
        .queryAllByTestId(/^review-item-\d+$/)
        .map((node) => Number(String(node.props.testID).slice('review-item-'.length)));
    const all = PTCE_FORM.items.map((i) => i.position);
    const filters: Record<string, readonly number[]> = {
      incorrect: ANSWERED.filter((p) => !RIGHT.has(p)),
      unanswered: all.filter((p) => !ANSWERED.includes(p)),
      flagged: FLAGGED,
      all,
    };
    for (const [filter, positions] of Object.entries(filters)) {
      await press(`review-filter-${filter}`);
      expect(listed()).toEqual(positions);
    }

    // 12. Retake from Exams: Intro > Start > submit straight away.
    await act(async () => {
      await fireEvent.press(screen.getByTestId('review-back'));
    });
    await press('results-back-to-exams');
    await waitFor(() => expect(second.getPathname()).toBe('/exams'));
    await press('exams-retake-1');
    await press('intro-start');
    await waitFor(() => expect(second.getPathname()).toMatch(EXAM_PATH));
    const secondId = EXAM_PATH.exec(second.getPathname())![1]!;
    expect(secondId).not.toBe(firstId);
    clock.set(clock.read() + 3 * MINUTE);
    await submitFromGrid();
    await waitFor(() => expect(second.getPathname()).toBe(`/results/${secondId}`));
    const retakeTenths = pctTenths(0, SCORED);
    expect(await screen.findByTestId('results-score')).toHaveTextContent(r.percent(retakeTenths));

    // 13. Home: readiness from both simulations, with the exact integer average.
    await press('results-back-to-exams');
    await press('tab-button-home');
    const average = averageTenths([retakeTenths, want.tenths])!;
    expect(await screen.findByTestId('home-readiness-based-on')).toHaveTextContent(h.basedOn(2));
    expect(screen.getByTestId('home-readiness-percent')).toHaveTextContent(r.percent(average));
    expect(screen.queryByTestId('home-continue')).toBeNull();
    expect(keepAwakeActive()).toEqual([]);
  });
});
