import { describe, expect, it, jest } from '@jest/globals';
import { ptceExamConfig } from '@exams/ptce/exam.config';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { StyleSheet } from 'react-native';

import type { Question } from '@/config/schemas/question';
import { createAppData } from '@/data/appData';
import { freeFormsOnlyPolicy } from '@/data/services/accessPolicy';
import type { PracticeService } from '@/data/services/practiceService';
import { pickQuestionOfTheDay } from '@/engine';
import { localDayBounds, localIsoDate } from '@/lib/dates';
import { practiceExplanation } from '@/screens/practice/PracticeSessionScreen';
import { untilReset } from '@/screens/practice/practiceData';
import { appStrings } from '@/strings';

import { rows } from '../data/testDb';
import { ptceDevContent, testClock } from '../helpers/appServices';
import { keepAwakeActive } from '../helpers/keepAwake';
import { captureHardwareBack, pressBack } from './examHelpers';
import { renderApp } from './renderApp';
import {
  PTCE_BANK,
  PTCE_FORM,
  PTCE_QUESTIONS,
  seedingService,
  seedSimulation,
} from './resultsFlow';

/* Practice, the free daily limit, the Question of the Day and the entry points (PROMPT 015). */

jest.useFakeTimers();
captureHardwareBack();

const p = appStrings.practice;
/** Icons are decorative (hidden from screen readers), so queries must include hidden elements. */
const HIDDEN = { includeHiddenElements: true } as const;
const q = appStrings.qotd;
const LIMIT = ptceExamConfig.freeTier.dailyPracticeQuestions;
/** Every question practice can offer: the 2 retired ones never are (PROMPT 026). */
const ALL_IDS = PTCE_BANK.questions
  .filter((question) => question.status !== 'retired')
  .map((question) => question.id);

type App = Awaited<ReturnType<typeof renderApp>>;

async function openApp(initialUrl: string, options: { content?: boolean } = {}) {
  const clock = testClock();
  const app = await renderApp({
    field: 'pharmacy',
    seed: { examId: 'ptce' },
    devContent: ptceDevContent,
    preloadDevContent: options.content !== false,
    initialUrl,
    clock: clock.read,
  });
  return { app, clock };
}

/** The app's practice service on the same database, to use up free questions quickly. */
function sidePractice(app: App, clock: { read: () => number }): PracticeService {
  let next = 0;
  return createAppData(app.db, {
    clock: clock.read,
    newId: () => `00000000-0000-4000-a000-${String((next += 1)).padStart(12, '0')}`,
    getExamConfig: (id) => (id === 'ptce' ? ptceExamConfig : undefined),
    accessPolicy: freeFormsOnlyPolicy,
  }).practice;
}

function useFree(practice: PracticeService, count: number, skip: readonly string[] = []) {
  const ids = ALL_IDS.filter((id) => !skip.includes(id)).slice(-count);
  for (const id of ids) {
    const result = practice.checkAnswer('ptce', id, 0, 'practice');
    if (!result.ok) throw new Error(result.error.code);
  }
}

const shownQuestion = (): Question => {
  const stem = screen.getByTestId('practice-session-stem').props.children as string;
  return PTCE_BANK.questions.find((question) => question.stem === stem)!;
};

const wrongOf = (question: Question) => (question.correct_index + 1) % question.options.length;

async function answerShown(right: boolean) {
  const question = shownQuestion();
  await fireEvent.press(
    screen.getByTestId(`practice-option-${right ? question.correct_index : wrongOf(question)}`),
  );
  await fireEvent.press(screen.getByTestId('practice-check'));
  return question;
}

describe('Practice tab (2a)', () => {
  it('shows Quick Drill, the free questions left and every domain with its questions', async () => {
    await openApp('/practice');
    expect(await screen.findByTestId('practice-quick-drill')).toBeTruthy();
    expect(screen.getByText(p.title)).toBeTruthy();
    expect(screen.getByTestId('practice-exam-line').props.children).toBe(
      'PTCE · Instant explanations',
    );
    expect(screen.getByTestId('practice-free-left').props.children).toBe(p.freeLeft(LIMIT, LIMIT));
    for (const size of [5, 10, 20])
      expect(screen.getByTestId(`practice-size-${size}`)).toBeTruthy();
    expect(screen.getByTestId('practice-size-10').props.accessibilityState).toMatchObject({
      checked: true,
    });
    for (const domain of ptceExamConfig.domains) {
      const count = PTCE_BANK.questions.filter(
        (question) => question.domain === domain.id && question.status !== 'retired',
      ).length;
      const row = screen.getByTestId(`practice-domain-${domain.id}`);
      expect(row.props.accessibilityLabel).toContain(`${count} questions`);
      expect(screen.getByTestId(`practice-domain-${domain.id}-accuracy`).props.children).toBe(
        p.noAccuracy,
      );
    }
    // Nothing answered yet: no domain is the focus.
    expect(screen.queryByText(p.focus)).toBeNull();
  });

  it('opens a domain with its subtopics; the PTCE outline is verified, so no "Provisional topics"', async () => {
    await openApp('/practice');
    await fireEvent.press(await screen.findByTestId('practice-domain-medications'));
    expect(await screen.findByTestId('practice-topic-content')).toBeTruthy();
    // The label still shows for an unverified exam: test/app/provisionalTopics.test.tsx.
    expect(screen.queryByTestId('practice-topic-provisional')).toBeNull();
    expect(screen.queryByText(p.provisional)).toBeNull();
    const domain = ptceExamConfig.domains.find((d) => d.id === 'medications')!;
    for (const topic of domain.subtopics) {
      expect(screen.getByTestId(`practice-topic-subtopic-${topic.id}`)).toBeTruthy();
      // The short name is shown; the long description is for writers only (PROMPT 026.1).
      expect(screen.getByText(topic.name)).toBeTruthy();
      if (topic.description !== topic.name) {
        expect(screen.queryByText(topic.description!)).toBeNull();
      }
    }
    // A subtopic set holds only that subtopic's questions.
    const topic = domain.subtopics.find((t) =>
      PTCE_BANK.questions.some((question) => question.subtopic === t.id),
    )!;
    await fireEvent.press(screen.getByTestId(`practice-topic-subtopic-${topic.id}`));
    expect(await screen.findByTestId('practice-session-question')).toBeTruthy();
    expect(shownQuestion().subtopic).toBe(topic.id);
  });
});

describe('a practice set (2b to 2f)', () => {
  it('checks answers with icon and text, labels the answers, explains, and sums up', async () => {
    const { app } = await openApp('/practice');
    await fireEvent.press(await screen.findByTestId('practice-size-5'));
    await fireEvent.press(screen.getByTestId('practice-start-mixed'));
    expect(await screen.findByTestId('practice-session-question')).toBeTruthy();
    expect(screen.getByTestId('practice-session-position').props.children).toBe(p.questionOf(1, 5));
    // No timer, and practice never keeps the screen awake (2f).
    expect(screen.queryByTestId('exam-timer')).toBeNull();
    expect(keepAwakeActive()).toEqual([]);

    // Check answer waits for a choice.
    expect(screen.getByTestId('practice-check').props.accessibilityState).toMatchObject({
      disabled: true,
    });
    const first = await answerShown(true);
    expect(screen.getByTestId('practice-result').props.accessibilityLabel).toBe(p.correct);
    expect(screen.getByTestId('practice-result-correct-icon', HIDDEN)).toBeTruthy();
    expect(screen.getByText(p.yourAnswerCorrect)).toBeTruthy();
    expect(screen.getByTestId('practice-explanation-text').props.children).toBe(
      first.explanation.trim(),
    );
    await fireEvent.press(screen.getByTestId('practice-next'));

    const second = await answerShown(false);
    expect(screen.getByTestId('practice-result').props.accessibilityLabel).toBe(p.incorrect);
    expect(screen.getByTestId('practice-result-incorrect-icon', HIDDEN)).toBeTruthy();
    expect(screen.getByText(p.yourAnswer)).toBeTruthy();
    expect(screen.getByText(p.correctAnswer)).toBeTruthy();
    expect(
      screen.getByTestId(`practice-option-${second.correct_index}-correct-icon`, HIDDEN),
    ).toBeTruthy();
    expect(
      screen.getByTestId(`practice-option-${wrongOf(second)}-incorrect-icon`, HIDDEN),
    ).toBeTruthy();

    for (let i = 3; i <= 5; i += 1) {
      await fireEvent.press(screen.getByTestId('practice-next'));
      expect(screen.getByTestId('practice-session-position').props.children).toBe(
        p.questionOf(i, 5),
      );
      await answerShown(i % 2 === 1);
    }
    await fireEvent.press(screen.getByTestId('practice-see-summary'));
    // Right, wrong, right, wrong, right.
    expect(screen.getByTestId('practice-summary-score').props.children).toBe(p.summaryScore(3, 5));
    expect(screen.getByTestId('practice-summary-item-2').props.accessibilityLabel).toBe(
      p.summaryItem(2, p.incorrect),
    );
    expect(rows(app.raw, 'SELECT COUNT(*) AS n FROM practice_answers')).toEqual([{ n: 5 }]);
    expect(rows(app.raw, 'SELECT DISTINCT source FROM practice_answers')).toEqual([
      { source: 'practice' },
    ]);

    // Practise again starts a new set; Done goes back to the Practice tab.
    await fireEvent.press(screen.getByTestId('practice-again'));
    expect(await screen.findByTestId('practice-session-question')).toBeTruthy();
    expect(screen.getByTestId('practice-session-position').props.children).toBe(p.questionOf(1, 5));
  });

  it('shows the fallback when a question has no explanation yet', () => {
    expect(practiceExplanation({ explanation: '   ' })).toBe(p.noExplanation);
    expect(practiceExplanation({ explanation: ' Because. ' })).toBe('Because.');
  });

  it('asks before leaving mid-set; checked answers stay saved and the set is not resumed', async () => {
    const { app } = await openApp('/practice');
    await fireEvent.press(await screen.findByTestId('practice-start-mixed'));
    expect(await screen.findByTestId('practice-session-question')).toBeTruthy();
    await answerShown(true);

    await fireEvent.press(screen.getByTestId('practice-session-close'));
    expect(await screen.findByTestId('practice-leave-dialog')).toBeTruthy();
    expect(screen.getByText(p.leaveMessage)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('practice-leave-dialog-stay'));
    await waitFor(() => expect(screen.queryByTestId('practice-leave-dialog')).toBeNull());

    // Android back asks too.
    expect(await pressBack()).toBe(true);
    await fireEvent.press(await screen.findByTestId('practice-leave-dialog-leave'));
    await waitFor(() => expect(app.getPathname()).toBe('/practice'));
    expect(rows(app.raw, 'SELECT COUNT(*) AS n FROM practice_answers')).toEqual([{ n: 1 }]);

    // A new set starts from question 1 (no resume).
    await fireEvent.press(await screen.findByTestId('practice-start-mixed'));
    expect(await screen.findByTestId('practice-session-question')).toBeTruthy();
    // Capped at the free questions left today (one was used).
    expect(screen.getByTestId('practice-session-position').props.children).toBe(
      p.questionOf(1, LIMIT - 1),
    );
  });
});

describe('free daily limit (step 3)', () => {
  it('counts down, caps the set at what is left, and shows the limit card at the limit', async () => {
    const { app, clock } = await openApp('/practice');
    const side = sidePractice(app, clock);
    useFree(side, 7);
    await act(() => router.push('/exams'));
    await act(() => router.push('/practice'));
    await waitFor(() =>
      expect(screen.getByTestId('practice-free-left').props.children).toBe(p.freeLeft(3, LIMIT)),
    );
    await fireEvent.press(screen.getByTestId('practice-size-20'));
    await fireEvent.press(screen.getByTestId('practice-start-mixed'));
    expect(await screen.findByTestId('practice-session-question')).toBeTruthy();
    expect(screen.getByTestId('practice-session-position').props.children).toBe(p.questionOf(1, 3));
    await answerShown(true);
    await fireEvent.press(screen.getByTestId('practice-next'));
    await answerShown(true);
    await fireEvent.press(screen.getByTestId('practice-next'));
    await answerShown(false);
    await fireEvent.press(screen.getByTestId('practice-see-summary'));
    await fireEvent.press(screen.getByTestId('practice-done'));

    // At the limit: the card with the reset time and See plans, instead of Quick Drill.
    const limitCard = await screen.findByTestId('practice-limit');
    expect(limitCard).toBeTruthy();
    expect(screen.queryByTestId('practice-quick-drill')).toBeNull();
    expect(screen.getByTestId('practice-limit-title').props.children).toBe(p.limitTitle(LIMIT));
    const { hours, minutes } = untilReset(localDayBounds(clock.read()).end, clock.read());
    expect(screen.getByTestId('practice-limit-resets').props.children).toBe(
      p.limitResets(hours, minutes),
    );
    await fireEvent.press(screen.getByTestId('practice-limit-see-plans'));
    await waitFor(() => expect(app.getPathname()).toBe('/paywall'));
  });

  it('a set in progress finishes only the question being checked when the limit runs out', async () => {
    const { app, clock } = await openApp('/practice');
    await fireEvent.press(await screen.findByTestId('practice-size-5'));
    await fireEvent.press(screen.getByTestId('practice-start-mixed'));
    expect(await screen.findByTestId('practice-session-question')).toBeTruthy();
    const current = shownQuestion();
    // Meanwhile 9 free questions are used elsewhere (another set, another screen).
    useFree(sidePractice(app, clock), 9, [current.id]);
    await answerShown(true);
    // That was the 10th: the answer is shown, then the set ends with the limit card.
    expect(screen.getByTestId('practice-result')).toBeTruthy();
    expect(screen.getByTestId('practice-session-limit')).toBeTruthy();
    expect(screen.queryByTestId('practice-next')).toBeNull();
    await fireEvent.press(screen.getByTestId('practice-see-summary'));
    expect(screen.getByTestId('practice-summary-score').props.children).toBe(p.summaryScore(1, 1));
    expect(rows(app.raw, 'SELECT COUNT(*) AS n FROM practice_answers')).toEqual([{ n: LIMIT }]);
  });

  it('refuses a check once nothing is left, saves nothing, and shows the limit card', async () => {
    const { app, clock } = await openApp('/practice');
    await fireEvent.press(await screen.findByTestId('practice-size-5'));
    await fireEvent.press(screen.getByTestId('practice-start-mixed'));
    expect(await screen.findByTestId('practice-session-question')).toBeTruthy();
    useFree(sidePractice(app, clock), LIMIT, [shownQuestion().id]);
    await answerShown(true);
    expect(screen.queryByTestId('practice-result')).toBeNull();
    expect(screen.getByTestId('practice-session-limit')).toBeTruthy();
    expect(rows(app.raw, 'SELECT COUNT(*) AS n FROM practice_answers')).toEqual([{ n: LIMIT }]);
  });

  it('resets at local midnight', async () => {
    const { app, clock } = await openApp('/practice');
    useFree(sidePractice(app, clock), LIMIT);
    await act(() => router.push('/exams'));
    await act(() => router.push('/practice'));
    expect(await screen.findByTestId('practice-limit')).toBeTruthy();
    clock.set(localDayBounds(clock.read()).end);
    await act(() => router.push('/exams'));
    await act(() => router.push('/practice'));
    await waitFor(() =>
      expect(screen.getByTestId('practice-free-left').props.children).toBe(
        p.freeLeft(LIMIT, LIMIT),
      ),
    );
  });
});

describe('Question of the Day on Home (step 4)', () => {
  it("shows today's question, answers it in place once, and does not count toward the limit", async () => {
    const { app, clock } = await openApp('/home');
    expect(await screen.findByTestId('home-qotd')).toBeTruthy();
    const expectedId = pickQuestionOfTheDay(ALL_IDS, 'ptce', localIsoDate(clock.read()))!;
    const question = PTCE_QUESTIONS.get(expectedId)!;
    expect(screen.getByTestId('home-qotd-stem').props.children).toBe(question.stem);
    expect(screen.queryByTestId('home-qotd-answered')).toBeNull();

    await fireEvent.press(screen.getByTestId(`home-qotd-option-${wrongOf(question)}`));
    expect(await screen.findByTestId('home-qotd-answered')).toBeTruthy();
    expect(screen.getByTestId('home-qotd-result-text').props.children).toBe(
      q.incorrect(question.options[question.correct_index]!),
    );
    expect(screen.getByTestId('home-qotd-incorrect-icon', HIDDEN)).toBeTruthy();
    expect(screen.getByTestId('home-qotd-explanation').props.children).toBe(
      question.explanation.trim(),
    );
    expect(rows(app.raw, 'SELECT question_id, source FROM practice_answers')).toEqual([
      { question_id: expectedId, source: 'qotd' },
    ]);
    // Answered: the options are no longer buttons, so it cannot be answered twice.
    await fireEvent.press(screen.getByTestId(`home-qotd-option-${question.correct_index}`));
    expect(rows(app.raw, 'SELECT COUNT(*) AS n FROM practice_answers')).toEqual([{ n: 1 }]);

    // Still answered after leaving Home and coming back; the free limit is untouched.
    await act(() => router.push('/practice'));
    await waitFor(() =>
      expect(screen.getByTestId('practice-free-left').props.children).toBe(
        p.freeLeft(LIMIT, LIMIT),
      ),
    );
    await act(() => router.push('/home'));
    expect(await screen.findByTestId('home-qotd-answered')).toBeTruthy();
  });

  it('is the same question all day and a new one, unanswered, after midnight', async () => {
    const { clock } = await openApp('/home');
    const today = localIsoDate(clock.read());
    expect(await screen.findByTestId('home-qotd')).toBeTruthy();
    const stem = screen.getByTestId('home-qotd-stem').props.children as string;
    clock.set(localDayBounds(clock.read()).end - 60_000); // 23:59
    await act(() => router.push('/exams'));
    await act(() => router.push('/home'));
    expect((await screen.findByTestId('home-qotd-stem')).props.children).toBe(stem);
    clock.set(localDayBounds(clock.read()).end); // midnight
    await act(() => router.push('/exams'));
    await act(() => router.push('/home'));
    const tomorrowId = pickQuestionOfTheDay(ALL_IDS, 'ptce', localIsoDate(clock.read()))!;
    expect(localIsoDate(clock.read())).not.toBe(today);
    await waitFor(() =>
      expect(screen.getByTestId('home-qotd-stem').props.children).toBe(
        PTCE_QUESTIONS.get(tomorrowId)!.stem,
      ),
    );
    expect(screen.queryByTestId('home-qotd-answered')).toBeNull();
  });

  it('is hidden when no question is eligible', async () => {
    await openApp('/home', { content: false });
    expect(await screen.findByTestId('tab-home')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('home-loading')).toBeNull());
    expect(screen.queryByTestId('home-qotd')).toBeNull();
  });
});

describe('entry points (step 5)', () => {
  async function seeded(plan: Parameters<typeof seedSimulation>[2]) {
    const { app, clock } = await openApp('/exams');
    const id = seedSimulation(seedingService(app.db, clock), clock, plan);
    return { app, clock, id };
  }

  it('"Practise this domain" on the subtopic screen starts a set of that domain', async () => {
    const { app, id } = await seeded({ correct: 40 });
    await act(() => router.push(`/subtopics/${id}?domain=patient_safety`));
    await fireEvent.press(await screen.findByTestId('subtopics-practise-patient_safety'));
    expect(await screen.findByTestId('practice-session-question')).toBeTruthy();
    expect(shownQuestion().domain).toBe('patient_safety');
    await answerShown(true);
    expect(rows(app.raw, 'SELECT source FROM practice_answers')).toEqual([{ source: 'domain' }]);
  });

  it('"Practise weakest subtopic" shows only when exactly one subtopic is weakest', async () => {
    // Every scored question right except the last scored one: one subtopic is uniquely lowest.
    const scored = PTCE_FORM.items.filter((item) => !item.isPretest);
    const lastWrong = PTCE_QUESTIONS.get(scored[scored.length - 1]!.questionId)!;
    const one = await seeded({ correct: scored.length - 1 });
    await act(() => router.push(`/subtopics/${one.id}`));
    await fireEvent.press(await screen.findByTestId('subtopics-practise-weakest'));
    expect(await screen.findByTestId('practice-session-question')).toBeTruthy();
    expect(shownQuestion().subtopic).toBe(lastWrong.subtopic);
    await one.app.unmount();

    // All wrong: every subtopic ties at 0%, so there is no single weakest.
    const tie = await seeded({ correct: 0 });
    await act(() => router.push(`/subtopics/${tie.id}`));
    expect(await screen.findByTestId('subtopics-list')).toBeTruthy();
    expect(screen.queryByTestId('subtopics-practise-weakest')).toBeNull();
  });

  it('"Retake wrong answers" practises that attempt\'s wrong and unanswered questions', async () => {
    const { app, id } = await seeded({ correct: 70, unanswered: 5 });
    const stored = JSON.parse(
      String(rows(app.raw, 'SELECT result_json FROM attempts WHERE id = ?', [id])[0]!.result_json),
    ) as { items: { questionId: string; isCorrect: boolean }[] };
    const notRight = new Set(stored.items.filter((i) => !i.isCorrect).map((i) => i.questionId));
    await act(() => router.push(`/results/${id}`));
    await fireEvent.press(await screen.findByTestId('results-retake-wrong'));
    expect(await screen.findByTestId('practice-session-question')).toBeTruthy();
    expect(screen.getByTestId('practice-session-position').props.children).toBe(
      p.questionOf(1, Math.min(10, notRight.size)),
    );
    expect(notRight.has(shownQuestion().id)).toBe(true);
    await answerShown(true);
    expect(rows(app.raw, 'SELECT source FROM practice_answers')).toEqual([{ source: 'retake' }]);
  });

  it('"Retake wrong answers" is hidden when every question was right', async () => {
    const scored = PTCE_FORM.items.filter((item) => !item.isPretest).length;
    const { id } = await seeded({ correct: scored });
    await act(() => router.push(`/results/${id}`));
    expect(await screen.findByTestId('results-content')).toBeTruthy();
    expect(screen.queryByTestId('results-retake-wrong')).toBeNull();
  });
});

describe('the "Practice by Domain" heading (PROMPT 026.1)', () => {
  it('lets its two labels wrap instead of overlapping on a narrow screen with large text', async () => {
    await openApp('/practice');
    const row = StyleSheet.flatten(
      (await screen.findByTestId('practice-domains-heading')).props.style,
    );
    expect(row).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap' });
    for (const id of ['practice-domains-title', 'practice-accuracy-title']) {
      expect(StyleSheet.flatten(screen.getByTestId(id).props.style)).toMatchObject({
        flexShrink: 1,
      });
    }
    expect(screen.getByTestId('practice-domains-title').props.children).toBe(p.domainsTitle);
    expect(screen.getByTestId('practice-accuracy-title').props.children).toBe(p.accuracyTitle);
  });
});

describe('a topic with no questions yet (PROMPT 026, item 4)', () => {
  const medications = ptceExamConfig.domains.find((d) => d.id === 'medications')!;
  const empty = medications.subtopics.find(
    (t) => !PTCE_BANK.questions.some((question) => question.subtopic === t.id),
  )!;

  it('says "No questions yet", shows no score or arrow, and cannot be pressed', async () => {
    const { app } = await openApp('/practice');
    await fireEvent.press(await screen.findByTestId('practice-domain-medications'));
    const row = await screen.findByTestId(`practice-topic-subtopic-${empty.id}`);
    expect(screen.getByTestId(`practice-topic-subtopic-${empty.id}-line`).props.children).toBe(
      p.subtopicEmpty,
    );
    expect(row.props.accessibilityLabel).toBe(p.subtopicEmptyLabel(empty.name));
    expect(row.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(row);
    expect(screen.getByTestId('practice-topic-content')).toBeTruthy();
    expect(screen.queryByTestId('practice-session-question')).toBeNull();
    expect(rows(app.raw, 'SELECT COUNT(*) AS n FROM practice_answers')).toEqual([{ n: 0 }]);
  });

  it('a link straight to its practice set opens the empty state, never a set of 0 questions', async () => {
    const { app } = await openApp('/practice');
    await act(() =>
      router.push(`/practice/session?kind=subtopic&id=${empty.id}&size=10&source=practice`),
    );
    expect(await screen.findByTestId('practice-session-empty')).toBeTruthy();
    expect(screen.queryByTestId('practice-session-question')).toBeNull();
    expect(rows(app.raw, 'SELECT COUNT(*) AS n FROM practice_answers')).toEqual([{ n: 0 }]);
  });
});
