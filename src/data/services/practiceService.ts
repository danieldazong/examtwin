import { slugSchema } from '@/config/schemas/common';
import { examConfigSchema, type ExamConfig } from '@/config/schemas/examConfig';
import type { Question } from '@/config/schemas/question';
import { currentSubtopicOf, orderPracticeQuestions, pickQuestionOfTheDay } from '@/engine';
import { deviceCalendar, type LocalCalendar } from '@/lib/dates';

import type { AppDatabase } from '../db/database';
import type { IdGenerator } from '../ids';
import { createAttemptRepository, type AttemptRepository } from '../repositories/attemptRepository';
import {
  createContentRepository,
  type ContentRepository,
  type QuestionIndexEntry,
} from '../repositories/contentRepository';
import { createOutboxRepository, OUTBOX_EVENT_VERSION } from '../repositories/outboxRepository';
import {
  createPracticeRepository,
  type PracticeAnswer,
  type PracticeRepository,
  type PracticeSource,
} from '../repositories/practiceRepository';
import {
  DATABASE_ERROR_MESSAGE,
  failure,
  isEpochMs,
  type Clock,
  type Failure,
} from '../repositories/shared';
import { freeFormsOnlyPolicy, type AccessPolicy } from './accessPolicy';
import type { ExamSessionService } from './examSessionService';

/*
 * Practice, the free daily limit and the Question of the Day (PROMPT 015).
 *
 * - Only accessible questions are ever offered: a question must be in at least one form the access
 *   policy lets the user start and in no form it refuses (a question in no form only when the
 *   installed content is free). Questions of a simulation in progress are left out, so practice
 *   never shows the answer to an open exam question.
 * - Every checked answer is written with its outbox event in one transaction (D23). Correctness is
 *   decided here from the stored question, never by the screen.
 * - The free limit counts checked practice answers (not the Question of the Day) per exam per local
 *   day, from the injected clock (D29). Answers are stored in UTC.
 */

/** Practice sources that count toward the free daily limit (everything but the Question of the Day). */
export type PracticeSetSource = Exclude<PracticeSource, 'qotd'>;

/** The largest practice set the service builds (the screens offer smaller sizes). */
export const MAX_PRACTICE_SET_SIZE = 50;

export type PracticeScope =
  | { readonly kind: 'mixed' }
  | { readonly kind: 'domain'; readonly domainId: string }
  | { readonly kind: 'subtopic'; readonly subtopicId: string }
  | { readonly kind: 'retake'; readonly attemptId: string };

export type PracticeErrorCode =
  | 'invalid_input'
  | 'unknown_exam'
  | 'invalid_exam_config'
  | 'invalid_clock'
  | 'not_found'
  /** Every question of the set is in the simulation in progress (PROMPT 016, step 1). */
  | 'in_simulation'
  | 'not_eligible'
  | 'daily_limit_reached'
  | 'already_answered'
  | 'not_question_of_the_day'
  | 'content_missing'
  | 'invalid_stored_data'
  | 'storage_error';

export type PracticeServiceFailure = Failure<PracticeErrorCode>;

export interface DailyUsage {
  /** The daily limit, or null when there is none (premium access, M8). */
  readonly limit: number | null;
  /** Checked practice answers today (local day). The Question of the Day is not counted. */
  readonly used: number;
  /** Questions left today, or null when there is no limit. */
  readonly remaining: number | null;
  /** The next local midnight, epoch ms. */
  readonly resetsAt: number;
}

export interface QuestionStats {
  readonly seen: number;
  readonly correct: number;
  readonly lastSeenAt: number;
  readonly lastCorrect: boolean;
}

export interface CheckedAnswer {
  readonly ok: true;
  readonly answer: PracticeAnswer;
  readonly correctIndex: number;
  readonly usage: DailyUsage;
}

export interface QuestionOfTheDay {
  readonly question: Question;
  /** Today's answer, or null when not answered yet. */
  readonly answer: PracticeAnswer | null;
}

/** The simulation in progress whose questions practice leaves out. */
export interface ActiveSimulation {
  readonly attemptId: string;
  /** Its simulation number, or null if its form is no longer installed. */
  readonly number: number | null;
}

export interface PracticeService {
  dailyUsage(
    examId: string,
  ): { readonly ok: true; readonly usage: DailyUsage } | PracticeServiceFailure;
  /**
   * Accessible questions of an exam, sorted by id (ids, domain and subtopic only), with the ones
   * left out because they are in the simulation in progress (D46) and that simulation.
   */
  eligibleQuestions(examId: string):
    | {
        readonly ok: true;
        readonly questions: readonly QuestionIndexEntry[];
        readonly excluded: ReadonlySet<string>;
        readonly activeSimulation: ActiveSimulation | null;
      }
    | PracticeServiceFailure;
  /** Times seen, times correct, last seen and last result, from the practice log and simulations. */
  questionStats(
    examId: string,
  ):
    | { readonly ok: true; readonly stats: ReadonlyMap<string, QuestionStats> }
    | PracticeServiceFailure;
  /**
   * A practice set in priority order (not seen in 7 days, then last wrong, then the rest; seeded),
   * no repeats, capped at what is left of today's free limit. 'daily_limit_reached' when nothing
   * is left; 'in_simulation' when the scope's only questions are in the simulation in progress;
   * 'not_found' when the scope has no question.
   */
  buildSet(
    examId: string,
    scope: PracticeScope,
    options: { readonly size: number; readonly seed: number },
  ):
    | {
        readonly ok: true;
        readonly questions: readonly Question[];
        readonly usage: DailyUsage;
      }
    | PracticeServiceFailure;
  /** Checks and saves one practice answer (counts toward the limit). */
  checkAnswer(
    examId: string,
    questionId: string,
    selectedIndex: number,
    source: PracticeSetSource,
  ): CheckedAnswer | PracticeServiceFailure;
  /** Today's Question of the Day and today's answer to it, or null when no question is eligible. */
  questionOfTheDay(
    examId: string,
  ): { readonly ok: true; readonly today: QuestionOfTheDay | null } | PracticeServiceFailure;
  /** Saves today's Question of the Day answer, once. Does not count toward the limit. */
  answerQuestionOfTheDay(
    examId: string,
    questionId: string,
    selectedIndex: number,
  ): CheckedAnswer | PracticeServiceFailure;
}

export interface PracticeServiceDeps {
  readonly db: AppDatabase;
  readonly clock: Clock;
  readonly newId: IdGenerator;
  readonly getExamConfig: (examId: string) => unknown;
  readonly accessPolicy?: AccessPolicy;
  /** Used to read (and, for old attempts, compute once) simulation results for the stats. */
  readonly sessions: ExamSessionService;
  /** The user's local days (default: the device time zone). */
  readonly calendar?: LocalCalendar;
}

/** Thrown inside a transaction to roll it back; carries the typed failure out. */
class RollBack extends Error {
  constructor(readonly failure: PracticeServiceFailure) {
    super(failure.error.code);
  }
}

const fail = (code: PracticeErrorCode, message: string): PracticeServiceFailure =>
  failure(code, message);

function isFailure(value: unknown): value is PracticeServiceFailure {
  return typeof value === 'object' && value !== null && 'ok' in value && value.ok === false;
}

/** What eligibility needs: the accessible questions and the free ones (the QOTD pool). */
interface Eligibility {
  readonly accessible: readonly QuestionIndexEntry[];
  readonly free: ReadonlySet<string>;
  /** Questions of the simulation in progress (never offered in practice). */
  readonly inActiveSimulation: ReadonlySet<string>;
  readonly activeSimulation: ActiveSimulation | null;
}

export function createPracticeService(deps: PracticeServiceDeps): PracticeService {
  const { db, clock, newId, getExamConfig, sessions } = deps;
  const accessPolicy = deps.accessPolicy ?? freeFormsOnlyPolicy;
  const calendar = deps.calendar ?? deviceCalendar;
  const content: ContentRepository = createContentRepository({ db, clock, getExamConfig });
  const attempts: AttemptRepository = createAttemptRepository({ db });
  const log: PracticeRepository = createPracticeRepository({ db });

  function readClock(): number | PracticeServiceFailure {
    const now = clock();
    return isEpochMs(now) ? now : fail('invalid_clock', 'the clock did not return a valid time');
  }

  function loadExam(examId: string): ExamConfig | PracticeServiceFailure {
    if (!slugSchema.safeParse(examId).success)
      return fail('invalid_input', 'the exam id is not valid');
    const raw = getExamConfig(examId);
    if (raw === undefined) return fail('unknown_exam', `exam "${examId}" is not configured`);
    const parsed = examConfigSchema.safeParse(raw);
    return parsed.success
      ? parsed.data
      : fail('invalid_exam_config', `the config of exam "${examId}" is not valid`);
  }

  function limitOf(exam: ExamConfig): number | null {
    // Deny by default: without a policy answer the configured free limit applies.
    return accessPolicy.dailyPracticeLimit === undefined
      ? exam.freeTier.dailyPracticeQuestions
      : accessPolicy.dailyPracticeLimit(exam);
  }

  function usageAt(
    repo: PracticeRepository,
    exam: ExamConfig,
    now: number,
  ): DailyUsage | PracticeServiceFailure {
    const day = calendar.dayBounds(now);
    const counted = repo.countAnswers(
      exam.id,
      { from: day.start, to: day.end },
      { excludeSource: 'qotd' },
    );
    if (!counted.ok) return fail('storage_error', DATABASE_ERROR_MESSAGE);
    const limit = limitOf(exam);
    return {
      limit,
      used: counted.count,
      remaining: limit === null ? null : Math.max(0, limit - counted.count),
      resetsAt: day.end,
    };
  }

  function eligibility(exam: ExamConfig): Eligibility | PracticeServiceFailure {
    const forms = content.listForms(exam.id);
    if (!forms.ok) return fail('invalid_stored_data', forms.error.message);
    const allowed = new Set<string>();
    const freeForms = new Set<string>();
    for (const summary of forms.forms) {
      const read = content.getFormById(summary.id);
      if (!read.ok) return fail('invalid_stored_data', read.error.message);
      if (read.form === null) continue;
      if (accessPolicy.canStartForm(exam.id, read.form).allowed) allowed.add(summary.id);
      if (read.form.isFree === true) freeForms.add(summary.id);
    }
    const version = content.getContentVersion(exam.id);
    if (!version.ok) return fail('invalid_stored_data', version.error.message);
    const freeTier = version.version?.tier === 'free';

    const index = content.listQuestionIndex(exam.id);
    if (!index.ok) return fail('invalid_stored_data', index.error.message);
    const accessible: QuestionIndexEntry[] = [];
    const free = new Set<string>();
    for (const stored of index.questions) {
      // A retired question is never offered again (D43, PROMPT 026).
      if (stored.retired) continue;
      // A question installed before PROMPT 026 may carry a former subtopic id: read it as today's
      // when that is known; otherwise it stays in its domain only.
      const entry = {
        ...stored,
        subtopicId:
          currentSubtopicOf(exam, stored.domainId, stored.subtopicId) ?? stored.subtopicId,
      };
      const inForms = entry.formIds.length > 0;
      const ok = inForms ? entry.formIds.every((id) => allowed.has(id)) : freeTier;
      if (!ok) continue;
      accessible.push(entry);
      if (inForms ? entry.formIds.some((id) => freeForms.has(id)) : freeTier) free.add(entry.id);
    }

    const inActiveSimulation = new Set<string>();
    let activeSimulation: ActiveSimulation | null = null;
    const active = attempts.getActiveSummary(exam.id);
    if (!active.ok) return fail('invalid_stored_data', active.error.message);
    if (active.attempt !== null) {
      let number: number | null = null;
      if (active.attempt.formId !== null) {
        const form = content.getFormById(active.attempt.formId);
        if (!form.ok) return fail('invalid_stored_data', form.error.message);
        for (const item of form.form?.items ?? []) inActiveSimulation.add(item.questionId);
        number = form.form?.number ?? null;
      }
      activeSimulation = { attemptId: active.attempt.id, number };
    }
    return { accessible, free, inActiveSimulation, activeSimulation };
  }

  function loadQuestions(ids: readonly string[]): Question[] | PracticeServiceFailure {
    const read = content.getQuestionsByIds(ids);
    if (read.invalid.length > 0) {
      return fail('invalid_stored_data', `${read.invalid.length} stored question(s) are not valid`);
    }
    if (read.missing.length > 0) {
      return fail('content_missing', `${read.missing.length} question(s) are not installed`);
    }
    return [...read.questions];
  }

  function stats(exam: ExamConfig): Map<string, QuestionStats> | PracticeServiceFailure {
    const logged = log.statsByQuestion(exam.id);
    if (!logged.ok) return fail('invalid_stored_data', logged.error.message);
    const result = new Map<string, QuestionStats>(logged.stats);
    const scored = attempts.listScoredResults(exam.id);
    if (!scored.ok) return fail('invalid_stored_data', scored.error.message);
    for (const { attemptId, submittedAt, result: stored } of scored.results) {
      let attemptResult = stored;
      if (attemptResult === null) {
        const read = sessions.getAttemptResult(attemptId);
        if (!read.ok) continue; // An old attempt that cannot be scored adds nothing.
        attemptResult = read.result;
      }
      for (const item of attemptResult.items) {
        if (item.selectedIndex === null) continue; // Only answered questions count as seen.
        const was = result.get(item.questionId);
        // The later answer sets the last result; on a tie the practice answer counts as later.
        const later = was === undefined || submittedAt > was.lastSeenAt;
        result.set(item.questionId, {
          seen: (was?.seen ?? 0) + 1,
          correct: (was?.correct ?? 0) + (item.isCorrect ? 1 : 0),
          lastSeenAt: later ? submittedAt : was.lastSeenAt,
          lastCorrect: later ? item.isCorrect : was.lastCorrect,
        });
      }
    }
    return result;
  }

  function scopeCandidates(
    exam: ExamConfig,
    scope: PracticeScope,
    found: Eligibility,
    includeExcluded = false,
  ): string[] | PracticeServiceFailure {
    const open = includeExcluded
      ? found.accessible
      : found.accessible.filter((q) => !found.inActiveSimulation.has(q.id));
    switch (scope.kind) {
      case 'mixed':
        return open.map((q) => q.id);
      case 'domain':
        if (!exam.domains.some((d) => d.id === scope.domainId)) {
          return fail('invalid_input', 'the domain is not part of this exam');
        }
        return open.filter((q) => q.domainId === scope.domainId).map((q) => q.id);
      case 'subtopic':
        if (!exam.domains.some((d) => d.subtopics.some((s) => s.id === scope.subtopicId))) {
          return fail('invalid_input', 'the subtopic is not part of this exam');
        }
        return open.filter((q) => q.subtopicId === scope.subtopicId).map((q) => q.id);
      case 'retake': {
        const read = sessions.getAttemptResult(scope.attemptId);
        if (!read.ok) return fail('not_found', 'no scored attempt has this id');
        if (read.attempt.examId !== exam.id)
          return fail('not_found', 'the attempt is of another exam');
        const openIds = new Set(open.map((q) => q.id));
        return read.result.items
          .filter((item) => !item.isCorrect && openIds.has(item.questionId))
          .map((item) => item.questionId);
      }
    }
  }

  function check(question: Question, selectedIndex: number): PracticeServiceFailure | null {
    return Number.isSafeInteger(selectedIndex) &&
      selectedIndex >= 0 &&
      selectedIndex < question.options.length
      ? null
      : fail('invalid_input', 'the selected option does not exist');
  }

  /** Writes the answer and its outbox event in ONE transaction (D23); `guard` runs first inside it. */
  function save(
    answer: PracticeAnswer,
    guard: (repo: PracticeRepository) => PracticeServiceFailure | null,
  ): PracticeServiceFailure | null {
    try {
      db.transaction((tx) => {
        const repo = createPracticeRepository({ db: tx });
        const blocked = guard(repo);
        if (blocked !== null) throw new RollBack(blocked);
        const inserted = repo.insert(answer);
        if (!inserted.ok) throw new RollBack(fail('storage_error', DATABASE_ERROR_MESSAGE));
        const queued = createOutboxRepository({ db: tx }).enqueue(
          {
            eventType: 'practice.answer',
            eventVersion: OUTBOX_EVENT_VERSION,
            answerId: answer.id,
            examId: answer.examId,
            questionId: answer.questionId,
            selectedIndex: answer.selectedIndex,
            isCorrect: answer.isCorrect,
            answeredAt: answer.answeredAt,
            source: answer.source,
          },
          { now: answer.answeredAt, id: newId() },
        );
        if (!queued.ok) throw new RollBack(fail('storage_error', DATABASE_ERROR_MESSAGE));
      });
      return null;
    } catch (error) {
      return error instanceof RollBack
        ? error.failure
        : fail('storage_error', DATABASE_ERROR_MESSAGE);
    }
  }

  /** Today's QOTD id (null when none is eligible) and today's QOTD answer, if any. */
  function today(
    exam: ExamConfig,
    now: number,
  ):
    { id: string | null; answer: PracticeAnswer | null; hidden: boolean } | PracticeServiceFailure {
    const day = calendar.dayBounds(now);
    const answered = log.firstAnswer(exam.id, 'qotd', { from: day.start, to: day.end });
    if (!answered.ok) return fail('invalid_stored_data', answered.error.message);
    const found = eligibility(exam);
    if (isFailure(found)) return found;
    const id = pickQuestionOfTheDay([...found.free], exam.id, calendar.isoDate(now));
    // An open simulation's question is never shown before it is answered there.
    const hidden = id !== null && found.inActiveSimulation.has(id);
    return { id, answer: answered.answer, hidden };
  }

  const service: PracticeService = {
    dailyUsage(examId) {
      const exam = loadExam(examId);
      if (isFailure(exam)) return exam;
      const now = readClock();
      if (isFailure(now)) return now;
      const usage = usageAt(log, exam, now);
      return isFailure(usage) ? usage : { ok: true, usage };
    },

    eligibleQuestions(examId) {
      const exam = loadExam(examId);
      if (isFailure(exam)) return exam;
      const found = eligibility(exam);
      return isFailure(found)
        ? found
        : {
            ok: true,
            questions: found.accessible,
            excluded: new Set(
              found.accessible.filter((q) => found.inActiveSimulation.has(q.id)).map((q) => q.id),
            ),
            activeSimulation: found.activeSimulation,
          };
    },

    questionStats(examId) {
      const exam = loadExam(examId);
      if (isFailure(exam)) return exam;
      const result = stats(exam);
      return isFailure(result) ? result : { ok: true, stats: result };
    },

    buildSet(examId, scope, options) {
      const exam = loadExam(examId);
      if (isFailure(exam)) return exam;
      const { size, seed } = options;
      if (!Number.isSafeInteger(size) || size < 1 || size > MAX_PRACTICE_SET_SIZE) {
        return fail('invalid_input', `the set size must be from 1 to ${MAX_PRACTICE_SET_SIZE}`);
      }
      if (!Number.isSafeInteger(seed))
        return fail('invalid_input', 'the seed must be a whole number');
      const now = readClock();
      if (isFailure(now)) return now;
      const usage = usageAt(log, exam, now);
      if (isFailure(usage)) return usage;
      if (usage.remaining === 0)
        return fail('daily_limit_reached', "today's free questions are used");
      const found = eligibility(exam);
      if (isFailure(found)) return found;
      const candidates = scopeCandidates(exam, scope, found);
      if (isFailure(candidates)) return candidates;
      if (candidates.length === 0) {
        const withExcluded = scopeCandidates(exam, scope, found, true);
        const blocked = !isFailure(withExcluded) && withExcluded.length > 0;
        return blocked
          ? fail('in_simulation', 'every question of this set is in the simulation in progress')
          : fail('not_found', 'no question is available for this set');
      }
      const history = stats(exam);
      if (isFailure(history)) return history;
      const cap = usage.remaining === null ? size : Math.min(size, usage.remaining);
      const ids = orderPracticeQuestions(candidates, history, now, seed >>> 0, cap);
      const questions = loadQuestions(ids);
      return isFailure(questions) ? questions : { ok: true, questions, usage };
    },

    checkAnswer(examId, questionId, selectedIndex, source) {
      const exam = loadExam(examId);
      if (isFailure(exam)) return exam;
      if (source === ('qotd' as PracticeSource)) {
        return fail('invalid_input', 'use answerQuestionOfTheDay for the Question of the Day');
      }
      const now = readClock();
      if (isFailure(now)) return now;
      const found = eligibility(exam);
      if (isFailure(found)) return found;
      const entry = found.accessible.find((q) => q.id === questionId);
      if (entry === undefined || found.inActiveSimulation.has(questionId)) {
        return fail('not_eligible', 'this question is not available for practice');
      }
      const loaded = loadQuestions([questionId]);
      if (isFailure(loaded)) return loaded;
      const question = loaded[0]!;
      const invalid = check(question, selectedIndex);
      if (invalid !== null) return invalid;
      const answer: PracticeAnswer = {
        id: newId(),
        examId: exam.id,
        questionId,
        selectedIndex,
        isCorrect: selectedIndex === question.correct_index,
        answeredAt: now,
        source,
      };
      const saved = save(answer, (repo) => {
        const usage = usageAt(repo, exam, now);
        if (isFailure(usage)) return usage;
        return usage.remaining === 0
          ? fail('daily_limit_reached', "today's free questions are used")
          : null;
      });
      if (saved !== null) return saved;
      const usage = usageAt(log, exam, now);
      if (isFailure(usage)) return usage;
      return { ok: true, answer, correctIndex: question.correct_index, usage };
    },

    questionOfTheDay(examId) {
      const exam = loadExam(examId);
      if (isFailure(exam)) return exam;
      const now = readClock();
      if (isFailure(now)) return now;
      const picked = today(exam, now);
      if (isFailure(picked)) return picked;
      const shownId = picked.answer?.questionId ?? (picked.hidden ? null : picked.id);
      if (shownId === null) return { ok: true, today: null };
      const loaded = loadQuestions([shownId]);
      if (isFailure(loaded)) return picked.answer === null ? loaded : { ok: true, today: null };
      return { ok: true, today: { question: loaded[0]!, answer: picked.answer } };
    },

    answerQuestionOfTheDay(examId, questionId, selectedIndex) {
      const exam = loadExam(examId);
      if (isFailure(exam)) return exam;
      const now = readClock();
      if (isFailure(now)) return now;
      const picked = today(exam, now);
      if (isFailure(picked)) return picked;
      if (picked.answer !== null) return fail('already_answered', "today's question is answered");
      if (picked.id === null || picked.hidden || picked.id !== questionId) {
        return fail('not_question_of_the_day', "this is not today's question");
      }
      const loaded = loadQuestions([questionId]);
      if (isFailure(loaded)) return loaded;
      const question = loaded[0]!;
      const invalid = check(question, selectedIndex);
      if (invalid !== null) return invalid;
      const day = calendar.dayBounds(now);
      const answer: PracticeAnswer = {
        id: newId(),
        examId: exam.id,
        questionId,
        selectedIndex,
        isCorrect: selectedIndex === question.correct_index,
        answeredAt: now,
        source: 'qotd',
      };
      const saved = save(answer, (repo) => {
        const again = repo.firstAnswer(exam.id, 'qotd', { from: day.start, to: day.end });
        if (!again.ok) return fail('storage_error', DATABASE_ERROR_MESSAGE);
        return again.answer === null
          ? null
          : fail('already_answered', "today's question is answered");
      });
      if (saved !== null) return saved;
      const usage = usageAt(log, exam, now);
      if (isFailure(usage)) return usage;
      return { ok: true, answer, correctIndex: question.correct_index, usage };
    },
  };
  return service;
}
