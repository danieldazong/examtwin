import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

/**
 * Local (on-device) tables. snake_case column names, epoch-millisecond integers for times, TEXT
 * JSON for structured fields, 0/1 integers for booleans. Changing this file needs a new migration
 * (docs/DEPLOYMENT.md); merged migrations are never edited.
 */

/** Which question bank version and tier is installed for each exam. */
export const contentVersions = sqliteTable(
  'content_versions',
  {
    examId: text('exam_id').primaryKey(),
    bankVersion: integer('bank_version').notNull(),
    tier: text('tier', { enum: ['free', 'premium'] }).notNull(),
    installedAt: integer('installed_at').notNull(),
  },
  (t) => [check('content_versions_tier_check', sql`${t.tier} IN ('free', 'premium')`)],
);

export const questions = sqliteTable(
  'questions',
  {
    id: text('id').primaryKey(),
    examId: text('exam_id').notNull(),
    domain: text('domain').notNull(),
    subtopic: text('subtopic').notNull(),
    questionType: text('question_type').notNull(),
    stem: text('stem').notNull(),
    optionsJson: text('options_json').notNull(),
    correctIndex: integer('correct_index').notNull(),
    explanation: text('explanation').notNull(),
    sourceRef: text('source_ref').notNull(),
    flashcardFront: text('flashcard_front').notNull(),
    flashcardBack: text('flashcard_back').notNull(),
    difficulty: text('difficulty').notNull(),
    status: text('status').notNull(),
    reviewedBy: text('reviewed_by').notNull(),
    version: integer('version').notNull(),
  },
  (t) => [
    index('questions_exam_idx').on(t.examId),
    index('questions_exam_domain_subtopic_idx').on(t.examId, t.domain, t.subtopic),
  ],
);

export const examForms = sqliteTable(
  'exam_forms',
  {
    id: text('id').primaryKey(),
    examId: text('exam_id').notNull(),
    number: integer('number').notNull(),
    isFree: integer('is_free', { mode: 'boolean' }).notNull(),
  },
  (t) => [
    unique('exam_forms_exam_number_unique').on(t.examId, t.number),
    check('exam_forms_is_free_check', sql`${t.isFree} IN (0, 1)`),
  ],
);

export const examFormItems = sqliteTable(
  'exam_form_items',
  {
    formId: text('form_id').notNull(),
    position: integer('position').notNull(),
    questionId: text('question_id').notNull(),
    isPretest: integer('is_pretest', { mode: 'boolean' }).notNull(),
  },
  (t) => [
    primaryKey({ name: 'exam_form_items_pk', columns: [t.formId, t.position] }),
    unique('exam_form_items_form_question_unique').on(t.formId, t.questionId),
    index('exam_form_items_question_idx').on(t.questionId),
    foreignKey({
      name: 'exam_form_items_form_fk',
      columns: [t.formId],
      foreignColumns: [examForms.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'exam_form_items_question_fk',
      columns: [t.questionId],
      foreignColumns: [questions.id],
    }),
    check('exam_form_items_is_pretest_check', sql`${t.isPretest} IN (0, 1)`),
  ],
);

export const ATTEMPT_MODES = ['simulation', 'practice'] as const;

/** One exam attempt. session_json is the engine session (D17); the other columns summarise it. */
export const attempts = sqliteTable(
  'attempts',
  {
    id: text('id').primaryKey(),
    examId: text('exam_id').notNull(),
    formId: text('form_id'),
    mode: text('mode', { enum: ATTEMPT_MODES }).notNull(),
    status: text('status').notNull(),
    startedAt: integer('started_at').notNull(),
    endsAt: integer('ends_at'),
    submittedAt: integer('submitted_at'),
    abandonedAt: integer('abandoned_at'),
    /** Score in tenths of a percent (750 = 75.0%), or null when not scored. */
    scorePct: integer('score_pct'),
    sessionJson: text('session_json').notNull(),
    schemaVersion: integer('schema_version').notNull(),
    updatedAt: integer('updated_at').notNull(),
    /**
     * The question the user was on (1-based position), so the exam reopens there (PROMPT 012,
     * D37). Null for attempts saved before migration 0002, which reopen on question 1.
     */
    currentPosition: integer('current_position'),
    /**
     * The stored result of a submitted simulation (PROMPT 013): JSON validated by
     * attemptResultSchema, written once and never changed. Null while in progress, for abandoned
     * attempts, and for attempts submitted before migration 0003 until their first read.
     */
    resultJson: text('result_json'),
    /** D61, migration 0006: the revision sent with a finished attempt, or taken from the server's. */
    revision: integer('revision').notNull().default(1),
  },
  (t) => [
    index('attempts_exam_status_idx').on(t.examId, t.status),
    index('attempts_exam_started_idx').on(t.examId, t.startedAt),
    check('attempts_mode_check', sql`${t.mode} IN ('simulation', 'practice')`),
  ],
);

/** The exams the user has picked. At most one row has is_current = 1. */
export const userExams = sqliteTable(
  'user_exams',
  {
    examId: text('exam_id').primaryKey(),
    isCurrent: integer('is_current', { mode: 'boolean' }).notNull(),
    /** ISO calendar date (YYYY-MM-DD), or null. */
    examDate: text('exam_date'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    check('user_exams_is_current_check', sql`${t.isCurrent} IN (0, 1)`),
    uniqueIndex('user_exams_one_current_idx')
      .on(t.isCurrent)
      .where(sql`${t.isCurrent} = 1`),
  ],
);

export const OUTBOX_STATUSES = ['pending', 'sent', 'failed'] as const;

/** Changes waiting to be sent to the server (D4), sent by src/data/sync (PROMPT 021). */
export const outbox = sqliteTable(
  'outbox',
  {
    id: text('id').primaryKey(),
    entity: text('entity').notNull(),
    operation: text('operation').notNull(),
    payloadJson: text('payload_json').notNull(),
    createdAt: integer('created_at').notNull(),
    attemptCount: integer('attempt_count').notNull().default(0),
    lastError: text('last_error'),
    status: text('status', { enum: OUTBOX_STATUSES }).notNull().default('pending'),
    // Added in migration 0001 (PROMPT 008).
    /** Events with the same key coalesce while pending (e.g. "attempt:<id>"). */
    dedupeKey: text('dedupe_key'),
    /** Earliest time a retry may be sent (epoch ms); null means "now". */
    nextAttemptAt: integer('next_attempt_at'),
    /** When the row was marked sent (epoch ms), used by purgeSent. */
    sentAt: integer('sent_at'),
    /**
     * Migration 0006 (PROMPT 021): goes up by one whenever a waiting event gets a new payload, so an
     * event that changed while it was being sent is not marked as sent.
     */
    revision: integer('revision').notNull().default(1),
    /** Migration 0007 (PROMPT 021.1, D69): how many rounds of tries this event has failed. */
    failedRounds: integer('failed_rounds').notNull().default(0),
    /** The app version that gave up last: another version tries again at once. */
    failedVersion: text('failed_version'),
  },
  (t) => [
    index('outbox_status_created_idx').on(t.status, t.createdAt),
    uniqueIndex('outbox_pending_dedupe_idx')
      .on(t.dedupeKey)
      .where(sql`${t.status} = 'pending'`),
    check('outbox_status_check', sql`${t.status} IN ('pending', 'sent', 'failed')`),
  ],
);

/**
 * The revision of the last change to the exam choice or date (D61, migration 0006). One row at most;
 * none until the first change is queued for the server.
 */
export const syncProfile = sqliteTable(
  'sync_profile',
  {
    id: integer('id').primaryKey(),
    revision: integer('revision').notNull(),
  },
  (t) => [
    check('sync_profile_one_row_check', sql`${t.id} = 1`),
    check('sync_profile_revision_check', sql`${t.revision} >= 1`),
  ],
);

/**
 * Whose data this phone holds, and when it was last downloaded (PROMPT 022, migration 0008). One row at
 * most; none until the first contact with the server, and none after signing out.
 */
export const syncAccount = sqliteTable(
  'sync_account',
  {
    id: integer('id').primaryKey(),
    /** The account (guest or email) the user's data belongs to. */
    userId: text('user_id').notNull(),
    /** When everything was last downloaded (epoch ms); null until that has worked once. */
    lastFullAt: integer('last_full_at'),
    lastIncrementalAt: integer('last_incremental_at'),
    /** The app version that left out rows it could not read; another version downloads all again. */
    skippedVersion: text('skipped_version'),
    /** Migration 0009 (PROMPT 023): when old sent events were last removed from the outbox. */
    outboxCleanedAt: integer('outbox_cleaned_at'),
    /**
     * Migration 0009 (PROMPT 023, D74): when the user asked to delete this account, once the server has
     * the request. If the account is then gone, this data must be cleared and never sent again.
     */
    deletionRequestedAt: integer('deletion_requested_at'),
    /**
     * Migration 0010 (PROMPT 023.1, D77): whether that account was a guest. Only a guest's data is sent
     * again when its account is lost (D73). Null until the sync has seen the account: then it is not.
     */
    ownerIsGuest: integer('owner_is_guest', { mode: 'boolean' }),
    /**
     * Migration 0011 (PROMPT 023.2, D78): the Supabase project that confirmed this account, from the configured
     * URL (no key). A deletion clears this data only when the project that says so is this one. Null until
     * the configured project has answered for this user.
     */
    project: text('project'),
    /**
     * Migration 0012 (PROMPT 024.1, D81): the email account this guest's data is being added to, written
     * before that account's session is adopted. If the app closes before the data was moved, the next
     * start under that account finishes the move instead of clearing the data. Null when none is.
     */
    mergeInto: text('merge_into'),
    /**
     * Migration 0012 (D81): with merge_into, JSON of the guest's cards that the account already has, from
     * the guest card's id to the account card's id. Their reviews move to the account's card.
     */
    mergeCards: text('merge_cards'),
    /**
     * Migration 0012 (D81): guest progress was added to this account. The exam choice on this phone is the
     * guest's: it waits for the first look at the account's profile, where the account's choice wins.
     */
    profileFromAccount: integer('profile_from_account', { mode: 'boolean' }),
  },
  (t) => [check('sync_account_one_row_check', sql`${t.id} = 1`)],
);

/** How far each server table was downloaded, and the counts of its last run (migration 0008). */
export const syncDownloads = sqliteTable('sync_downloads', {
  table: text('table_name', {
    enum: ['profiles', 'attempts', 'practice_answers', 'flashcard_reviews', 'personal_cards'],
  }).primaryKey(),
  /** The server's changed_at of the newest row seen, exactly as the server wrote it. */
  cursor: text('cursor'),
  rows: integer('rows').notNull(),
  skipped: integer('skipped').notNull(),
});

/** Where a practice answer was given (PROMPT 015). */
export const PRACTICE_SOURCES = ['practice', 'qotd', 'retake', 'domain'] as const;

/**
 * One row per checked practice answer or Question of the Day answer (PROMPT 015, migration 0004).
 * Rows are only ever added. answered_at is UTC epoch milliseconds; day boundaries are worked out
 * from it at local midnight when read (PRD 13.1). is_correct is decided by the service from the
 * stored question, never by the screen.
 */
export const practiceAnswers = sqliteTable(
  'practice_answers',
  {
    id: text('id').primaryKey(),
    examId: text('exam_id').notNull(),
    questionId: text('question_id').notNull(),
    selectedIndex: integer('selected_index').notNull(),
    isCorrect: integer('is_correct', { mode: 'boolean' }).notNull(),
    answeredAt: integer('answered_at').notNull(),
    source: text('source', { enum: PRACTICE_SOURCES }).notNull(),
  },
  (t) => [
    index('practice_answers_exam_answered_idx').on(t.examId, t.answeredAt),
    index('practice_answers_question_idx').on(t.questionId),
    check('practice_answers_is_correct_check', sql`${t.isCorrect} IN (0, 1)`),
    check('practice_answers_selected_check', sql`${t.selectedIndex} >= 0`),
    check(
      'practice_answers_source_check',
      sql`${t.source} IN ('practice', 'qotd', 'retake', 'domain')`,
    ),
  ],
);

/** Flashcard statuses stored on the device (D51). */
export const FLASHCARD_STATUSES_STORED = ['draft', 'approved'] as const;

/**
 * Content flashcards of an exam (PROMPT 016, migration 0005, D51). position is the card's place in
 * the content (0-based, per exam): decks list cards in this order and the free limit (D53) keeps
 * the first cards of each domain by it.
 */
export const flashcards = sqliteTable(
  'flashcards',
  {
    id: text('id').primaryKey(),
    examId: text('exam_id').notNull(),
    domain: text('domain').notNull(),
    subtopic: text('subtopic'),
    front: text('front').notNull(),
    back: text('back').notNull(),
    hint: text('hint'),
    status: text('status', { enum: FLASHCARD_STATUSES_STORED }).notNull(),
    position: integer('position').notNull(),
  },
  (t) => [
    index('flashcards_exam_domain_position_idx').on(t.examId, t.domain, t.position),
    check('flashcards_status_check', sql`${t.status} IN ('draft', 'approved')`),
    check('flashcards_position_check', sql`${t.position} >= 0`),
  ],
);

/** Flashcard ratings (D52). */
export const FLASHCARD_RATINGS = ['again', 'good', 'easy'] as const;
/** Which deck a review was given in (PROMPT 016). */
export const FLASHCARD_REVIEW_SOURCES = ['deck', 'my-cards'] as const;

/**
 * One row per flashcard review (PROMPT 016, migration 0005). Rows are only ever added; each card's
 * Leitner box and due date are worked out from them when read (D52). reviewed_at is UTC epoch ms.
 * card_id is a content flashcard id (source "deck") or a personal card id (source "my-cards").
 */
export const flashcardReviews = sqliteTable(
  'flashcard_reviews',
  {
    id: text('id').primaryKey(),
    examId: text('exam_id').notNull(),
    cardId: text('card_id').notNull(),
    rating: text('rating', { enum: FLASHCARD_RATINGS }).notNull(),
    reviewedAt: integer('reviewed_at').notNull(),
    source: text('source', { enum: FLASHCARD_REVIEW_SOURCES }).notNull(),
  },
  (t) => [
    index('flashcard_reviews_exam_reviewed_idx').on(t.examId, t.reviewedAt),
    index('flashcard_reviews_card_idx').on(t.cardId),
    check('flashcard_reviews_rating_check', sql`${t.rating} IN ('again', 'good', 'easy')`),
    check('flashcard_reviews_source_check', sql`${t.source} IN ('deck', 'my-cards')`),
  ],
);

/**
 * Personal cards made from questions with "Add to flashcards" (PROMPT 016, migration 0005, D54).
 * Only the link is stored: the front (stem) and back (correct answer and explanation) are read from
 * the installed question, so no question text is copied. One card per question per exam.
 */
export const personalCards = sqliteTable(
  'personal_cards',
  {
    id: text('id').primaryKey(),
    examId: text('exam_id').notNull(),
    questionId: text('question_id').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [unique('personal_cards_exam_question_unique').on(t.examId, t.questionId)],
);
