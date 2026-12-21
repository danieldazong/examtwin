import { afterEach, describe, expect, it, jest } from '@jest/globals';
import devFlashcards from '@exams/ptce/dev/dev-flashcards.json';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AccessibilityInfo, Animated } from 'react-native';

import { ptceExamConfig } from '@exams/ptce/exam.config';
import { createAppData } from '@/data/appData';
import type { AccessPolicy } from '@/data/services/accessPolicy';
import { freeFormsOnlyPolicy } from '@/data/services/accessPolicy';
import { appStrings } from '@/strings';

import { rows } from '../data/testDb';
import { ptceDevContent, testClock } from '../helpers/appServices';
import { keepAwakeActive } from '../helpers/keepAwake';
import { captureHardwareBack, pressBack } from './examHelpers';
import { renderApp } from './renderApp';
import { PTCE_FORM, PTCE_QUESTIONS, seedingService, seedSimulation } from './resultsFlow';

/* The Flashcards tab, study sessions, the free card limit and Add to flashcards (PROMPT 016). */

jest.useFakeTimers();
captureHardwareBack();

const f = appStrings.flashcards;
const MEDS = devFlashcards.filter((c) => c.domain === 'medications');
const fullAccess: AccessPolicy = { ...freeFormsOnlyPolicy, flashcardsPerDomain: () => null };

type App = Awaited<ReturnType<typeof renderApp>>;

async function openApp(
  initialUrl = '/flashcards',
  options: { content?: boolean; policy?: AccessPolicy } = {},
) {
  const clock = testClock();
  const app = await renderApp({
    field: 'pharmacy',
    seed: { examId: 'ptce' },
    devContent: ptceDevContent,
    preloadDevContent: options.content !== false,
    initialUrl,
    clock: clock.read,
    ...(options.policy === undefined ? {} : { accessPolicy: options.policy }),
  });
  return { app, clock };
}

const text = (testID: string) => screen.getByTestId(testID).props.children as string;
const count = (app: App, table: string) =>
  Number(rows(app.raw, `SELECT COUNT(*) AS n FROM ${table}`)[0]!.n);

async function startMedications(app: App) {
  await fireEvent.press(await screen.findByTestId('flashcards-deck-medications-study'));
  await waitFor(() => expect(app.getPathname()).toBe('/flashcards/study'));
  expect(await screen.findByTestId('flashcards-study')).toBeTruthy();
}

async function rateShown(rating: 'again' | 'good' | 'easy') {
  await fireEvent.press(screen.getByTestId('flashcards-show-answer'));
  await fireEvent.press(screen.getByTestId(`flashcards-rate-${rating}`));
}

afterEach(() => {
  jest.restoreAllMocks();
});

/** Adds questions to My cards through the real service, one minute apart (oldest first). */
function addMyCards(app: App, clock: ReturnType<typeof testClock>, questionIds: readonly string[]) {
  let next = 0;
  const data = createAppData(app.db, {
    clock: clock.read,
    // A sequence of its own, so ids never collide with the app's.
    newId: () => {
      next += 1;
      return `00000000-0000-4000-a000-${String(next).padStart(12, '0')}`;
    },
    getExamConfig: (examId) => (examId === ptceExamConfig.id ? ptceExamConfig : undefined),
    accessPolicy: freeFormsOnlyPolicy,
  });
  for (const questionId of questionIds) {
    const added = data.flashcards.addPersonalCard('ptce', questionId);
    if (!added.ok) throw new Error(`test set-up: ${added.error.code}`);
    clock.set(clock.read() + 60_000);
  }
}

const stemOf = (questionId: string) => PTCE_QUESTIONS.get(questionId)!.stem;
const Q1 = 'PTCE-MED-D001';
const Q2 = 'PTCE-SAF-D001';
const Q3 = 'PTCE-MED-D002';

describe('My cards list (PROMPT 017, 1b)', () => {
  it('opens from the My cards deck and lists each card front, oldest first', async () => {
    const { app, clock } = await openApp('/home');
    addMyCards(app, clock, [Q1, Q2]);
    await act(() => router.push('/flashcards'));
    await fireEvent.press(await screen.findByTestId('flashcards-deck-my-cards-list'));
    await waitFor(() => expect(app.getPathname()).toBe('/flashcards/my-cards'));
    expect(await screen.findByTestId('my-cards-list')).toBeTruthy();
    expect(text('my-cards-count')).toBe('2 cards');
    expect(text('my-cards-item-0-front')).toBe(stemOf(Q1));
    expect(text('my-cards-item-1-front')).toBe(stemOf(Q2));
    expect(screen.getAllByRole('button', { name: f.removeCard })).toHaveLength(2);
  });

  it('Remove asks first: Cancel keeps the card, Remove deletes it with its outbox event', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    const { app, clock } = await openApp('/home');
    addMyCards(app, clock, [Q1, Q2]);
    await act(() => router.push('/flashcards'));
    await fireEvent.press(await screen.findByTestId('flashcards-deck-my-cards-list'));
    await fireEvent.press(await screen.findByTestId('my-cards-item-0-remove'));
    expect(screen.getByText(f.removeTitle)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('my-cards-remove-dialog-cancel'));
    expect(screen.queryByText(f.removeTitle)).toBeNull();
    expect(count(app, 'personal_cards')).toBe(2);

    await fireEvent.press(screen.getByTestId('my-cards-item-0-remove'));
    await fireEvent.press(screen.getByTestId('my-cards-remove-dialog-remove'));
    expect(count(app, 'personal_cards')).toBe(1);
    expect(rows(app.raw, 'SELECT entity, operation FROM outbox ORDER BY rowid').pop()).toEqual({
      entity: 'personal_card',
      operation: 'delete',
    });
    expect(announce).toHaveBeenCalledWith(f.removed);
    expect(text('my-cards-count')).toBe('1 card');
    expect(text('my-cards-item-0-front')).toBe(stemOf(Q2));

    // Removing the last card shows the empty state; back returns to the decks.
    await fireEvent.press(screen.getByTestId('my-cards-item-0-remove'));
    await fireEvent.press(screen.getByTestId('my-cards-remove-dialog-remove'));
    expect(screen.getByTestId('my-cards-empty')).toBeTruthy();
    expect(count(app, 'personal_cards')).toBe(0);
    await fireEvent.press(screen.getByTestId('my-cards-back'));
    await waitFor(() => expect(app.getPathname()).toBe('/flashcards'));
    expect(await screen.findByTestId('flashcards-deck-my-cards-empty')).toBeTruthy();
  });

  it('shows an error and keeps the list when the card cannot be removed', async () => {
    const { app, clock } = await openApp('/home');
    addMyCards(app, clock, [Q1]);
    await act(() => router.push('/flashcards/my-cards'));
    await fireEvent.press(await screen.findByTestId('my-cards-item-0-remove'));
    // The card disappears behind the screen's back: the service answers not_found.
    app.raw.run('DELETE FROM personal_cards');
    await fireEvent.press(screen.getByTestId('my-cards-remove-dialog-remove'));
    expect(text('my-cards-error-message')).toBe(f.addError);
    expect(screen.getByTestId('my-cards-item-0')).toBeTruthy();
  });

  it('See cards is not offered while My cards is empty', async () => {
    await openApp();
    expect(await screen.findByTestId('flashcards-deck-my-cards-empty')).toBeTruthy();
    expect(screen.queryByTestId('flashcards-deck-my-cards-list')).toBeNull();
    expect(screen.queryByText(f.seeCards)).toBeNull();
  });
});

describe('Remove in a My cards session (PROMPT 017, 1c)', () => {
  it('removes the current card after confirming and shows the next one', async () => {
    const { app, clock } = await openApp('/home');
    addMyCards(app, clock, [Q1, Q2, Q3]);
    await act(() => router.push('/flashcards/study?deck=my-cards'));
    expect(await screen.findByTestId('flashcards-study')).toBeTruthy();
    expect(text('flashcards-front')).toBe(stemOf(Q1));
    expect(screen.getByText('1 of 3')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('flashcards-remove'));
    expect(screen.getByText(f.removeTitle)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('flashcards-remove-dialog-cancel'));
    expect(count(app, 'personal_cards')).toBe(3);
    expect(text('flashcards-front')).toBe(stemOf(Q1));

    await fireEvent.press(screen.getByTestId('flashcards-remove'));
    await fireEvent.press(screen.getByTestId('flashcards-remove-dialog-remove'));
    expect(count(app, 'personal_cards')).toBe(2);
    expect(text('flashcards-front')).toBe(stemOf(Q2));
    expect(screen.getByText('1 of 2')).toBeTruthy();

    // Rate the next card, then remove the last one: the session ends with its summary.
    await rateShown('good');
    expect(text('flashcards-front')).toBe(stemOf(Q3));
    await fireEvent.press(screen.getByTestId('flashcards-show-answer'));
    await fireEvent.press(screen.getByTestId('flashcards-remove'));
    await fireEvent.press(screen.getByTestId('flashcards-remove-dialog-remove'));
    expect(await screen.findByTestId('flashcards-summary')).toBeTruthy();
    expect(text('flashcards-summary-studied')).toBe(f.summaryStudied(1));
    expect(count(app, 'personal_cards')).toBe(1);
    expect(count(app, 'flashcard_reviews')).toBe(1);
  });

  it('keeps the card with an error when it cannot be removed', async () => {
    const { app, clock } = await openApp('/home');
    addMyCards(app, clock, [Q1, Q2]);
    await act(() => router.push('/flashcards/study?deck=my-cards'));
    expect(await screen.findByTestId('flashcards-study')).toBeTruthy();
    app.raw.run('DELETE FROM personal_cards');
    await fireEvent.press(screen.getByTestId('flashcards-remove'));
    await fireEvent.press(screen.getByTestId('flashcards-remove-dialog-remove'));
    expect(text('flashcards-remove-error')).toBe(f.addError);
    expect(text('flashcards-front')).toBe(stemOf(Q1));
    expect(screen.getByText('1 of 2')).toBeTruthy();
  });

  it('is not offered in a domain deck session', async () => {
    const { app } = await openApp();
    await startMedications(app);
    expect(screen.queryByTestId('flashcards-remove')).toBeNull();
    expect(screen.queryByText(f.removeCurrent)).toBeNull();
  });
});

describe('Flashcards tab (4a)', () => {
  it('lists the four domain decks and My cards, with counts and due in text', async () => {
    await openApp();
    expect(await screen.findByTestId('flashcards-decks')).toBeTruthy();
    for (const key of [
      'medications',
      'patient_safety',
      'order_entry',
      'federal_requirements',
      'my-cards',
    ]) {
      expect(screen.getByTestId(`flashcards-deck-${key}`)).toBeTruthy();
    }
    expect(text('flashcards-deck-medications-total')).toBe('50 cards');
    expect(text('flashcards-deck-medications-counts')).toBe('New 50 · Learning 0 · Mastered 0');
    expect(text('flashcards-deck-medications-due')).toBe('Nothing due today');
    expect(text('flashcards-deck-patient_safety-total')).toBe('10 cards');
    expect(text('flashcards-deck-my-cards-empty')).toBe(f.myCardsEmpty);
    expect(screen.queryByTestId('flashcards-deck-my-cards-study')).toBeNull();
  });

  it('shows an empty state when no flashcards are installed', async () => {
    await openApp('/flashcards', { content: false });
    expect(await screen.findByTestId('flashcards-empty')).toBeTruthy();
  });
});

describe('free limit (D53)', () => {
  it('free users see 50 of 60 Medications cards, the rest counted as locked with See plans', async () => {
    const { app } = await openApp();
    expect(await screen.findByTestId('flashcards-deck-medications-locked')).toBeTruthy();
    expect(text('flashcards-deck-medications-locked')).toBe('10 more cards with Premium');
    expect(screen.queryByTestId('flashcards-deck-patient_safety-locked')).toBeNull();
    await fireEvent.press(screen.getByTestId('flashcards-deck-medications-see-plans'));
    await waitFor(() => expect(app.getPathname()).toBe('/paywall'));
  });

  it('full access sees all 60 cards and nothing locked', async () => {
    await openApp('/flashcards', { policy: fullAccess });
    expect(await screen.findByTestId('flashcards-decks')).toBeTruthy();
    expect(text('flashcards-deck-medications-total')).toBe('60 cards');
    expect(screen.queryByTestId('flashcards-deck-medications-locked')).toBeNull();
  });
});

describe('study session (4b to 4e)', () => {
  it('shows the front, reveals the back, saves each rating with its outbox event, then a summary', async () => {
    const { app } = await openApp();
    const announce = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => undefined);
    await startMedications(app);
    expect(keepAwakeActive()).toEqual([]);
    expect(text('flashcards-deck-title')).toBe('Medications');
    expect(screen.getByText('1 of 20')).toBeTruthy();
    expect(text('flashcards-front')).toBe(MEDS[0]!.front);
    expect(screen.queryByTestId('flashcards-rate-good')).toBeNull();

    await fireEvent.press(screen.getByTestId('flashcards-show-answer'));
    expect(text('flashcards-back-text')).toBe('Atorvastatin');
    expect(text('flashcards-chip')).toBe('Medications · Answer');
    expect(announce).toHaveBeenCalledWith('Answer: Atorvastatin');

    await fireEvent.press(screen.getByTestId('flashcards-rate-good'));
    expect(count(app, 'flashcard_reviews')).toBe(1);
    expect(rows(app.raw, "SELECT entity, operation FROM outbox WHERE entity <> 'profile'")).toEqual(
      [{ entity: 'flashcard_review', operation: 'insert' }],
    );
    expect(screen.getByText('2 of 20')).toBeTruthy();
    expect(text('flashcards-front')).toBe(MEDS[1]!.front);
    expect(text('flashcards-tally')).toBe('Again: 0 · Good: 1 · Easy: 0');

    await rateShown('again');
    await rateShown('easy');
    for (let i = 3; i < 20; i += 1) await rateShown('good');
    expect(await screen.findByTestId('flashcards-summary')).toBeTruthy();
    expect(text('flashcards-summary-studied')).toBe('20 cards studied');
    expect(text('flashcards-summary-again')).toBe('Again: 1');
    expect(text('flashcards-summary-good')).toBe('Good: 18');
    expect(text('flashcards-summary-easy')).toBe('Easy: 1');
    expect(count(app, 'flashcard_reviews')).toBe(20);
    expect(rows(app.raw, "SELECT id FROM outbox WHERE entity <> 'profile'")).toHaveLength(20);

    await fireEvent.press(screen.getByTestId('flashcards-done'));
    await waitFor(() => expect(app.getPathname()).toBe('/flashcards'));
    // The Again card is due today; the others are learning and not due.
    expect(await screen.findByText('New 30 · Learning 20 · Mastered 0')).toBeTruthy();
    expect(text('flashcards-deck-medications-due')).toBe('1 due today');
  });

  it('a tap on the card reveals the answer and a second tap turns it back', async () => {
    const { app } = await openApp();
    await startMedications(app);
    await fireEvent.press(screen.getByTestId('flashcards-flip'));
    expect(text('flashcards-back-text')).toBe('Atorvastatin');
    expect(screen.getByTestId('flashcards-rate-again')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('flashcards-flip'));
    expect(text('flashcards-front')).toBe(MEDS[0]!.front);
  });

  it('due cards come first, the oldest due first', async () => {
    const { app, clock } = await openApp();
    await startMedications(app);
    await rateShown('good'); // D001 due tomorrow
    await rateShown('again'); // D002 due today
    await pressBack();
    await fireEvent.press(await screen.findByTestId('flashcards-leave-dialog-leave'));
    await waitFor(() => expect(app.getPathname()).toBe('/flashcards'));
    clock.set(clock.read() + 24 * 3_600_000);
    await startMedications(app);
    expect(text('flashcards-front')).toBe(MEDS[1]!.front);
    await rateShown('easy');
    expect(text('flashcards-front')).toBe(MEDS[0]!.front);
    await rateShown('easy');
    expect(text('flashcards-front')).toBe(MEDS[2]!.front);
  });

  it('leaving mid-session asks first; ratings stay saved and the session is not resumed', async () => {
    const { app } = await openApp();
    await startMedications(app);
    await rateShown('easy');
    await fireEvent.press(screen.getByTestId('flashcards-close'));
    expect(await screen.findByTestId('flashcards-leave-dialog')).toBeTruthy();
    expect(screen.getByText(f.leaveMessage)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('flashcards-leave-dialog-stay'));
    expect(screen.getByText('2 of 20')).toBeTruthy();

    await pressBack(); // the Android back button asks too
    await fireEvent.press(await screen.findByTestId('flashcards-leave-dialog-leave'));
    await waitFor(() => expect(app.getPathname()).toBe('/flashcards'));
    expect(count(app, 'flashcard_reviews')).toBe(1);

    // A new session starts from the beginning of what is due or new: D001 is not due today.
    await startMedications(app);
    expect(screen.getByText('1 of 20')).toBeTruthy();
    expect(text('flashcards-front')).toBe(MEDS[1]!.front);
  });

  it('locked cards never appear in a session', async () => {
    const { app } = await openApp();
    const locked = new Set(MEDS.slice(50).map((c) => c.front));
    for (let round = 0; round < 3; round += 1) {
      await startMedications(app);
      for (let i = 0; i < 20; i += 1) {
        const shown = screen.queryByTestId('flashcards-front');
        if (shown === null) break;
        expect(locked.has(shown.props.children as string)).toBe(false);
        await rateShown('easy');
      }
      await fireEvent.press(await screen.findByTestId('flashcards-done'));
      await waitFor(() => expect(app.getPathname()).toBe('/flashcards'));
    }
    expect(text('flashcards-deck-medications-locked')).toBe('10 more cards with Premium');
    const reviewed = rows(app.raw, 'SELECT DISTINCT card_id FROM flashcard_reviews').map(
      (r) => r.card_id,
    );
    expect(reviewed).toHaveLength(50);
    expect(reviewed.some((id) => MEDS.slice(50).some((c) => c.id === id))).toBe(false);
  });

  it('a deck with nothing due or new shows an empty session', async () => {
    const { app } = await openApp('/flashcards/study?domain=patient_safety');
    expect(await screen.findByTestId('flashcards-study')).toBeTruthy();
    for (let i = 0; i < 10; i += 1) await rateShown('easy');
    await fireEvent.press(await screen.findByTestId('flashcards-done'));
    await waitFor(() => expect(app.getPathname()).not.toBe('/flashcards/study'));
    await act(() => router.push('/flashcards/study?domain=patient_safety'));
    expect(await screen.findByTestId('flashcards-study-empty')).toBeTruthy();
  });
});

describe('Reduce Motion (4c)', () => {
  it('the card flips with an animation when Reduce Motion is off', async () => {
    const { app } = await openApp();
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    await startMedications(app);
    const timing = jest.spyOn(Animated, 'timing');
    await fireEvent.press(screen.getByTestId('flashcards-show-answer'));
    expect(timing).toHaveBeenCalled();
  });

  it('there is no flip animation when Reduce Motion is on', async () => {
    const { app } = await openApp();
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    await startMedications(app);
    await act(async () => undefined); // lets the Reduce Motion answer arrive
    const timing = jest.spyOn(Animated, 'timing');
    await fireEvent.press(screen.getByTestId('flashcards-show-answer'));
    expect(text('flashcards-back-text')).toBe('Atorvastatin');
    expect(timing).not.toHaveBeenCalled();
  });
});

describe('Add to flashcards (D54)', () => {
  async function checkPracticeAnswer(app: App) {
    await act(() => router.push('/practice/session?kind=mixed&size=5&source=practice'));
    expect(await screen.findByTestId('practice-session-stem')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('practice-option-0'));
    await fireEvent.press(screen.getByTestId('practice-check'));
    expect(await screen.findByTestId('practice-add-card')).toBeTruthy();
    expect(app.getPathname()).toBe('/practice/session');
  }

  it('from practice feedback: adds, blocks a duplicate, and can be removed', async () => {
    const { app } = await openApp('/home');
    expect(screen.queryByTestId('practice-add-card')).toBeNull();
    await checkPracticeAnswer(app);
    const stem = text('practice-session-stem');
    await fireEvent.press(screen.getByTestId('practice-add-card-add'));
    expect(text('practice-add-card-message')).toBe(f.added);
    expect(rows(app.raw, 'SELECT question_id FROM personal_cards')).toHaveLength(1);
    expect(rows(app.raw, 'SELECT entity, operation FROM outbox ORDER BY rowid').pop()).toEqual({
      entity: 'personal_card',
      operation: 'insert',
    });

    const questionId = String(
      rows(app.raw, 'SELECT question_id FROM personal_cards')[0]!.question_id,
    );
    expect(PTCE_QUESTIONS.get(questionId)!.stem).toBe(stem);

    await fireEvent.press(screen.getByTestId('practice-add-card-remove'));
    expect(text('practice-add-card-message')).toBe(f.removed);
    expect(count(app, 'personal_cards')).toBe(0);
    expect(screen.getByTestId('practice-add-card-add')).toBeTruthy();
  });

  it('a question already in My cards says so in answer review, and the card is studied in My cards', async () => {
    const { app, clock } = await openApp('/home');
    const id = seedSimulation(seedingService(app.db, clock), clock, { correct: 40 });
    const first = PTCE_FORM.items[0]!;
    await act(() => router.push(`/review/${id}`));
    await fireEvent.press(await screen.findByTestId(`review-item-${first.position}`));
    expect(await screen.findByTestId('review-detail')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('review-add-card-add'));
    expect(text('review-add-card-message')).toBe(f.added);

    // Open the same question again: it is already a card.
    await fireEvent.press(screen.getByTestId('review-next'));
    await fireEvent.press(screen.getByTestId('review-previous'));
    expect(text('review-add-card-message')).toBe(f.already);
    expect(screen.queryByTestId('review-add-card-add')).toBeNull();
    expect(count(app, 'personal_cards')).toBe(1);

    // My cards: outside the limit, front = stem, back = correct answer and explanation.
    await act(() => router.push('/flashcards/study?deck=my-cards'));
    expect(await screen.findByTestId('flashcards-study')).toBeTruthy();
    const question = PTCE_QUESTIONS.get(first.questionId)!;
    expect(text('flashcards-front')).toBe(question.stem);
    expect(screen.getByText('1 of 1')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('flashcards-show-answer'));
    expect(text('flashcards-back-text')).toBe(question.options[question.correct_index]);
    expect(text('flashcards-back-detail')).toBe(question.explanation);
    await fireEvent.press(screen.getByTestId('flashcards-rate-good'));
    expect(rows(app.raw, 'SELECT source FROM flashcard_reviews')).toEqual([{ source: 'my-cards' }]);
  });

  it('is not offered while the question is in a simulation in progress', async () => {
    const { app, clock } = await openApp('/home');
    const service = seedingService(app.db, clock);
    const submitted = seedSimulation(service, clock, { correct: 40 });
    seedSimulation(service, clock, { correct: 10, inProgress: true });
    await act(() => router.push(`/review/${submitted}`));
    await fireEvent.press(await screen.findByTestId('review-item-1'));
    expect(await screen.findByTestId('review-detail')).toBeTruthy();
    expect(screen.queryByTestId('review-add-card')).toBeNull();
    expect(screen.queryByText(f.add)).toBeNull();
  });
});
