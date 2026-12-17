import { describe, expect, it, jest } from '@jest/globals';
import { ptceExamConfig } from '@exams/ptce/exam.config';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import type { AttemptResult, AttemptResultItem } from '@/data/services/attemptResult';
import { explanationText } from '@/screens/review/ReviewScreen';
import { filterItems, itemLabel, reviewStatus, stemStart } from '@/screens/review/reviewItems';
import { appStrings } from '@/strings';

import { rows } from '../data/testDb';
import { testClock } from '../helpers/appServices';
import { captureHardwareBack, pressBack } from './examHelpers';
import { openExams } from './examsFlow';
import { PTCE_FORM, PTCE_QUESTIONS, seedingService, seedSimulation } from './resultsFlow';

/* The answer review (PROMPT 013, step 3): read-only, every question in exam order, filters. */

jest.useFakeTimers();
captureHardwareBack();

const s = appStrings.review;
const TOTAL = ptceExamConfig.totalQuestions;

async function openReview(plan = { correct: 40, unanswered: 5, flags: [1, 3, 89] }) {
  const clock = testClock();
  const app = await openExams({ devContent: true, clock: clock.read });
  const id = seedSimulation(seedingService(app.db, clock), clock, plan);
  await act(() => router.push(`/results/${id}`));
  await fireEvent.press(await screen.findByTestId('results-review'));
  await waitFor(() => expect(app.getPathname()).toBe(`/review/${id}`));
  expect(await screen.findByTestId('review-list')).toBeTruthy();
  const row = rows(app.raw, 'SELECT result_json FROM attempts WHERE id = ?', [id])[0]!;
  const result = JSON.parse(String(row.result_json)) as AttemptResult;
  return { app, id, result };
}

const listed = () =>
  screen.queryAllByTestId(/^review-item-\d+$/).map((item) => Number(item.props.testID.slice(12)));

describe('answer review list (3a, 3e)', () => {
  it('lists all 90 questions in exam order, with status in words and the start of the stem', async () => {
    const { result } = await openReview();
    expect(listed()).toEqual(PTCE_FORM.items.map((item) => item.position));
    expect(listed()).toHaveLength(TOTAL);
    for (const item of result.items) {
      const node = screen.getByTestId(`review-item-${item.position}`);
      expect(node.props.accessibilityLabel).toBe(itemLabel(item));
    }
    const first = result.items[0]!;
    expect(screen.getByTestId('review-item-1').props.accessibilityLabel).toBe(
      `Question 1, ${reviewStatus(first)}, flagged`,
    );
    expect(screen.getByText(stemStart(PTCE_QUESTIONS.get(first.questionId)!.stem))).toBeTruthy();
  });

  it('filters by Incorrect, Unanswered and Flagged, and back to All', async () => {
    const { result } = await openReview();
    for (const filter of ['incorrect', 'unanswered', 'flagged', 'all'] as const) {
      await fireEvent.press(screen.getByTestId(`review-filter-${filter}`));
      expect(screen.getByTestId(`review-filter-${filter}`).props.accessibilityState).toMatchObject({
        selected: true,
      });
      expect(listed()).toEqual(filterItems(result.items, filter).map((i) => i.position));
    }
    expect(filterItems(result.items, 'unanswered')).toHaveLength(5);
    expect(filterItems(result.items, 'flagged').map((i) => i.position)).toEqual([1, 3, 89]);
    const incorrect = filterItems(result.items, 'incorrect');
    expect(incorrect.every((i) => i.selectedIndex !== null && !i.isCorrect)).toBe(true);
    expect(incorrect.length).toBe(result.answered - result.items.filter((i) => i.isCorrect).length);
  });

  it('never says which questions were unscored, anywhere', async () => {
    const { result } = await openReview();
    // Only the review screen: the results screen under it in the stack has the estimate note,
    // which names the number of unscored questions (never which ones).
    const UNSCORED = /unscored|pretest/i;
    const text = () => {
      const review = within(screen.getByTestId('review'));
      const hidden = { includeHiddenElements: true };
      return [
        ...review.queryAllByText(UNSCORED, hidden),
        ...review.queryAllByLabelText(UNSCORED, hidden),
        ...review.queryAllByTestId(UNSCORED, hidden),
      ].length;
    };
    const textContent = () =>
      within(screen.getByTestId('review'))
        .queryAllByText(/./, { includeHiddenElements: true })
        .map((node) => String(node.props.children))
        .join(' ');
    expect(text()).toBe(0);
    expect(textContent()).not.toMatch(UNSCORED);
    expect(textContent().length).toBeGreaterThan(1000);
    const pretest = PTCE_FORM.items.find((item) => item.isPretest)!;
    await fireEvent.press(screen.getByTestId(`review-item-${pretest.position}`));
    expect(await screen.findByTestId('review-detail')).toBeTruthy();
    expect(text()).toBe(0);
    expect(textContent()).not.toMatch(UNSCORED);
    // It is reviewed like any other question.
    const item = result.items[pretest.position - 1]!;
    expect(screen.getByTestId('review-status').props.accessibilityLabel).toBe(
      s.status[reviewStatus(item)],
    );
  });
});

describe('answer review detail (3b to 3f)', () => {
  function firstWhere(result: AttemptResult, test: (item: AttemptResultItem) => boolean) {
    return result.items.find(test)!;
  }

  it('shows the stem, every option, your answer and the correct answer with icons, the explanation and topic', async () => {
    const { result } = await openReview();
    const item = firstWhere(result, (i) => reviewStatus(i) === 'incorrect');
    const question = PTCE_QUESTIONS.get(item.questionId)!;
    await fireEvent.press(screen.getByTestId(`review-item-${item.position}`));
    expect(screen.getByTestId('review-title').props.children).toBe(
      s.questionOf(item.position, TOTAL),
    );
    expect(screen.getByTestId('review-stem').props.children).toBe(question.stem);
    expect(screen.getByTestId('review-status').props.accessibilityLabel).toBe('Incorrect');
    question.options.forEach((_, index) => {
      expect(screen.getByTestId(`review-option-${index + 1}`)).toBeTruthy();
    });
    const yours = screen.getByTestId(`review-option-${item.selectedIndex! + 1}`);
    expect(yours.props.accessibilityLabel).toContain(s.yourAnswer);
    expect(yours.props.accessibilityLabel).toContain('Incorrect');
    expect(
      screen.getByTestId(`review-option-${item.selectedIndex! + 1}-incorrect-icon`, {
        includeHiddenElements: true,
      }),
    ).toBeTruthy();
    const right = screen.getByTestId(`review-option-${item.correctIndex + 1}`);
    expect(right.props.accessibilityLabel).toContain(s.correctAnswer);
    expect(
      screen.getByTestId(`review-option-${item.correctIndex + 1}-correct-icon`, {
        includeHiddenElements: true,
      }),
    ).toBeTruthy();
    expect(screen.getByTestId('review-explanation-text').props.children).toBe(
      question.explanation.trim(),
    );
    const domain = ptceExamConfig.domains.find((d) => d.id === question.domain)!;
    const subtopic = domain.subtopics.find((t) => t.id === question.subtopic)!;
    expect(screen.getByTestId('review-topic').props.children).toBe(
      s.topic(domain.name, subtopic.name),
    );
  });

  it('marks a correct answer as yours and correct, and an unanswered one as not answered', async () => {
    const { result } = await openReview();
    const right = firstWhere(result, (i) => reviewStatus(i) === 'correct');
    await fireEvent.press(screen.getByTestId(`review-item-${right.position}`));
    expect(
      screen.getByTestId(`review-option-${right.correctIndex + 1}`).props.accessibilityLabel,
    ).toContain(s.yourAnswerCorrect);
    expect(screen.queryByTestId('review-not-answered')).toBeNull();
    expect(await pressBack()).toBe(true);

    const blank = firstWhere(result, (i) => reviewStatus(i) === 'unanswered');
    await fireEvent.press(await screen.findByTestId(`review-item-${blank.position}`));
    expect(screen.getByTestId('review-not-answered').props.children).toBe(s.notAnswered);
    expect(screen.getByTestId('review-status').props.accessibilityLabel).toBe('Unanswered');
    expect(
      screen.getByTestId(`review-option-${blank.correctIndex + 1}`).props.accessibilityLabel,
    ).toContain(s.correctAnswer);
  });

  it('Previous and Next move through the current filter only', async () => {
    const { result } = await openReview();
    await fireEvent.press(screen.getByTestId('review-filter-incorrect'));
    const incorrect = filterItems(result.items, 'incorrect');
    await fireEvent.press(screen.getByTestId(`review-item-${incorrect[0]!.position}`));
    expect(screen.getByTestId('review-position').props.children).toBe(
      s.position(1, incorrect.length),
    );
    expect(screen.getByTestId('review-previous').props.accessibilityState).toMatchObject({
      disabled: true,
    });
    await fireEvent.press(screen.getByTestId('review-next'));
    expect(screen.getByTestId('review-title').props.children).toBe(
      s.questionOf(incorrect[1]!.position, TOTAL),
    );
    expect(screen.getByTestId('review-position').props.children).toBe(
      s.position(2, incorrect.length),
    );
    await fireEvent.press(screen.getByTestId('review-previous'));
    expect(screen.getByTestId('review-title').props.children).toBe(
      s.questionOf(incorrect[0]!.position, TOTAL),
    );
  });

  it('is read-only: options cannot be pressed and nothing is written', async () => {
    const { app, id, result } = await openReview();
    const before = rows(app.raw, 'SELECT * FROM attempts WHERE id = ?', [id]);
    const outbox = rows(app.raw, 'SELECT * FROM outbox ORDER BY rowid');
    const item = result.items[0]!;
    await fireEvent.press(screen.getByTestId('review-item-1'));
    for (let index = 0; index < 4; index += 1) {
      const option = screen.getByTestId(`review-option-${index + 1}`);
      expect(option.props.accessibilityState).toMatchObject({ disabled: true });
      await fireEvent.press(option);
    }
    expect(screen.getByTestId('review-status').props.accessibilityLabel).toBe(
      s.status[reviewStatus(item)],
    );
    expect(rows(app.raw, 'SELECT * FROM attempts WHERE id = ?', [id])).toEqual(before);
    expect(rows(app.raw, 'SELECT * FROM outbox ORDER BY rowid')).toEqual(outbox);
  });

  it('back goes from a question to the list, then to the results', async () => {
    const { app, id } = await openReview();
    await fireEvent.press(screen.getByTestId('review-item-2'));
    await fireEvent.press(screen.getByTestId('review-back'));
    expect(await screen.findByTestId('review-list')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('review-item-2'));
    expect(await pressBack()).toBe(true);
    expect(await screen.findByTestId('review-list')).toBeTruthy();
    expect(await pressBack()).toBe(true);
    await waitFor(() => expect(app.getPathname()).toBe(`/results/${id}`));
  });

  it('says the questions are no longer on this device when they were removed', async () => {
    const { app, id } = await openReview();
    await act(() => router.back());
    app.raw.run('PRAGMA foreign_keys = OFF');
    app.raw.run('DELETE FROM questions WHERE id = ?', [PTCE_FORM.items[0]!.questionId]);
    app.raw.run('PRAGMA foreign_keys = ON');
    await act(() => router.push(`/review/${id}`));
    expect(await screen.findByTestId('review-missing')).toBeTruthy();
  });
});

describe('answer review helpers', () => {
  it('falls back when there is no explanation yet (3d)', () => {
    expect(explanationText({ explanation: '   ' })).toBe(s.noExplanation);
    expect(explanationText({ explanation: ' Because. ' })).toBe('Because.');
    expect(s.noExplanation).toBe('No explanation available yet.');
  });

  it('labels each item with its number, status and flag (3e)', () => {
    const base = {
      position: 12,
      questionId: 'PTCE-X-1',
      domainId: 'd',
      subtopicId: 't',
      correctIndex: 1,
      flagged: true,
    };
    expect(itemLabel({ ...base, selectedIndex: 0, isCorrect: false })).toBe(
      'Question 12, incorrect, flagged',
    );
    expect(itemLabel({ ...base, selectedIndex: 1, isCorrect: true, flagged: false })).toBe(
      'Question 12, correct',
    );
    expect(itemLabel({ ...base, selectedIndex: null, isCorrect: false })).toBe(
      'Question 12, unanswered, flagged',
    );
  });

  it('cuts a long stem at a word', () => {
    expect(stemStart('short stem')).toBe('short stem');
    const long = 'word '.repeat(40);
    const cut = stemStart(long, 30);
    expect(cut.endsWith('…')).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(31);
  });
});
