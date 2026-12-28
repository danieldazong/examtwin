import { slugSchema } from '@/config/schemas/common';
import { examConfigSchema, type ExamConfig } from '@/config/schemas/examConfig';
import {
  ACTIVITY_DAYS,
  averagePaceSeconds,
  currentSubtopicOf,
  examPaceSeconds,
  lastDays,
  masteryOf,
  masteryWindowStart,
  resolveSubtopic,
  streakDays,
  TREND_SIMULATIONS,
  type Mastery,
} from '@/engine';
import { deviceCalendar, type LocalCalendar } from '@/lib/dates';

import type { AppDatabase } from '../db/database';
import {
  createAttemptRepository,
  MAX_LIST_LIMIT,
  type ProgressResult,
} from '../repositories/attemptRepository';
import { createContentRepository } from '../repositories/contentRepository';
import { createFlashcardRepository } from '../repositories/flashcardRepository';
import { createPracticeRepository } from '../repositories/practiceRepository';
import { failure, isEpochMs, type Clock, type Failure } from '../repositories/shared';
import type { ExamSessionService } from './examSessionService';
import type { FlashcardService } from './flashcardService';

/*
 * The Progress tab's data (PROMPT 017, step 2). Everything is worked out from what is already
 * stored: submitted simulations, practice and Question of the Day answers, and flashcard reviews.
 * Nothing new is saved. Days are the user's local days (D29), from the injected calendar.
 *
 * Unscored (pretest) simulation questions never count toward mastery, and nothing returned here
 * says which questions they were: only per-domain and per-subtopic counts leave this service.
 */

export interface TrendPoint {
  readonly attemptId: string;
  readonly submittedAt: number;
  /** The stored score in tenths of a percent (D16). */
  readonly scoreTenths: number;
}

export interface DomainMastery extends Mastery {
  readonly domainId: string;
}

export interface SubtopicMastery extends Mastery {
  readonly domainId: string;
  readonly subtopicId: string;
}

export interface ActivityDay {
  /** Local date, YYYY-MM-DD. */
  readonly date: string;
  /** Questions answered that day: simulation (on its submit day), practice and QOTD. */
  readonly questions: number;
  readonly flashcards: number;
}

export interface FlashcardTotals {
  readonly newCount: number;
  readonly learning: number;
  readonly mastered: number;
}

export interface ProgressData {
  /** Up to the last 10 submitted simulations, oldest to newest (2a). Abandoned never count. */
  readonly trend: readonly TrendPoint[];
  /** Every domain of the exam, in config order (2b, D56). */
  readonly domains: readonly DomainMastery[];
  /** Every subtopic of the exam, in config order (2c). */
  readonly subtopics: readonly SubtopicMastery[];
  /** The last 7 local days, oldest first, today last (2d). */
  readonly activity: readonly ActivityDay[];
  /** Consecutive active local days ending today or yesterday (2e, D57). */
  readonly streak: number;
  /** Questions answered so far, all time (simulations, practice and QOTD). */
  readonly questionsAnswered: number;
  /** New, learning and mastered cards across every deck; locked cards excluded (2f). */
  readonly flashcards: FlashcardTotals;
  /** Avg pace against the exam's own pace (PROMPT 018, D58). */
  readonly pace: Pace;
}

/** Seconds per question (D58). */
export interface Pace {
  /** The last 3 submitted simulations with answers; null when there are none ("Not enough data"). */
  readonly averageSeconds: number | null;
  /** The exam's time limit ÷ its question count, from config. */
  readonly examSeconds: number;
}

export type ProgressErrorCode =
  | 'invalid_input'
  | 'unknown_exam'
  | 'invalid_exam_config'
  | 'invalid_clock'
  | 'invalid_stored_data';

export type ProgressFailure = Failure<ProgressErrorCode>;

export interface ProgressService {
  /** Builds the whole Progress data of an exam. Reads only. */
  progress(
    examId: string,
  ): { readonly ok: true; readonly progress: ProgressData } | ProgressFailure;
  /** Only the streak (Home's Question of the Day card, 4b). */
  streak(examId: string): { readonly ok: true; readonly streak: number } | ProgressFailure;
  /**
   * Today's plan (PROMPT 018, D59): today's local date, the local date of the latest simulation
   * submitted before today, and the latest one submitted today. Reads only.
   */
  simulationDays(
    examId: string,
  ): { readonly ok: true; readonly days: SimulationDays } | ProgressFailure;
  /** What Home shows (PROMPT 017, 4): domain mastery and the streak, without the rest. */
  homeSummary(examId: string):
    | {
        readonly ok: true;
        readonly domains: readonly DomainMastery[];
        readonly streak: number;
      }
    | ProgressFailure;
}

/** Submission days for today's plan (D59). */
export interface SimulationDays {
  /** Today's local date, YYYY-MM-DD. */
  readonly today: string;
  /** The local date of the latest submission before today, or null. */
  readonly latestBeforeToday: string | null;
  /** The latest simulation attempt submitted today, or null. */
  readonly submittedTodayAttemptId: string | null;
}

export interface ProgressServiceDeps {
  readonly db: AppDatabase;
  readonly clock: Clock;
  readonly getExamConfig: (examId: string) => unknown;
  /** Reads (and, for attempts from before PROMPT 013, computes once) simulation results. */
  readonly sessions: ExamSessionService;
  readonly flashcards: FlashcardService;
  /** The user's local days (default: the device time zone). */
  readonly calendar?: LocalCalendar;
}

const fail = (code: ProgressErrorCode, message: string): ProgressFailure => failure(code, message);

function isFailure(value: unknown): value is ProgressFailure {
  return typeof value === 'object' && value !== null && 'ok' in value && value.ok === false;
}

/** A running correct / answered count. */
class Tally {
  correct = 0;
  answered = 0;
  add(isCorrect: boolean): void {
    this.answered += 1;
    if (isCorrect) this.correct += 1;
  }
}

/** One scored simulation with its result, as the progress rules use it. */
interface Simulation {
  readonly submittedAt: number;
  /** The local day it was submitted on: its answers count on that day. */
  readonly day: string;
  readonly scoreTenths: number;
  readonly attemptId: string;
  readonly result: ProgressResult;
  readonly unscoredPositions: ReadonlySet<number> | null;
}

/** Everything read from storage, once per call, each event with its local day worked out once. */
interface Facts {
  readonly simulations: readonly Simulation[];
  readonly answers: readonly {
    readonly questionId: string;
    readonly isCorrect: boolean;
    readonly day: string;
  }[];
  readonly reviewDays: readonly string[];
}

export function createProgressService(deps: ProgressServiceDeps): ProgressService {
  const { db, clock, getExamConfig, sessions, flashcards } = deps;
  const calendar = deps.calendar ?? deviceCalendar;
  const attempts = createAttemptRepository({ db });
  const content = createContentRepository({ db, clock, getExamConfig });
  const practiceLog = createPracticeRepository({ db });
  const cards = createFlashcardRepository({ db });

  function loadExam(examId: string): ExamConfig | ProgressFailure {
    if (!slugSchema.safeParse(examId).success)
      return fail('invalid_input', 'the exam id is not valid');
    const raw = getExamConfig(examId);
    if (raw === undefined) return fail('unknown_exam', `exam "${examId}" is not configured`);
    const parsed = examConfigSchema.safeParse(raw);
    return parsed.success
      ? parsed.data
      : fail('invalid_exam_config', `the config of exam "${examId}" is not valid`);
  }

  function readToday(): string | ProgressFailure {
    const now = clock();
    return isEpochMs(now)
      ? calendar.isoDate(now)
      : fail('invalid_clock', 'the clock did not return a valid time');
  }

  function readSimulations(exam: ExamConfig): Simulation[] | ProgressFailure {
    const listed = attempts.listScoredSimulations(exam.id);
    if (!listed.ok) return fail('invalid_stored_data', listed.error.message);
    const simulations: Simulation[] = [];
    for (const sim of listed.simulations) {
      let result = sim.result;
      if (result === null) {
        // An attempt submitted before PROMPT 013: its result is computed (and stored) once.
        const read = sessions.getAttemptResult(sim.attemptId);
        if (!read.ok) continue; // One that cannot be scored adds nothing.
        result = read.result;
      }
      simulations.push({ ...sim, result, day: calendar.isoDate(sim.submittedAt) });
    }
    return simulations;
  }

  function readFacts(exam: ExamConfig): Facts | ProgressFailure {
    const simulations = readSimulations(exam);
    if (isFailure(simulations)) return simulations;
    const answers = practiceLog.listAnswerFacts(exam.id);
    if (!answers.ok) return fail('invalid_stored_data', answers.error.message);
    const reviews = cards.listReviewTimes(exam.id);
    if (!reviews.ok) return fail('invalid_stored_data', reviews.error.message);
    return {
      simulations,
      answers: answers.answers.map(({ questionId, isCorrect, answeredAt }) => ({
        questionId,
        isCorrect,
        day: calendar.isoDate(answeredAt),
      })),
      reviewDays: reviews.times.map((time) => calendar.isoDate(time)),
    };
  }

  /** Local days with any activity: a practice or QOTD answer, a review or a submitted simulation. */
  function activeDays(facts: Facts): Set<string> {
    const days = new Set<string>();
    for (const sim of facts.simulations) days.add(sim.day);
    for (const answer of facts.answers) days.add(answer.day);
    for (const day of facts.reviewDays) days.add(day);
    return days;
  }

  function mastery(
    exam: ExamConfig,
    facts: Facts,
    today: string,
  ): { domains: DomainMastery[]; subtopics: SubtopicMastery[] } | ProgressFailure {
    const from = masteryWindowStart(today);
    const inWindow = (day: string) => day >= from && day <= today;
    const byDomain = new Map<string, Tally>();
    const bySubtopic = new Map<string, Tally>();
    /** A null subtopic counts for the domain only (a former, split topic: PROMPT 026). */
    const count = (domainId: string, subtopicId: string | null, isCorrect: boolean) => {
      const keys = subtopicId === null ? [] : [`${domainId}/${subtopicId}`];
      for (const [map, key] of [
        [byDomain, domainId] as const,
        ...keys.map((k) => [bySubtopic, k] as const),
      ]) {
        let tally = map.get(key);
        if (tally === undefined) map.set(key, (tally = new Tally()));
        tally.add(isCorrect);
      }
    };

    const index = content.listQuestionIndex(exam.id);
    if (!index.ok) return fail('invalid_stored_data', index.error.message);
    const where = new Map(index.questions.map((q) => [q.id, q] as const));

    for (const sim of facts.simulations) {
      // Without its form nobody can tell which questions were unscored, so it waits for its content.
      if (!inWindow(sim.day) || sim.unscoredPositions === null) continue;
      for (const item of sim.result.items) {
        if (item.selectedIndex === null || sim.unscoredPositions.has(item.position)) continue;
        // The domain stays as saved (D42); a subtopic saved before PROMPT 026 is read as today's.
        const installed = item.questionId === undefined ? undefined : where.get(item.questionId);
        const subtopic = resolveSubtopic(
          exam,
          item.domainId,
          item.subtopicId,
          installed?.domainId === item.domainId ? installed.subtopicId : undefined,
        );
        count(item.domainId, subtopic, item.isCorrect);
      }
    }

    for (const answer of facts.answers) {
      if (!inWindow(answer.day)) continue;
      const question = where.get(answer.questionId);
      if (question === undefined) continue; // A question no longer installed has no domain.
      count(
        question.domainId,
        currentSubtopicOf(exam, question.domainId, question.subtopicId),
        answer.isCorrect,
      );
    }

    const of = (tally: Tally | undefined) => masteryOf(tally?.correct ?? 0, tally?.answered ?? 0);
    return {
      domains: exam.domains.map((d) => ({ domainId: d.id, ...of(byDomain.get(d.id)) })),
      subtopics: exam.domains.flatMap((d) =>
        d.subtopics.map((s) => ({
          domainId: d.id,
          subtopicId: s.id,
          ...of(bySubtopic.get(`${d.id}/${s.id}`)),
        })),
      ),
    };
  }

  function activity(facts: Facts, today: string): ActivityDay[] {
    const days = lastDays(today, ACTIVITY_DAYS);
    const questions = new Map(days.map((d) => [d, 0]));
    const reviewed = new Map(days.map((d) => [d, 0]));
    const bump = (map: Map<string, number>, day: string, by: number) => {
      const was = map.get(day);
      if (was !== undefined) map.set(day, was + by);
    };
    for (const sim of facts.simulations) bump(questions, sim.day, sim.result.answered);
    for (const answer of facts.answers) bump(questions, answer.day, 1);
    for (const day of facts.reviewDays) bump(reviewed, day, 1);
    return days.map((date) => ({
      date,
      questions: questions.get(date) ?? 0,
      flashcards: reviewed.get(date) ?? 0,
    }));
  }

  function flashcardTotals(exam: ExamConfig): FlashcardTotals | ProgressFailure {
    const decks = flashcards.decks(exam.id);
    if (!decks.ok) return fail('invalid_stored_data', decks.error.message);
    return decks.decks.reduce(
      (sum, { counts }) => ({
        newCount: sum.newCount + counts.newCount,
        learning: sum.learning + counts.learning,
        mastered: sum.mastered + counts.mastered,
      }),
      { newCount: 0, learning: 0, mastered: 0 },
    );
  }

  return {
    progress(examId) {
      const exam = loadExam(examId);
      if (isFailure(exam)) return exam;
      const today = readToday();
      if (isFailure(today)) return today;
      const facts = readFacts(exam);
      if (isFailure(facts)) return facts;
      const mastered = mastery(exam, facts, today);
      if (isFailure(mastered)) return mastered;
      const totals = flashcardTotals(exam);
      if (isFailure(totals)) return totals;
      const trend = facts.simulations
        .slice(-TREND_SIMULATIONS)
        .map(({ attemptId, submittedAt, scoreTenths }) => ({
          attemptId,
          submittedAt,
          scoreTenths,
        }));
      const questionsAnswered =
        facts.answers.length + facts.simulations.reduce((n, sim) => n + sim.result.answered, 0);
      return {
        ok: true,
        progress: {
          trend,
          domains: mastered.domains,
          subtopics: mastered.subtopics,
          activity: activity(facts, today),
          streak: streakDays(activeDays(facts), today),
          questionsAnswered,
          flashcards: totals,
          pace: {
            averageSeconds: averagePaceSeconds(facts.simulations.map((sim) => sim.result)),
            examSeconds: examPaceSeconds(exam.minutes, exam.totalQuestions),
          },
        },
      };
    },

    streak(examId) {
      const exam = loadExam(examId);
      if (isFailure(exam)) return exam;
      const today = readToday();
      if (isFailure(today)) return today;
      const facts = readFacts(exam);
      if (isFailure(facts)) return facts;
      return { ok: true, streak: streakDays(activeDays(facts), today) };
    },

    simulationDays(examId) {
      const exam = loadExam(examId);
      if (isFailure(exam)) return exam;
      const today = readToday();
      if (isFailure(today)) return today;
      // Latest first. The last MAX_LIST_LIMIT submissions are plenty to find one before today.
      const listed = attempts.recentScored(exam.id, { limit: MAX_LIST_LIMIT });
      if (!listed.ok) return fail('invalid_stored_data', listed.error.message);
      let latestBeforeToday: string | null = null;
      let submittedTodayAttemptId: string | null = null;
      for (const attempt of listed.attempts) {
        if (attempt.submittedAt === null) continue;
        const day = calendar.isoDate(attempt.submittedAt);
        if (day === today) submittedTodayAttemptId ??= attempt.id;
        else if (day < today && (latestBeforeToday === null || day > latestBeforeToday)) {
          latestBeforeToday = day;
        }
      }
      return { ok: true, days: { today, latestBeforeToday, submittedTodayAttemptId } };
    },

    homeSummary(examId) {
      const exam = loadExam(examId);
      if (isFailure(exam)) return exam;
      const today = readToday();
      if (isFailure(today)) return today;
      const facts = readFacts(exam);
      if (isFailure(facts)) return facts;
      const mastered = mastery(exam, facts, today);
      if (isFailure(mastered)) return mastered;
      return {
        ok: true,
        domains: mastered.domains,
        streak: streakDays(activeDays(facts), today),
      };
    },
  };
}
