import { describe, expect, it, jest } from '@jest/globals';
import { ptceExamConfig } from '@exams/ptce/exam.config';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AccessibilityInfo, StyleSheet } from 'react-native';

import type { Question } from '@/config/schemas/question';
import { createAppData } from '@/data/appData';
import { freeFormsOnlyPolicy } from '@/data/services/accessPolicy';
import { REPORT_COMMENT_MAX, REPORTS_PER_DAY } from '@/data/services/reportService';
import { pickQuestionOfTheDay } from '@/engine';
import { localIsoDate } from '@/lib/dates';
import { appStrings } from '@/strings';

import { rows } from '../data/testDb';
import { fakeAccount } from '../helpers/account';
import { ptceDevContent, testClock } from '../helpers/appServices';
import { captureHardwareBack } from './examHelpers';
import { openExams } from './examsFlow';
import { renderApp } from './renderApp';
import { PTCE_BANK, PTCE_QUESTIONS, seedingService, seedSimulation } from './resultsFlow';

/* "Report a problem" (PROMPT 024.2, D82): the link in three places, the form and its states. */

jest.useFakeTimers();
captureHardwareBack();

const r = appStrings.report;
/** Every question practice can offer: the 2 retired ones never are (PROMPT 026). */
const ALL_IDS = PTCE_BANK.questions
  .filter((question) => question.status !== 'retired')
  .map((question) => question.id);
const GUEST = { kind: 'guest', userId: '11111111-1111-4111-8111-111111111111' } as const;

async function openApp(initialUrl: string, options: { offline?: boolean } = {}) {
  const clock = testClock();
  const fake = fakeAccount(GUEST);
  // No connection: every try to send finds none.
  fake.serverPort.mockResolvedValue(null);
  const app = await renderApp({
    field: 'pharmacy',
    seed: { examId: 'ptce' },
    devContent: ptceDevContent,
    preloadDevContent: true,
    initialUrl,
    clock: clock.read,
    ...(options.offline === true ? { account: fake.account } : {}),
  });
  return { app, clock };
}

type App = Awaited<ReturnType<typeof openApp>>['app'];

const shownQuestion = (): Question => {
  const stem = screen.getByTestId('practice-session-stem').props.children as string;
  return PTCE_BANK.questions.find((question) => question.stem === stem)!;
};

/** Starts a practice set and answers its first question. */
async function practiceAnswered() {
  await fireEvent.press(await screen.findByTestId('practice-size-5'));
  await fireEvent.press(screen.getByTestId('practice-start-mixed'));
  expect(await screen.findByTestId('practice-session-question')).toBeTruthy();
  expect(screen.queryByTestId('practice-report')).toBeNull();
  const question = shownQuestion();
  await fireEvent.press(screen.getByTestId(`practice-option-${question.correct_index}`));
  await fireEvent.press(screen.getByTestId('practice-check'));
  return question;
}

const reports = (app: App) =>
  rows(app.raw, "SELECT payload_json FROM outbox WHERE entity = 'question_report'").map(
    (row) => JSON.parse(String(row.payload_json)) as Record<string, unknown>,
  );

/** Reports already made on this phone, through another copy of the data layer. */
function madeBefore(app: App, clock: { read: () => number }, questionId: string, count: number) {
  let next = 0;
  const data = createAppData(app.db, {
    clock: clock.read,
    newId: () => `00000000-0000-4000-a000-${String((next += 1)).padStart(12, '0')}`,
    getExamConfig: (id) => (id === 'ptce' ? ptceExamConfig : undefined),
    accessPolicy: freeFormsOnlyPolicy,
  });
  for (let n = 0; n < count; n += 1) {
    expect(data.reports.send('ptce', questionId, 'typo', '')).toEqual({ ok: true });
  }
}

describe('the link (design/answer_review)', () => {
  it('practice: shows after checking, opens the form, and thanks once the report is saved', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    const { app } = await openApp('/practice');
    const question = await practiceAnswered();
    const link = await screen.findByTestId('practice-report-open');
    expect(screen.getByText(r.link)).toBeTruthy();
    expect(link.props.accessibilityHint).toBe(r.linkHint);

    await fireEvent.press(link);
    expect(await screen.findByTestId('report')).toBeTruthy();
    expect(app.getPathname()).toBe('/report');
    expect(screen.getByTestId('report-send').props.accessibilityState).toMatchObject({
      disabled: true,
    });
    await fireEvent.press(screen.getByTestId('report-reason-typo'));
    expect(screen.getByTestId('report-reason-typo').props.accessibilityState).toEqual({
      checked: true,
    });
    expect(screen.getByTestId('report-reason-other').props.accessibilityState).toEqual({
      checked: false,
    });
    await fireEvent.changeText(screen.getByTestId('report-comment'), 'Option B is misspelt.');
    expect(
      screen.getByTestId('report-counter', { includeHiddenElements: true }).props.children,
    ).toBe(r.counter(21, REPORT_COMMENT_MAX));
    await fireEvent.press(screen.getByTestId('report-send'));

    await waitFor(() => expect(app.getPathname()).toBe('/practice/session'));
    expect(await screen.findByTestId('practice-report-thanks')).toBeTruthy();
    expect(screen.getByText(r.thanks)).toBeTruthy();
    expect(screen.queryByTestId('practice-report-open')).toBeNull();
    expect(screen.queryByTestId('practice-report-offline')).toBeNull();
    expect(announce).toHaveBeenCalledWith(r.thanks);
    expect(reports(app)).toEqual([
      expect.objectContaining({
        questionId: question.id,
        reason: 'typo',
        comment: 'Option B is misspelt.',
      }),
    ]);
    expect(Object.keys(reports(app)[0]!)).not.toContain('selectedIndex');
  });

  it('the next question has its own link again', async () => {
    await openApp('/practice');
    await practiceAnswered();
    await fireEvent.press(await screen.findByTestId('practice-report-open'));
    await fireEvent.press(await screen.findByTestId('report-reason-unclear'));
    await fireEvent.press(screen.getByTestId('report-send'));
    expect(await screen.findByTestId('practice-report-thanks')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('practice-next'));
    expect(screen.queryByTestId('practice-report')).toBeNull();
    const next = shownQuestion();
    await fireEvent.press(screen.getByTestId(`practice-option-${next.correct_index}`));
    await fireEvent.press(screen.getByTestId('practice-check'));
    expect(await screen.findByTestId('practice-report-open')).toBeTruthy();
  });

  it('offline: the thank-you says it will be sent when the phone is back online', async () => {
    const { app } = await openApp('/practice', { offline: true });
    await practiceAnswered();
    await fireEvent.press(await screen.findByTestId('practice-report-open'));
    await fireEvent.press(await screen.findByTestId('report-reason-wrong_answer'));
    await fireEvent.press(screen.getByTestId('report-send'));
    expect(await screen.findByTestId('practice-report-thanks')).toBeTruthy();
    expect(screen.getByTestId('practice-report-offline').props.children).toBe(r.offline);
    expect(reports(app)).toHaveLength(1);
  });

  it('Cancel and Back save nothing, and the link stays', async () => {
    const { app } = await openApp('/practice');
    await practiceAnswered();
    await fireEvent.press(await screen.findByTestId('practice-report-open'));
    await fireEvent.press(await screen.findByTestId('report-reason-typo'));
    await fireEvent.press(screen.getByTestId('report-cancel'));
    expect(await screen.findByTestId('practice-report-open')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('practice-report-open'));
    await fireEvent.press(await screen.findByTestId('report-back'));
    expect(await screen.findByTestId('practice-report-open')).toBeTruthy();
    expect(reports(app)).toEqual([]);
  });

  it('answer review: under the explanation, for each question', async () => {
    const clock = testClock();
    const app = await openExams({ devContent: true, clock: clock.read });
    const id = seedSimulation(seedingService(app.db, clock), clock, {
      correct: 40,
      unanswered: 5,
      flags: [],
    });
    await act(() => router.push(`/review/${id}`));
    await fireEvent.press(await screen.findByTestId('review-item-1'));
    await fireEvent.press(await screen.findByTestId('review-report-open'));
    await fireEvent.press(await screen.findByTestId('report-reason-other'));
    await fireEvent.press(screen.getByTestId('report-send'));
    expect(await screen.findByTestId('review-report-thanks')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('review-next'));
    expect(await screen.findByTestId('review-report-open')).toBeTruthy();
    expect(screen.queryByTestId('review-report-thanks')).toBeNull();
  });

  it('Question of the Day: only once answered', async () => {
    const { app, clock } = await openApp('/home');
    expect(await screen.findByTestId('home-qotd')).toBeTruthy();
    expect(screen.queryByTestId('home-qotd-report')).toBeNull();
    const id = pickQuestionOfTheDay(ALL_IDS, 'ptce', localIsoDate(clock.read()))!;
    const question = PTCE_QUESTIONS.get(id)!;
    await fireEvent.press(screen.getByTestId(`home-qotd-option-${question.correct_index}`));
    await fireEvent.press(await screen.findByTestId('home-qotd-report-open'));
    await fireEvent.press(await screen.findByTestId('report-reason-typo'));
    await fireEvent.press(screen.getByTestId('report-send'));
    expect(await screen.findByTestId('home-qotd-report-thanks')).toBeTruthy();
    expect(reports(app)).toEqual([expect.objectContaining({ questionId: id })]);
  });

  it('never during a simulation', async () => {
    const clock = testClock();
    const app = await openExams({ devContent: true, clock: clock.read });
    const started = seedingService(app.db, clock).startSimulation('ptce', 1);
    if (!started.ok) throw new Error(started.error.code);
    await act(() => router.push(`/exam/${started.attemptId}`));
    expect(await screen.findByTestId('exam-question')).toBeTruthy();
    expect(screen.queryByText(r.link)).toBeNull();
    expect(screen.queryAllByTestId(/report/)).toEqual([]);
  });
});

describe('the form', () => {
  it('reads as a radio group with a labelled field; the counter is not read out', async () => {
    await openApp('/practice');
    await practiceAnswered();
    await fireEvent.press(await screen.findByTestId('practice-report-open'));
    expect(await screen.findByRole('header', { name: r.title })).toBeTruthy();
    for (const label of Object.values(r.reasons)) {
      expect(screen.getByRole('radio', { name: label })).toBeTruthy();
    }
    const field = screen.getByTestId('report-comment');
    expect(field.props.accessibilityLabel).toBe(r.commentLabel);
    expect(field.props.accessibilityHint).toBe(r.commentHint(REPORT_COMMENT_MAX));
    expect(field.props.maxLength).toBe(REPORT_COMMENT_MAX);
    expect(field.props.multiline).toBe(true);
    expect(
      screen.getByTestId('report-counter', { includeHiddenElements: true }).props
        .accessibilityElementsHidden,
    ).toBe(true);
    expect(screen.getByText(r.privacy)).toBeTruthy();
    expect(screen.getByText(r.question)).toBeTruthy();
    // Room for the keyboard and for large text: it scrolls, and nothing has a fixed height.
    const scroll = screen.getByTestId('report-scroll');
    expect(scroll.props.automaticallyAdjustKeyboardInsets).toBe(true);
    expect(scroll.props.keyboardShouldPersistTaps).toBe('handled');
    const fieldStyle = StyleSheet.flatten(field.props.style);
    expect(fieldStyle.height).toBeUndefined();
    expect(fieldStyle.minHeight).toBeGreaterThan(0);
    expect(StyleSheet.flatten(screen.getByTestId('report-reason-typo').props.style).height).toBe(
      undefined,
    );
  });

  it(`after ${REPORTS_PER_DAY} reports in 24 hours: says so, and Send stays off`, async () => {
    const { app, clock } = await openApp('/practice');
    const question = await practiceAnswered();
    madeBefore(app, clock, question.id, REPORTS_PER_DAY);
    await fireEvent.press(await screen.findByTestId('practice-report-open'));
    expect((await screen.findByTestId('report-limit')).props.children).toBe(
      r.limit(REPORTS_PER_DAY),
    );
    expect(screen.getByTestId('report-limit').props.accessibilityRole).toBe('alert');
    expect(
      screen.getByText("You've sent 20 reports in the last 24 hours. Please try again later."),
    ).toBeTruthy();
    await fireEvent.press(screen.getByTestId('report-reason-typo'));
    expect(screen.getByTestId('report-send').props.accessibilityState).toMatchObject({
      disabled: true,
    });
    expect(reports(app)).toHaveLength(REPORTS_PER_DAY);
  });

  it('when the report cannot be saved: says so and keeps the reason and comment', async () => {
    const { app } = await openApp('/practice');
    await practiceAnswered();
    await fireEvent.press(await screen.findByTestId('practice-report-open'));
    await fireEvent.press(await screen.findByTestId('report-reason-typo'));
    await fireEvent.changeText(screen.getByTestId('report-comment'), 'kept');
    app.raw.run(
      "CREATE TRIGGER refuse_reports BEFORE INSERT ON outbox WHEN NEW.entity = 'question_report' BEGIN SELECT RAISE(ABORT, 'refused'); END",
    );
    await fireEvent.press(screen.getByTestId('report-send'));
    expect((await screen.findByTestId('report-error')).props.children).toBe(r.error);
    expect(screen.getByTestId('report-error').props.accessibilityRole).toBe('alert');
    expect(app.getPathname()).toBe('/report');
    expect(screen.getByTestId('report-reason-typo').props.accessibilityState).toEqual({
      checked: true,
    });
    expect(screen.getByTestId('report-comment').props.value).toBe('kept');
    expect(reports(app)).toEqual([]);
  });
});
