import { describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import type { AccessPolicy } from '@/data/services/accessPolicy';
import { appStrings } from '@/strings';
import { lightColors } from '@/theme/tokens';

import { fakeBank } from '../data/fixtures';
import { rows } from '../data/testDb';
import { contrastRatio } from '../helpers/contrast';
import { testClock } from '../helpers/appServices';
import { captureHardwareBack } from './examHelpers';
import { examsRow, openExams } from './examsFlow';
import { renderApp } from './renderApp';

/* The review grid and submitting (PROMPT 012, steps 5 and 6). */

jest.useFakeTimers();
captureHardwareBack();

const g = appStrings.grid;
const e = appStrings.exam;
const EXAM_PATH = /^\/exam\/([0-9a-f-]{36})$/;
const HIDDEN = { includeHiddenElements: true } as const;

type App = Awaited<ReturnType<typeof renderApp>>;

async function startPtce() {
  const app = await openExams({ devContent: true, clock: testClock().read });
  await fireEvent.press(examsRow(1));
  await fireEvent.press(await screen.findByTestId('intro-start'));
  await waitFor(() => expect(app.getPathname()).toMatch(EXAM_PATH));
  expect(await screen.findByTestId('exam-question')).toBeTruthy();
  return { app, id: EXAM_PATH.exec(app.getPathname())![1]! };
}

const cell = (n: number) => screen.getByTestId(`grid-cell-${n}`);
const circle = (n: number) =>
  screen.getByTestId(`grid-cell-${n}-circle`).props.style as {
    borderStyle: string;
    backgroundColor: string;
    width: number;
    height: number;
  };
const cellCount = () => screen.queryAllByTestId(/^grid-cell-\d+$/).length;
const status = (app: App, id: string) =>
  rows(app.raw, 'SELECT status FROM attempts WHERE id = ?', [id])[0]!.status;

/** Answers 1, flags 2 (unanswered), answers and flags 3, and stays on 3. */
async function mixedAnswers() {
  await fireEvent.press(screen.getByTestId('exam-option-0'));
  await fireEvent.press(screen.getByTestId('exam-next'));
  await fireEvent.press(screen.getByTestId('exam-flag'));
  await fireEvent.press(screen.getByTestId('exam-next'));
  await fireEvent.press(screen.getByTestId('exam-option-1'));
  await fireEvent.press(screen.getByTestId('exam-flag'));
  await fireEvent.press(screen.getByTestId('exam-review'));
  expect(screen.getByTestId('review-grid')).toBeTruthy();
}

describe('review grid (5)', () => {
  it('shows every question with its state, the current one, and the counts', async () => {
    await startPtce();
    await mixedAnswers();
    expect(cellCount()).toBe(90);
    expect(cell(1).props.accessibilityLabel).toBe('Question 1, answered');
    expect(cell(2).props.accessibilityLabel).toBe('Question 2, unanswered, flagged');
    expect(cell(3).props.accessibilityLabel).toBe(
      'Question 3, answered, flagged, current question',
    );
    expect(cell(4).props.accessibilityLabel).toBe('Question 4, unanswered');

    expect(circle(1).backgroundColor).toBe(lightColors.primary);
    expect(circle(4).borderStyle).toBe('dashed');
    expect(circle(1).borderStyle).toBe('solid');
    expect(screen.queryByTestId('grid-cell-1-flag', HIDDEN)).toBeNull();
    expect(screen.getByTestId('grid-cell-2-flag', HIDDEN)).toBeTruthy();
    expect(screen.getByTestId('grid-cell-3-flag', HIDDEN)).toBeTruthy();
    expect(screen.getByTestId('grid-cell-3-current', HIDDEN)).toBeTruthy();
    expect(screen.queryByTestId('grid-cell-1-current', HIDDEN)).toBeNull();

    expect(screen.getByTestId('grid-counts').props.children).toBe(g.counts(2, 88, 2));
    expect(screen.getByText(g.title)).toBeTruthy();
    expect(screen.getByTestId('exam-timer')).toBeTruthy();
  });

  it('gives every cell a 44 pt target', async () => {
    await startPtce();
    await fireEvent.press(screen.getByTestId('exam-review'));
    expect(circle(1).width).toBeGreaterThanOrEqual(44);
    expect(circle(1).height).toBeGreaterThanOrEqual(44);
  });

  it('marks unanswered with a second cue, because its border is below 3:1 (D28)', async () => {
    // The design's border colour is decorative only on white...
    expect(contrastRatio(lightColors.outlineStrong, lightColors.surfaceCard)).toBeLessThan(3);
    await startPtce();
    await fireEvent.press(screen.getByTestId('exam-review'));
    // ...so unanswered also has a dashed border, a legend entry and a spoken state.
    expect(circle(1).borderStyle).toBe('dashed');
    expect(screen.getByTestId('grid-legend-unanswered')).toBeTruthy();
    expect(
      within(screen.getByTestId('grid-legend-unanswered')).getByText(g.unanswered),
    ).toBeTruthy();
    expect(cell(1).props.accessibilityLabel).toContain('unanswered');
    // The number itself and the answered state meet the text minimum.
    expect(
      contrastRatio(lightColors.onSurfaceVariant, lightColors.surfaceCard),
    ).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(lightColors.onPrimary, lightColors.primary)).toBeGreaterThanOrEqual(4.5);
  });

  it('filters All, Unanswered and Flagged', async () => {
    await startPtce();
    await mixedAnswers();
    await fireEvent.press(screen.getByTestId('grid-filter-unanswered'));
    expect(cellCount()).toBe(88);
    expect(screen.queryByTestId('grid-cell-1')).toBeNull();
    expect(screen.getByTestId('grid-filter-unanswered').props.accessibilityState.selected).toBe(
      true,
    );
    await fireEvent.press(screen.getByTestId('grid-filter-flagged'));
    expect(screen.queryAllByTestId(/^grid-cell-\d+$/).map((c) => c.props.testID)).toEqual([
      'grid-cell-2',
      'grid-cell-3',
    ]);
    await fireEvent.press(screen.getByTestId('grid-filter-all'));
    expect(cellCount()).toBe(90);
  });

  it('says so when no question matches a filter', async () => {
    await startPtce();
    await fireEvent.press(screen.getByTestId('exam-review'));
    await fireEvent.press(screen.getByTestId('grid-filter-flagged'));
    expect(screen.getByTestId('grid-empty')).toBeTruthy();
  });

  it('opens a question from its cell, and goes back without moving', async () => {
    const { app, id } = await startPtce();
    await fireEvent.press(screen.getByTestId('exam-review'));
    await fireEvent.press(screen.getByTestId('grid-back'));
    expect(screen.getByTestId('exam-question-of').props.children).toBe(e.questionOf(1, 90));
    await fireEvent.press(screen.getByTestId('exam-review'));
    await fireEvent.press(cell(50));
    expect(screen.getByTestId('exam-question-of').props.children).toBe(e.questionOf(50, 90));
    expect(
      rows(app.raw, 'SELECT current_position FROM attempts WHERE id = ?', [id])[0]!
        .current_position,
    ).toBe(50);
  });
});

describe('submitting (6)', () => {
  it('confirms with the counts; Keep reviewing changes nothing', async () => {
    const { app, id } = await startPtce();
    await mixedAnswers();
    await fireEvent.press(screen.getByTestId('grid-submit'));
    expect(screen.getByText(g.submitTitle)).toBeTruthy();
    expect(screen.getByTestId('exam-submit-dialog-message').props.children).toBe(
      'You have 88 unanswered questions and 2 flagged questions. Submit anyway?',
    );
    expect(screen.getByTestId('exam-submit-dialog-safe').props.accessibilityLabel).toBe(
      g.keepReviewing,
    );
    await fireEvent.press(screen.getByTestId('exam-submit-dialog-safe'));
    expect(screen.queryByTestId('exam-submit-dialog')).toBeNull();
    expect(status(app, id)).toBe('in_progress');
  });

  it('submits once on a double tap, queues the snapshot, and Exams shows it completed', async () => {
    const { app, id } = await startPtce();
    await fireEvent.press(screen.getByTestId('exam-review'));
    await fireEvent.press(screen.getByTestId('grid-submit'));
    const confirm = screen.getByTestId('exam-submit-dialog-action');
    await fireEvent.press(confirm);
    await fireEvent.press(confirm);
    await waitFor(() => expect(app.getPathname()).toBe(`/results/${id}`));

    const attempts = rows(app.raw, 'SELECT id, status, submitted_at FROM attempts');
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({ id, status: 'submitted' });
    const queued = rows(app.raw, "SELECT payload_json FROM outbox WHERE entity <> 'profile'").map(
      (row) => (JSON.parse(String(row.payload_json)) as { status: string }).status,
    );
    expect(queued).toEqual(['submitted']);

    // PROMPT 013: the results of this attempt replace the placeholder.
    expect((await screen.findByTestId('results-title')).props.children).toBe(
      appStrings.results.title(1),
    );
    expect(screen.getByTestId('results-score').props.children).toBe('0.0%');
    expect(screen.queryByTestId('results-time-ran-out')).toBeNull();
    await fireEvent.press(screen.getByTestId('results-back-to-exams'));
    await waitFor(() => expect(app.getPathname()).toBe('/exams'));
    await waitFor(() =>
      expect(examsRow(1).props.accessibilityLabel).toBe(
        'Simulation 1, completed, 0%, Not ready yet, 0 of 110 minutes used, 1 attempt',
      ),
    );
  });

  it('asks plainly when every question is answered and none is flagged', async () => {
    const bank = fakeBank();
    const app = await renderApp({
      seed: { examId: 'fake' },
      devContent: {
        fake: {
          questions: bank.questions.map((q) => ({ ...q, status: 'draft', reviewed_by: '' })),
          forms: bank.forms.slice(0, 1),
        },
      },
      preloadDevContent: true,
      accessPolicy: {
        canStartForm: () => ({ allowed: true }),
        canAccessSimulation: () => ({ allowed: true }),
      } satisfies AccessPolicy,
      initialUrl: '/exams',
    });
    expect(await screen.findByTestId('tab-exams')).toBeTruthy();
    await act(() => router.push('/simulation/1'));
    await fireEvent.press(await screen.findByTestId('intro-start'));
    expect(await screen.findByTestId('exam-question')).toBeTruthy();
    // The fake exam does not allow a calculator: no calculator button.
    expect(screen.queryByTestId('exam-calculator')).toBeNull();
    const total = Number(
      /of (\d+)$/.exec(screen.getByTestId('exam-question-of').props.children)![1],
    );
    for (let n = 1; n <= total; n += 1) {
      await fireEvent.press(screen.getByTestId('exam-option-0'));
      await fireEvent.press(screen.getByTestId('exam-next'));
    }
    expect(screen.getByTestId('review-grid')).toBeTruthy();
    expect(screen.getByTestId('grid-counts').props.children).toBe(g.counts(total, 0, 0));
    await fireEvent.press(screen.getByTestId('grid-submit'));
    expect(screen.getByTestId('exam-submit-dialog-message').props.children).toBe(g.submitMessage);
    await fireEvent.press(screen.getByTestId('exam-submit-dialog-action'));
    await waitFor(() => expect(app.getPathname()).toMatch(/^\/results\//));
  });

  it('keeps the exam open with a message when submitting fails', async () => {
    const { app, id } = await startPtce();
    app.raw.run(
      `CREATE TRIGGER no_attempt_update BEFORE UPDATE ON attempts BEGIN SELECT RAISE(ABORT, 'x'); END;`,
    );
    await fireEvent.press(screen.getByTestId('exam-review'));
    await fireEvent.press(screen.getByTestId('grid-submit'));
    await fireEvent.press(screen.getByTestId('exam-submit-dialog-action'));
    expect(screen.getByTestId('exam-submit-dialog-error').props.children).toBe(g.submitFailed);
    expect(status(app, id)).toBe('in_progress');
    expect(app.getPathname()).toBe(`/exam/${id}`);

    app.raw.run('DROP TRIGGER no_attempt_update');
    await fireEvent.press(screen.getByTestId('exam-submit-dialog-action'));
    await waitFor(() => expect(app.getPathname()).toBe(`/results/${id}`));
    expect(status(app, id)).toBe('submitted');
  });
});

describe('results route (6c; PROMPT 013 2f)', () => {
  it('sends a running attempt back to its exam, and shows not found for an unknown one', async () => {
    const { app, id } = await startPtce();
    await act(() => router.push(`/results/${id}`));
    // PROMPT 013 (2f): an attempt in progress redirects to the exam screen.
    await waitFor(() => expect(app.getPathname()).toBe(`/exam/${id}`));
    expect(await screen.findByTestId('exam-question')).toBeTruthy();
    await act(() => router.push('/results/not-an-id'));
    expect(await screen.findByTestId('results-not-found')).toBeTruthy();
    await fireEvent.press(
      screen.getAllByRole('button', { name: appStrings.results.backToExams }).at(-1)!,
    );
    await waitFor(() => expect(app.getPathname()).toBe('/exams'));
  });
});
