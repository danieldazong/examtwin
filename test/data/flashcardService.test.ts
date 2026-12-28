import { describe, expect, it } from '@jest/globals';

import devFlashcards from '@exams/ptce/dev/dev-flashcards.json';
import devForm from '@exams/ptce/dev/dev-form-1.json';
import devQuestions from '@exams/ptce/dev/dev-questions.json';
import type { Question } from '@/config/schemas/question';
import { createAppData, type AppData } from '@/data/appData';
import { createDevContentService } from '@/data/devContent';
import { createFlashcardRepository } from '@/data/repositories/flashcardRepository';
import type { AccessPolicy } from '@/data/services/accessPolicy';
import type { DeckRef, StudyCard } from '@/data/services/flashcardService';

import { offsetCalendar } from '../helpers/calendar';
import { getExamConfig, NOW, sequentialUuids } from './fixtures';
import { createTestDatabase, rows, type TestDatabase } from './testDb';

/*
 * Flashcards (PROMPT 016): decks, study sessions, the review log with its outbox events, Leitner
 * scheduling in local days (D52), the free limit (D53) and personal cards (D54).
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const REAL_BUNDLE = {
  ptce: { questions: devQuestions, forms: [devForm], flashcards: devFlashcards },
};
const QUESTIONS = devQuestions as Question[];
const MEDS: DeckRef = { kind: 'domain', domainId: 'medications' };
const MINE: DeckRef = { kind: 'my-cards' };
const MED_IDS = devFlashcards.filter((c) => c.domain === 'medications').map((c) => c.id);

const freePolicy: AccessPolicy = {
  canStartForm: (_e, form) =>
    form.isFree ? { allowed: true } : { allowed: false, reason: 'premium_required' },
  canAccessSimulation: () => ({ allowed: true }),
};
/** Full access (premium arrives in M8): every card of every deck. */
const fullAccess: AccessPolicy = { ...freePolicy, flashcardsPerDomain: () => null };

type Raw = TestDatabase['raw'];
const count = (raw: Raw, table: string, where = '1 = 1') =>
  Number(rows(raw, `SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`)[0]!.n);

interface Setup extends TestDatabase {
  readonly app: AppData;
  readonly clock: { now: number };
  readonly zone: { minutes: number };
}

async function setup(options: { policy?: AccessPolicy; now?: number } = {}): Promise<Setup> {
  const test = await createTestDatabase();
  const clock = { now: options.now ?? NOW };
  const zone = { minutes: 0 };
  createDevContentService({
    db: test.db,
    clock: () => clock.now,
    getExamConfig,
    isDev: true,
    bundle: REAL_BUNDLE,
  }).load();
  const app = createAppData(test.db, {
    clock: () => clock.now,
    newId: sequentialUuids(),
    getExamConfig,
    calendar: offsetCalendar(zone),
    accessPolicy: options.policy ?? freePolicy,
  });
  return { ...test, app, clock, zone };
}

function ok<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  if (!result.ok) throw new Error(JSON.stringify(result));
  return result as Extract<T, { ok: true }>;
}

const ids = (cards: readonly StudyCard[]) => cards.map((c) => c.id);
const session = (t: Setup, deck: DeckRef) => ok(t.app.flashcards.buildSession('ptce', deck)).cards;
const deckOf = (t: Setup, deck: DeckRef) =>
  ok(t.app.flashcards.decks('ptce')).decks.find(
    (d) => JSON.stringify(d.deck) === JSON.stringify(deck),
  )!;

describe('decks', () => {
  it('lists one deck per domain in config order, then My cards, with counts in numbers', async () => {
    const t = await setup();
    const result = ok(t.app.flashcards.decks('ptce'));
    expect(result.limit).toBe(50);
    expect(result.decks.map((d) => d.deck)).toEqual([
      { kind: 'domain', domainId: 'medications' },
      { kind: 'domain', domainId: 'patient_safety' },
      { kind: 'domain', domainId: 'order_entry' },
      { kind: 'domain', domainId: 'federal_requirements' },
      { kind: 'my-cards' },
    ]);
    expect(result.decks.map((d) => [d.available, d.locked, d.counts.newCount])).toEqual([
      [50, 10, 50],
      [10, 0, 10],
      [10, 0, 10],
      // The HIPAA card was removed from the development cards (owner, PROMPT 026).
      [9, 0, 9],
      [0, 0, 0],
    ]);
  });

  it('counts learning, mastered and due from the review log', async () => {
    const t = await setup();
    const [a, b, c] = MED_IDS;
    ok(t.app.flashcards.rate('ptce', MEDS, a!, 'again')); // box 1, due today
    ok(t.app.flashcards.rate('ptce', MEDS, b!, 'easy')); // box 3
    ok(t.app.flashcards.rate('ptce', MEDS, c!, 'easy'));
    ok(t.app.flashcards.rate('ptce', MEDS, c!, 'easy')); // box 5
    expect(deckOf(t, MEDS).counts).toEqual({ newCount: 47, learning: 2, mastered: 1, due: 1 });
  });

  it('refuses an unknown exam and an unknown deck', async () => {
    const t = await setup();
    expect(t.app.flashcards.decks('nope')).toMatchObject({ error: { code: 'unknown_exam' } });
    expect(
      t.app.flashcards.buildSession('ptce', { kind: 'domain', domainId: 'alpha' }),
    ).toMatchObject({ error: { code: 'not_found' } });
  });
});

describe('study sessions (4b)', () => {
  it('offers at most 20 new cards in deck order', async () => {
    const t = await setup();
    expect(ids(session(t, MEDS))).toEqual(MED_IDS.slice(0, 20));
    expect(session(t, MEDS)[0]).toEqual({
      kind: 'deck',
      id: 'PTCE-FC-MED-D001',
      front: 'What is the generic name of Lipitor?',
      back: 'Atorvastatin',
    });
  });

  it('puts due cards first, oldest due first, then new cards', async () => {
    const t = await setup();
    const [d1, d2, d3, d4] = MED_IDS;
    ok(t.app.flashcards.rate('ptce', MEDS, d1!, 'good')); // due tomorrow
    ok(t.app.flashcards.rate('ptce', MEDS, d2!, 'again')); // due today
    ok(t.app.flashcards.rate('ptce', MEDS, d3!, 'easy')); // due in 3 days
    expect(ids(session(t, MEDS)).slice(0, 2)).toEqual([d2, d4]);
    t.clock.now += DAY;
    expect(ids(session(t, MEDS)).slice(0, 3)).toEqual([d2, d1, d4]);
  });

  it('a card rated today is not offered again today unless it was Again', async () => {
    const t = await setup();
    const first = session(t, MEDS);
    for (const card of first) ok(t.app.flashcards.rate('ptce', MEDS, card.id, 'good'));
    const next = ids(session(t, MEDS));
    expect(next).toEqual(MED_IDS.slice(20, 40));
  });
});

describe('ratings are saved with their outbox events (D23)', () => {
  it('writes one review and one id-only outbox event per rating', async () => {
    const t = await setup();
    const review = ok(t.app.flashcards.rate('ptce', MEDS, 'PTCE-FC-MED-D001', 'easy')).review;
    expect(
      rows(t.raw, 'SELECT exam_id, card_id, rating, reviewed_at, source FROM flashcard_reviews'),
    ).toEqual([
      {
        exam_id: 'ptce',
        card_id: 'PTCE-FC-MED-D001',
        rating: 'easy',
        reviewed_at: NOW,
        source: 'deck',
      },
    ]);
    const events = rows(t.raw, 'SELECT entity, operation, payload_json FROM outbox');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ entity: 'flashcard_review', operation: 'insert' });
    expect(JSON.parse(String(events[0]!.payload_json))).toEqual({
      eventType: 'flashcard.review',
      eventVersion: 1,
      reviewId: review.id,
      examId: 'ptce',
      cardId: 'PTCE-FC-MED-D001',
      rating: 'easy',
      reviewedAt: NOW,
      source: 'deck',
    });
    expect(String(events[0]!.payload_json)).not.toMatch(/Lipitor|Atorvastatin/);
  });

  it('writes nothing when the outbox refuses the event', async () => {
    const t = await setup();
    t.raw.run(`CREATE TRIGGER refuse_outbox BEFORE INSERT ON outbox
               BEGIN SELECT RAISE(ABORT, 'refused by test'); END;`);
    expect(t.app.flashcards.rate('ptce', MEDS, 'PTCE-FC-MED-D001', 'good')).toMatchObject({
      ok: false,
      error: { code: 'storage_error' },
    });
    expect(count(t.raw, 'flashcard_reviews')).toBe(0);
  });

  it('refuses invalid ratings, cards of another deck and unknown cards', async () => {
    const t = await setup();
    const rate = (cardId: string, rating = 'good') =>
      t.app.flashcards.rate('ptce', MEDS, cardId, rating as 'good');
    expect(rate('PTCE-FC-MED-D001', 'perfect')).toMatchObject({ error: { code: 'invalid_input' } });
    expect(rate('PTCE-FC-SAF-D001')).toMatchObject({ error: { code: 'not_studyable' } });
    expect(rate('PTCE-FC-MED-D999')).toMatchObject({ error: { code: 'not_studyable' } });
    expect(count(t.raw, 'flashcard_reviews')).toBe(0);
    expect(count(t.raw, 'outbox')).toBe(0);
  });
});

describe('local days (D29, D52)', () => {
  it('a Good card becomes due at the next local midnight, in the zone in use', async () => {
    // 2027-01-15 23:00 in UTC+2 (21:00 UTC).
    const evening = Date.UTC(2027, 0, 15, 21);
    const t = await setup({ now: evening });
    t.zone.minutes = 120;
    ok(t.app.flashcards.rate('ptce', MEDS, 'PTCE-FC-MED-D001', 'good'));
    expect(deckOf(t, MEDS).counts.due).toBe(0);
    t.clock.now = evening + 59 * MINUTE; // 23:59 local
    expect(deckOf(t, MEDS).counts.due).toBe(0);
    t.clock.now = evening + 61 * MINUTE; // 00:01 local, next day
    expect(deckOf(t, MEDS).counts.due).toBe(1);
  });

  it('after a time-zone change, due days follow the new zone', async () => {
    // Rated Good at 20:00 in New York (UTC-5) on 2027-01-15 = 01:00 UTC on 2027-01-16.
    const rated = Date.UTC(2027, 0, 16, 1);
    const t = await setup({ now: rated });
    t.zone.minutes = -300;
    ok(t.app.flashcards.rate('ptce', MEDS, 'PTCE-FC-MED-D001', 'good'));
    // In New York the card is due from 2027-01-16 local: 05:00 UTC.
    t.clock.now = Date.UTC(2027, 0, 16, 5, 1);
    expect(deckOf(t, MEDS).counts.due).toBe(1);
    // The user flies to Tokyo (UTC+9): the review was on 2027-01-16 there, due 2027-01-17.
    t.zone.minutes = 540;
    expect(deckOf(t, MEDS).counts.due).toBe(0);
    t.clock.now = Date.UTC(2027, 0, 16, 15, 1); // 00:01 on 2027-01-17 in Tokyo
    expect(deckOf(t, MEDS).counts.due).toBe(1);
  });
});

describe('free limit (D53)', () => {
  it('free users study only the first 50 of 60 Medications cards, in content order', async () => {
    const t = await setup();
    const studied = new Set<string>();
    for (let day = 0; day < 6; day += 1) {
      for (const card of session(t, MEDS)) {
        studied.add(card.id);
        ok(t.app.flashcards.rate('ptce', MEDS, card.id, 'good'));
      }
      t.clock.now += DAY;
    }
    expect([...studied].sort()).toEqual(MED_IDS.slice(0, 50).sort());
    expect(deckOf(t, MEDS)).toMatchObject({ available: 50, locked: 10 });
  });

  it('a locked card can never be rated', async () => {
    const t = await setup();
    expect(t.app.flashcards.rate('ptce', MEDS, MED_IDS[50]!, 'good')).toMatchObject({
      error: { code: 'not_studyable' },
    });
  });

  it('full access sees all 60 cards and nothing locked', async () => {
    const t = await setup({ policy: fullAccess });
    expect(ok(t.app.flashcards.decks('ptce')).limit).toBeNull();
    expect(deckOf(t, MEDS)).toMatchObject({ available: 60, locked: 0 });
    ok(t.app.flashcards.rate('ptce', MEDS, MED_IDS[59]!, 'good'));
  });

  it('the policy can set another number; the config value applies when it is left out', async () => {
    const t = await setup({ policy: { ...freePolicy, flashcardsPerDomain: () => 3 } });
    expect(deckOf(t, MEDS)).toMatchObject({ available: 3, locked: 57 });
    expect(ids(session(t, MEDS))).toEqual(MED_IDS.slice(0, 3));
  });
});

describe('stored reviews that are not valid (PROMPT 017: the lighter review read)', () => {
  it('refuses a review with an impossible time or card id, as before', async () => {
    const t = await setup();
    const [card] = session(t, MEDS);
    ok(t.app.flashcards.rate('ptce', MEDS, card!.id, 'good'));
    t.raw.run('UPDATE flashcard_reviews SET reviewed_at = -1');
    expect(t.app.flashcards.decks('ptce')).toMatchObject({
      ok: false,
      error: { code: 'invalid_stored_data' },
    });
    t.raw.run('UPDATE flashcard_reviews SET reviewed_at = ?, card_id = ?', [NOW, 'not an id']);
    expect(t.app.flashcards.buildSession('ptce', MEDS)).toMatchObject({
      error: { code: 'invalid_stored_data' },
    });
  });
});

describe('My cards (D54)', () => {
  const Q1 = 'PTCE-MED-D001';
  const Q2 = 'PTCE-SAF-D001';

  it('adds a question as a personal card, with an id-only outbox event', async () => {
    const t = await setup();
    expect(ok(t.app.flashcards.personalCardStatus('ptce', Q1)).status).toEqual({
      kind: 'available',
    });
    const card = ok(t.app.flashcards.addPersonalCard('ptce', Q1)).card;
    expect(ok(t.app.flashcards.personalCardStatus('ptce', Q1)).status).toEqual({
      kind: 'added',
      cardId: card.id,
    });
    const events = rows(t.raw, 'SELECT entity, operation, payload_json FROM outbox');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ entity: 'personal_card', operation: 'insert' });
    expect(JSON.parse(String(events[0]!.payload_json))).toEqual({
      eventType: 'personal_card.add',
      eventVersion: 1,
      cardId: card.id,
      examId: 'ptce',
      questionId: Q1,
      createdAt: NOW,
    });
  });

  it('the card shows the stem, the correct answer and the explanation', async () => {
    const t = await setup();
    ok(t.app.flashcards.addPersonalCard('ptce', Q1));
    const question = QUESTIONS.find((q) => q.id === Q1)!;
    const [card] = session(t, MINE);
    expect(card).toMatchObject({
      kind: 'personal',
      questionId: Q1,
      front: question.stem,
      answer: question.options[question.correct_index],
      explanation: question.explanation,
    });
  });

  it('adding the same question twice does nothing the second time', async () => {
    const t = await setup();
    ok(t.app.flashcards.addPersonalCard('ptce', Q1));
    const before = { cards: count(t.raw, 'personal_cards'), outbox: count(t.raw, 'outbox') };
    expect(t.app.flashcards.addPersonalCard('ptce', Q1)).toMatchObject({
      ok: false,
      error: { code: 'already_added' },
    });
    expect({ cards: count(t.raw, 'personal_cards'), outbox: count(t.raw, 'outbox') }).toEqual(
      before,
    );
  });

  it('removes a personal card with an outbox event; removing it again is not_found', async () => {
    const t = await setup();
    const card = ok(t.app.flashcards.addPersonalCard('ptce', Q1)).card;
    ok(t.app.flashcards.removePersonalCard('ptce', card.id));
    expect(count(t.raw, 'personal_cards')).toBe(0);
    expect(rows(t.raw, 'SELECT entity, operation FROM outbox ORDER BY created_at, rowid')).toEqual([
      { entity: 'personal_card', operation: 'insert' },
      { entity: 'personal_card', operation: 'delete' },
    ]);
    expect(t.app.flashcards.removePersonalCard('ptce', card.id)).toMatchObject({
      error: { code: 'not_found' },
    });
    expect(t.app.flashcards.removePersonalCard('ptce', 'PTCE-FC-MED-D001')).toMatchObject({
      error: { code: 'invalid_input' },
    });
    // It can be added again afterwards.
    ok(t.app.flashcards.addPersonalCard('ptce', Q1));
  });

  it('lists My cards oldest first with front, answer and explanation (PROMPT 017, 1b)', async () => {
    const t = await setup({ policy: { ...freePolicy, flashcardsPerDomain: () => 0 } });
    expect(ok(t.app.flashcards.personalCards('ptce')).cards).toEqual([]);
    const first = ok(t.app.flashcards.addPersonalCard('ptce', Q1)).card;
    t.clock.now += MINUTE;
    const second = ok(t.app.flashcards.addPersonalCard('ptce', Q2)).card;
    const listed = ok(t.app.flashcards.personalCards('ptce')).cards;
    expect(listed.map((c) => c.id)).toEqual([first.id, second.id]);
    const question = QUESTIONS.find((q) => q.id === Q1)!;
    expect(listed[0]).toEqual({
      kind: 'personal',
      id: first.id,
      questionId: Q1,
      front: question.stem,
      answer: question.options[question.correct_index],
      explanation: question.explanation,
    });
    // Removing one leaves the other; the list matches the deck count.
    ok(t.app.flashcards.removePersonalCard('ptce', first.id));
    expect(ok(t.app.flashcards.personalCards('ptce')).cards.map((c) => c.id)).toEqual([second.id]);
    expect(deckOf(t, MINE).available).toBe(1);
  });

  it('the My cards list hides cards of a simulation in progress and refuses an unknown exam', async () => {
    const t = await setup();
    ok(t.app.flashcards.addPersonalCard('ptce', Q1));
    const started = ok(t.app.sessions.startSimulation('ptce', 1));
    expect(ok(t.app.flashcards.personalCards('ptce')).cards).toEqual([]);
    ok(t.app.sessions.submit(started.attemptId));
    expect(ok(t.app.flashcards.personalCards('ptce')).cards).toHaveLength(1);
    expect(t.app.flashcards.personalCards('nope')).toMatchObject({ ok: false });
  });

  it('My cards are outside the free limit and rated with source my-cards', async () => {
    const t = await setup({ policy: { ...freePolicy, flashcardsPerDomain: () => 0 } });
    ok(t.app.flashcards.addPersonalCard('ptce', Q1));
    ok(t.app.flashcards.addPersonalCard('ptce', Q2));
    expect(deckOf(t, MEDS)).toMatchObject({ available: 0, locked: 60 });
    expect(deckOf(t, MINE)).toMatchObject({ available: 2, locked: 0 });
    const cards = session(t, MINE);
    expect(cards.map((c) => (c.kind === 'personal' ? c.questionId : null))).toEqual([Q1, Q2]);
    ok(t.app.flashcards.rate('ptce', MINE, cards[0]!.id, 'again'));
    expect(rows(t.raw, 'SELECT source FROM flashcard_reviews')).toEqual([{ source: 'my-cards' }]);
    expect(deckOf(t, MINE).counts).toEqual({ newCount: 1, learning: 1, mastered: 0, due: 1 });
  });

  it('never adds a question of a simulation in progress, and hides such cards until it ends', async () => {
    const t = await setup();
    ok(t.app.flashcards.addPersonalCard('ptce', Q1));
    const started = ok(t.app.sessions.startSimulation('ptce', 1));
    expect(t.app.flashcards.addPersonalCard('ptce', Q2)).toMatchObject({
      error: { code: 'not_eligible' },
    });
    expect(ok(t.app.flashcards.personalCardStatus('ptce', Q2)).status).toEqual({
      kind: 'unavailable',
    });
    expect(ok(t.app.flashcards.personalCardStatus('ptce', Q1)).status).toEqual({
      kind: 'unavailable',
    });
    expect(session(t, MINE)).toEqual([]);
    expect(deckOf(t, MINE).available).toBe(0);
    ok(t.app.sessions.submit(started.attemptId));
    ok(t.app.flashcards.addPersonalCard('ptce', Q2));
    expect(session(t, MINE)).toHaveLength(2);
  });

  it('never adds a question the user cannot open (D25)', async () => {
    const t = await setup({
      policy: {
        canStartForm: () => ({ allowed: false, reason: 'premium_required' }),
        canAccessSimulation: () => ({ allowed: false, reason: 'premium_required' }),
      },
    });
    expect(t.app.flashcards.addPersonalCard('ptce', Q1)).toMatchObject({
      error: { code: 'not_eligible' },
    });
    expect(t.app.flashcards.addPersonalCard('ptce', 'PTCE-NOPE-1')).toMatchObject({
      error: { code: 'not_eligible' },
    });
    expect(count(t.raw, 'personal_cards')).toBe(0);
  });
});

describe("today's plan: due cards (PROMPT 018, D59)", () => {
  const due = (t: Setup) => ok(t.app.flashcards.dueToday('ptce')).due;
  // NOW is 2027-01-15 08:00 UTC; at offset 0 today is 2027-01-15.
  const yesterday = NOW - DAY;

  it('is all zeros with no reviews', async () => {
    const t = await setup();
    expect(due(t)).toEqual({ dueAtStart: 0, dueAtStartLeft: 0, reviewsToday: 0 });
  });

  it('counts the cards due at the start of today, and how many are left after reviewing', async () => {
    const t = await setup();
    const [a, b, c] = MED_IDS;
    t.clock.now = yesterday;
    ok(t.app.flashcards.rate('ptce', MEDS, a!, 'good')); // box 2: due today
    ok(t.app.flashcards.rate('ptce', MEDS, b!, 'again')); // box 1: due yesterday, still due
    ok(t.app.flashcards.rate('ptce', MEDS, c!, 'easy')); // box 3: due in 3 days
    t.clock.now = NOW;
    expect(due(t)).toEqual({ dueAtStart: 2, dueAtStartLeft: 2, reviewsToday: 0 });
    // Again keeps the card due today, but it was reviewed: it no longer counts as left.
    ok(t.app.flashcards.rate('ptce', MEDS, a!, 'again'));
    expect(due(t)).toEqual({ dueAtStart: 2, dueAtStartLeft: 1, reviewsToday: 1 });
    ok(t.app.flashcards.rate('ptce', MEDS, b!, 'good'));
    expect(due(t)).toEqual({ dueAtStart: 2, dueAtStartLeft: 0, reviewsToday: 2 });
  });

  it('a new card first rated Again today is due now, but was not due at the start of today', async () => {
    const t = await setup();
    ok(t.app.flashcards.rate('ptce', MEDS, MED_IDS[0]!, 'again'));
    expect(deckOf(t, MEDS).counts.due).toBe(1);
    expect(due(t)).toEqual({ dueAtStart: 0, dueAtStartLeft: 0, reviewsToday: 1 });
  });

  it('starts again at local midnight', async () => {
    const t = await setup({ now: Date.UTC(2027, 0, 15, 21) }); // 23:00 at UTC+2
    t.zone.minutes = 120;
    ok(t.app.flashcards.rate('ptce', MEDS, MED_IDS[0]!, 'good')); // due from 2027-01-16 local
    t.clock.now = Date.UTC(2027, 0, 15, 21, 59); // 23:59 local
    expect(due(t)).toEqual({ dueAtStart: 0, dueAtStartLeft: 0, reviewsToday: 1 });
    t.clock.now = Date.UTC(2027, 0, 15, 22, 1); // 00:01 local, the next day
    expect(due(t)).toEqual({ dueAtStart: 1, dueAtStartLeft: 1, reviewsToday: 0 });
  });

  it('leaves out locked cards for free users, and counts them with full access', async () => {
    for (const [policy, expected] of [
      [freePolicy, 0],
      [fullAccess, 1],
    ] as const) {
      const t = await setup({ policy });
      const saved = createFlashcardRepository({ db: t.db }).insertReview({
        id: '00000000-0000-4000-a000-000000000001',
        examId: 'ptce',
        cardId: MED_IDS[50]!, // the 51st Medications card: locked for free users
        rating: 'good',
        reviewedAt: yesterday,
        source: 'deck',
      });
      expect(saved.ok).toBe(true);
      expect(due(t).dueAtStart).toBe(expected);
    }
  });

  it('refuses an unknown exam and a clock that is not valid', async () => {
    const t = await setup();
    expect(t.app.flashcards.dueToday('nope')).toMatchObject({ ok: false });
    t.clock.now = Number.NaN;
    expect(t.app.flashcards.dueToday('ptce')).toMatchObject({
      error: { code: 'invalid_clock' },
    });
  });
});
