import { z } from 'zod';

import { slugSchema } from '@/config/schemas/common';
import { examConfigSchema, type ExamConfig } from '@/config/schemas/examConfig';
import {
  deckCounts,
  deriveProgress,
  FLASHCARD_RATINGS,
  isDue,
  pickStudyCards,
  type CardProgress,
  type CardReview,
  type DeckCounts,
  type FlashcardRating,
} from '@/engine';
import { deviceCalendar, type LocalCalendar } from '@/lib/dates';

import type { AppDatabase } from '../db/database';
import type { IdGenerator } from '../ids';
import { createContentRepository } from '../repositories/contentRepository';
import {
  createFlashcardRepository,
  type FlashcardRepository,
  type FlashcardReview,
  type PersonalCard,
  type StoredFlashcard,
} from '../repositories/flashcardRepository';
import {
  createOutboxRepository,
  OUTBOX_EVENT_VERSION,
  type OutboxEvent,
} from '../repositories/outboxRepository';
import {
  DATABASE_ERROR_MESSAGE,
  failure,
  isEpochMs,
  type Clock,
  type Failure,
} from '../repositories/shared';
import { freeFormsOnlyPolicy, type AccessPolicy } from './accessPolicy';
import type { PracticeService } from './practiceService';

/*
 * Flashcards (PROMPT 016).
 *
 * - One deck per exam domain (content cards in content order) and a "My cards" deck of personal
 *   cards made from questions (D54).
 * - Free limit (D53): each domain deck offers only its first N cards in content order, N from the
 *   exam config (freeTier.flashcardsPerDomain) unless the access policy says otherwise. The rest
 *   are locked: counted, never studied. My cards are outside the limit.
 * - Scheduling (D52) is derived from the review log by the engine; "today" is the local date of
 *   the injected clock (D29) on the injected calendar.
 * - Every review and personal card change is written with its outbox event in one transaction
 *   (D23). Events carry ids only.
 * - Personal cards are only made from questions practice may show (accessible, D25, and not in the
 *   simulation in progress, D46), and My cards leaves those out while a simulation is open.
 */

export type DeckRef =
  { readonly kind: 'domain'; readonly domainId: string } | { readonly kind: 'my-cards' };

export interface DeckSummary {
  readonly deck: DeckRef;
  /** Cards the user may study. */
  readonly available: number;
  /** Cards beyond the free limit (always 0 for My cards). */
  readonly locked: number;
  /** New, learning, mastered and due today, over the available cards. */
  readonly counts: DeckCounts;
}

/** Today's plan (PROMPT 018, D59): the cards due at the start of today and today's reviews. */
export interface DueToday {
  /** Cards the user may study that were due at the start of today (before today's reviews). */
  readonly dueAtStart: number;
  /** How many of those have not been reviewed today. */
  readonly dueAtStartLeft: number;
  /** Reviews given today, any card of the exam. */
  readonly reviewsToday: number;
}

export type StudyCard =
  | { readonly kind: 'deck'; readonly id: string; readonly front: string; readonly back: string }
  | {
      readonly kind: 'personal';
      readonly id: string;
      readonly questionId: string;
      /** The question's stem. */
      readonly front: string;
      /** The correct option's text. */
      readonly answer: string;
      readonly explanation: string;
    };

/** A personal card as My cards shows and studies it. */
export type PersonalStudyCard = Extract<StudyCard, { readonly kind: 'personal' }>;

export type PersonalCardStatus =
  | { readonly kind: 'available' }
  | { readonly kind: 'added'; readonly cardId: string }
  /** The question cannot become a card now (locked, or in the simulation in progress). */
  | { readonly kind: 'unavailable' };

export type FlashcardErrorCode =
  | 'invalid_input'
  | 'unknown_exam'
  | 'invalid_exam_config'
  | 'invalid_clock'
  | 'not_found'
  | 'not_studyable'
  | 'already_added'
  | 'not_eligible'
  | 'invalid_stored_data'
  | 'storage_error';

export type FlashcardFailure = Failure<FlashcardErrorCode>;

export interface FlashcardService {
  /** The domain decks in config order, then My cards; and the per-domain limit (null = none). */
  decks(examId: string):
    | {
        readonly ok: true;
        readonly decks: readonly DeckSummary[];
        readonly limit: number | null;
      }
    | FlashcardFailure;
  /** Up to 20 cards to study now: due first (oldest due first), then new in deck order. */
  buildSession(
    examId: string,
    deck: DeckRef,
  ): { readonly ok: true; readonly cards: readonly StudyCard[] } | FlashcardFailure;
  /** Saves one rating of a card the user may study in this deck. */
  rate(
    examId: string,
    deck: DeckRef,
    cardId: string,
    rating: FlashcardRating,
  ): { readonly ok: true; readonly review: FlashcardReview } | FlashcardFailure;
  /** Whether a question is in My cards, can be added, or cannot be added now. */
  personalCardStatus(
    examId: string,
    questionId: string,
  ): { readonly ok: true; readonly status: PersonalCardStatus } | FlashcardFailure;
  /** Adds a question to My cards. 'already_added' when it is there: nothing changes. */
  addPersonalCard(
    examId: string,
    questionId: string,
  ): { readonly ok: true; readonly card: PersonalCard } | FlashcardFailure;
  /** Removes a personal card. 'not_found' when there is none. */
  removePersonalCard(examId: string, cardId: string): { readonly ok: true } | FlashcardFailure;
  /**
   * The My cards list (PROMPT 017, 1b): the personal cards the user may study now, oldest first,
   * the same cards the My cards deck counts.
   */
  personalCards(
    examId: string,
  ): { readonly ok: true; readonly cards: readonly PersonalStudyCard[] } | FlashcardFailure;
  /** Today's plan (PROMPT 018): due cards at the start of today, and today's reviews. Reads only. */
  dueToday(examId: string): { readonly ok: true; readonly due: DueToday } | FlashcardFailure;
}

export interface FlashcardServiceDeps {
  readonly db: AppDatabase;
  readonly clock: Clock;
  readonly newId: IdGenerator;
  readonly getExamConfig: (examId: string) => unknown;
  readonly accessPolicy?: AccessPolicy;
  /** Which questions practice may show (accessibility and the simulation in progress). */
  readonly practice: PracticeService;
  readonly calendar?: LocalCalendar;
}

class RollBack extends Error {
  constructor(readonly failure: FlashcardFailure) {
    super(failure.error.code);
  }
}

const fail = (code: FlashcardErrorCode, message: string): FlashcardFailure =>
  failure(code, message);

function isFailure(value: unknown): value is FlashcardFailure {
  return typeof value === 'object' && value !== null && 'ok' in value && value.ok === false;
}

/** The deck's cards: what may be studied, in deck order, and how many are locked. */
interface DeckCards {
  readonly available: readonly StudyCard[];
  readonly locked: number;
}

export function createFlashcardService(deps: FlashcardServiceDeps): FlashcardService {
  const { db, clock, newId, getExamConfig, practice } = deps;
  const accessPolicy = deps.accessPolicy ?? freeFormsOnlyPolicy;
  const calendar = deps.calendar ?? deviceCalendar;
  const repo: FlashcardRepository = createFlashcardRepository({ db });
  const content = createContentRepository({ db, clock, getExamConfig });

  function readClock(): number | FlashcardFailure {
    const now = clock();
    return isEpochMs(now) ? now : fail('invalid_clock', 'the clock did not return a valid time');
  }

  function loadExam(examId: string): ExamConfig | FlashcardFailure {
    if (!slugSchema.safeParse(examId).success)
      return fail('invalid_input', 'the exam id is not valid');
    const raw = getExamConfig(examId);
    if (raw === undefined) return fail('unknown_exam', `exam "${examId}" is not configured`);
    const parsed = examConfigSchema.safeParse(raw);
    return parsed.success
      ? parsed.data
      : fail('invalid_exam_config', `the config of exam "${examId}" is not valid`);
  }

  /** Cards per domain deck. Deny by default: without a policy answer the config limit applies. */
  function limitOf(exam: ExamConfig): number | null {
    return accessPolicy.flashcardsPerDomain === undefined
      ? exam.freeTier.flashcardsPerDomain
      : accessPolicy.flashcardsPerDomain(exam);
  }

  function checkDeck(exam: ExamConfig, deck: DeckRef): FlashcardFailure | null {
    if (deck.kind === 'my-cards') return null;
    return exam.domains.some((d) => d.id === deck.domainId)
      ? null
      : fail('not_found', 'the deck is not part of this exam');
  }

  /** Questions that may become (or be studied as) personal cards now. */
  function openQuestions(exam: ExamConfig): ReadonlySet<string> | FlashcardFailure {
    const eligible = practice.eligibleQuestions(exam.id);
    if (!eligible.ok) return fail('invalid_stored_data', eligible.error.message);
    return new Set(eligible.questions.map((q) => q.id).filter((id) => !eligible.excluded.has(id)));
  }

  function domainCards(
    stored: readonly StoredFlashcard[],
    domainId: string,
    limit: number | null,
  ): DeckCards {
    const all = stored.filter((s) => s.card.domain === domainId);
    const open = limit === null ? all : all.slice(0, Math.max(0, limit));
    return {
      available: open.map(({ card }) => ({
        kind: 'deck',
        id: card.id,
        front: card.front,
        back: card.back,
      })),
      locked: all.length - open.length,
    };
  }

  function myCards(exam: ExamConfig): DeckCards | FlashcardFailure {
    const listed = repo.listPersonalCards(exam.id);
    if (!listed.ok) return fail('invalid_stored_data', listed.error.message);
    const open = openQuestions(exam);
    if (isFailure(open)) return open;
    const shown = listed.cards.filter((c) => open.has(c.questionId));
    const read = content.getQuestionsByIds(shown.map((c) => c.questionId));
    const byId = new Map(read.questions.map((q) => [q.id, q] as const));
    const available: StudyCard[] = [];
    for (const card of shown) {
      const question = byId.get(card.questionId);
      const answer = question?.options[question.correct_index];
      if (question === undefined || answer === undefined) continue;
      available.push({
        kind: 'personal',
        id: card.id,
        questionId: question.id,
        front: question.stem,
        answer,
        explanation: question.explanation,
      });
    }
    return { available, locked: 0 };
  }

  function deckCards(exam: ExamConfig, deck: DeckRef): DeckCards | FlashcardFailure {
    if (deck.kind === 'my-cards') return myCards(exam);
    const stored = repo.listCards(exam.id);
    if (!stored.ok) return fail('invalid_stored_data', stored.error.message);
    return domainCards(stored.cards, deck.domainId, limitOf(exam));
  }

  function progressOf(exam: ExamConfig): Map<string, CardProgress> | FlashcardFailure {
    const logged = repo.listCardReviews(exam.id);
    if (!logged.ok) return fail('invalid_stored_data', logged.error.message);
    return deriveProgress(logged.reviews, calendar.isoDate);
  }

  /** Runs `work` in one transaction with a fresh repository; a RollBack carries its failure out. */
  function inTransaction<T>(work: (tx: AppDatabase) => T): T | FlashcardFailure {
    try {
      return db.transaction((tx) => work(tx));
    } catch (error) {
      return error instanceof RollBack
        ? error.failure
        : fail('storage_error', DATABASE_ERROR_MESSAGE);
    }
  }

  function enqueue(tx: AppDatabase, event: OutboxEvent, now: number): void {
    const queued = createOutboxRepository({ db: tx }).enqueue(event, { now, id: newId() });
    if (!queued.ok) throw new RollBack(fail('storage_error', DATABASE_ERROR_MESSAGE));
  }

  return {
    decks(examId) {
      const exam = loadExam(examId);
      if (isFailure(exam)) return exam;
      const now = readClock();
      if (isFailure(now)) return now;
      const progress = progressOf(exam);
      if (isFailure(progress)) return progress;
      const stored = repo.listCards(exam.id);
      if (!stored.ok) return fail('invalid_stored_data', stored.error.message);
      const limit = limitOf(exam);
      const today = calendar.isoDate(now);
      const summary = (deck: DeckRef, cards: DeckCards): DeckSummary => ({
        deck,
        available: cards.available.length,
        locked: cards.locked,
        counts: deckCounts(
          cards.available.map((c) => c.id),
          progress,
          today,
        ),
      });
      const decks: DeckSummary[] = exam.domains.map((d) =>
        summary({ kind: 'domain', domainId: d.id }, domainCards(stored.cards, d.id, limit)),
      );
      const mine = myCards(exam);
      if (isFailure(mine)) return mine;
      decks.push(summary({ kind: 'my-cards' }, mine));
      return { ok: true, decks, limit };
    },

    dueToday(examId) {
      const exam = loadExam(examId);
      if (isFailure(exam)) return exam;
      const now = readClock();
      if (isFailure(now)) return now;
      const logged = repo.listCardReviews(exam.id);
      if (!logged.ok) return fail('invalid_stored_data', logged.error.message);
      const stored = repo.listCards(exam.id);
      if (!stored.ok) return fail('invalid_stored_data', stored.error.message);
      const mine = myCards(exam);
      if (isFailure(mine)) return mine;
      const today = calendar.isoDate(now);
      const before: CardReview[] = [];
      const reviewedToday = new Set<string>();
      let reviewsToday = 0;
      for (const review of logged.reviews) {
        const day = calendar.isoDate(review.reviewedAt);
        if (day < today) before.push(review);
        else if (day === today) {
          reviewedToday.add(review.cardId);
          reviewsToday += 1;
        }
      }
      // Each card's state as it stood at the start of today.
      const atStart = deriveProgress(before, calendar.isoDate);
      const limit = limitOf(exam);
      const ids = [
        ...exam.domains.flatMap((d) =>
          domainCards(stored.cards, d.id, limit).available.map((c) => c.id),
        ),
        ...mine.available.map((c) => c.id),
      ];
      const due = ids.filter((id) => isDue(atStart.get(id), today));
      return {
        ok: true,
        due: {
          dueAtStart: due.length,
          dueAtStartLeft: due.filter((id) => !reviewedToday.has(id)).length,
          reviewsToday,
        },
      };
    },

    buildSession(examId, deck) {
      const exam = loadExam(examId);
      if (isFailure(exam)) return exam;
      const bad = checkDeck(exam, deck);
      if (bad !== null) return bad;
      const now = readClock();
      if (isFailure(now)) return now;
      const cards = deckCards(exam, deck);
      if (isFailure(cards)) return cards;
      const progress = progressOf(exam);
      if (isFailure(progress)) return progress;
      const byId = new Map(cards.available.map((c) => [c.id, c] as const));
      const ids = pickStudyCards(
        cards.available.map((c) => c.id),
        progress,
        calendar.isoDate(now),
      );
      return { ok: true, cards: ids.map((id) => byId.get(id)!) };
    },

    rate(examId, deck, cardId, rating) {
      const exam = loadExam(examId);
      if (isFailure(exam)) return exam;
      const bad = checkDeck(exam, deck);
      if (bad !== null) return bad;
      if (!(FLASHCARD_RATINGS as readonly string[]).includes(rating)) {
        return fail('invalid_input', 'the rating is not valid');
      }
      const now = readClock();
      if (isFailure(now)) return now;
      const cards = deckCards(exam, deck);
      if (isFailure(cards)) return cards;
      if (!cards.available.some((c) => c.id === cardId)) {
        return fail('not_studyable', 'this card cannot be studied in this deck');
      }
      const review: FlashcardReview = {
        id: newId(),
        examId: exam.id,
        cardId,
        rating,
        reviewedAt: now,
        source: deck.kind === 'my-cards' ? 'my-cards' : 'deck',
      };
      const saved = inTransaction((tx) => {
        const inserted = createFlashcardRepository({ db: tx }).insertReview(review);
        if (!inserted.ok) throw new RollBack(fail('storage_error', DATABASE_ERROR_MESSAGE));
        enqueue(
          tx,
          {
            eventType: 'flashcard.review',
            eventVersion: OUTBOX_EVENT_VERSION,
            reviewId: review.id,
            examId: review.examId,
            cardId: review.cardId,
            rating: review.rating,
            reviewedAt: review.reviewedAt,
            source: review.source,
          },
          now,
        );
        return null;
      });
      return isFailure(saved) ? saved : { ok: true, review };
    },

    personalCardStatus(examId, questionId) {
      const exam = loadExam(examId);
      if (isFailure(exam)) return exam;
      const found = repo.findPersonalCard(exam.id, questionId);
      if (!found.ok) return fail('invalid_stored_data', found.error.message);
      const open = openQuestions(exam);
      if (isFailure(open)) return open;
      if (!open.has(questionId)) return { ok: true, status: { kind: 'unavailable' } };
      return {
        ok: true,
        status:
          found.card === null ? { kind: 'available' } : { kind: 'added', cardId: found.card.id },
      };
    },

    addPersonalCard(examId, questionId) {
      const exam = loadExam(examId);
      if (isFailure(exam)) return exam;
      const now = readClock();
      if (isFailure(now)) return now;
      const open = openQuestions(exam);
      if (isFailure(open)) return open;
      if (!open.has(questionId)) {
        return fail('not_eligible', 'this question cannot be added to flashcards now');
      }
      const card: PersonalCard = { id: newId(), examId: exam.id, questionId, createdAt: now };
      const saved = inTransaction((tx) => {
        const txRepo = createFlashcardRepository({ db: tx });
        const existing = txRepo.findPersonalCard(exam.id, questionId);
        if (!existing.ok) throw new RollBack(fail('storage_error', DATABASE_ERROR_MESSAGE));
        if (existing.card !== null) {
          throw new RollBack(fail('already_added', 'this question is already in My cards'));
        }
        const inserted = txRepo.insertPersonalCard(card);
        if (!inserted.ok) throw new RollBack(fail('storage_error', DATABASE_ERROR_MESSAGE));
        enqueue(
          tx,
          {
            eventType: 'personal_card.add',
            eventVersion: OUTBOX_EVENT_VERSION,
            cardId: card.id,
            examId: card.examId,
            questionId: card.questionId,
            createdAt: card.createdAt,
          },
          now,
        );
        return null;
      });
      return isFailure(saved) ? saved : { ok: true, card };
    },

    removePersonalCard(examId, cardId) {
      const exam = loadExam(examId);
      if (isFailure(exam)) return exam;
      if (!z.uuid().safeParse(cardId).success) {
        return fail('invalid_input', 'the card id is not valid');
      }
      const now = readClock();
      if (isFailure(now)) return now;
      const saved = inTransaction((tx) => {
        const removed = createFlashcardRepository({ db: tx }).deletePersonalCard(exam.id, cardId);
        if (!removed.ok) throw new RollBack(fail('storage_error', DATABASE_ERROR_MESSAGE));
        if (!removed.deleted) throw new RollBack(fail('not_found', 'no personal card has this id'));
        enqueue(
          tx,
          {
            eventType: 'personal_card.remove',
            eventVersion: OUTBOX_EVENT_VERSION,
            cardId,
            examId: exam.id,
            removedAt: now,
          },
          now,
        );
        return null;
      });
      return isFailure(saved) ? saved : { ok: true };
    },

    personalCards(examId) {
      const exam = loadExam(examId);
      if (isFailure(exam)) return exam;
      const mine = myCards(exam);
      if (isFailure(mine)) return mine;
      const cards = mine.available.filter(
        (card): card is PersonalStudyCard => card.kind === 'personal',
      );
      return { ok: true, cards };
    },
  };
}
