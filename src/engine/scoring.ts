import { formatZodIssues } from '@/config/schemas/common';
import { examConfigSchema, type ExamConfig } from '@/config/schemas/examConfig';
import { questionSchema, validateQuestionForExam, type Question } from '@/config/schemas/question';

import type { QuestionLookup } from './forms';
import type { ExamSession } from './session';

export type Readiness = 'ready' | 'close' | 'not_ready';

export interface DomainScore {
  readonly domainId: string;
  readonly correct: number;
  readonly total: number;
  /** One decimal, or null when the domain has no scored items. */
  readonly pct: number | null;
}

export interface SubtopicScore {
  readonly subtopicId: string;
  readonly domainId: string;
  readonly correct: number;
  readonly total: number;
  readonly pct: number;
}

export interface ReviewRow {
  readonly position: number;
  readonly questionId: string;
  readonly isPretest: boolean;
  readonly flagged: boolean;
  readonly selectedIndex: number | null;
  readonly correctIndex: number;
  readonly isCorrect: boolean;
}

export interface ScoreReport {
  /** Scored (non-pretest) items. */
  readonly total: number;
  readonly correct: number;
  /** Percent correct on scored items, one decimal. */
  readonly scorePct: number;
  readonly domains: readonly DomainScore[];
  readonly subtopics: readonly SubtopicScore[];
  readonly readiness: Readiness;
  readonly timeUsedMs: number;
  readonly averageSecondsPerAnsweredQuestion: number | null;
  readonly items: readonly ReviewRow[];
}

export type ScoringErrorCode =
  'abandoned' | 'not_submitted' | 'invalid_exam_config' | 'exam_mismatch' | 'invalid_question';

export interface ScoringError {
  readonly code: ScoringErrorCode;
  readonly message: string;
}

export type ScoringResult =
  | { readonly ok: true; readonly report: ScoreReport }
  | { readonly ok: false; readonly error: ScoringError };

/**
 * Percent in tenths, rounded half up, using integer maths only, so 60 of 80 is exactly 750
 * (75.0) with no floating-point drift. total must be > 0.
 */
export function pctTenths(correct: number, total: number): number {
  return Math.floor((correct * 2000 + total) / (total * 2));
}

/** Percent with one decimal, e.g. 75 or 74.9. */
export function percent(correct: number, total: number): number {
  return pctTenths(correct, total) / 10;
}

/**
 * Readiness band for a one-decimal percent. Compared in whole tenths, so 74.9 is "close" and 75.0
 * is "ready" with bands { ready: 75, close: 65 }. The label is an estimate, never a scaled score.
 */
export function readinessFor(scorePct: number, bands: ExamConfig['readinessBands']): Readiness {
  const tenths = Math.round(scorePct * 10);
  if (tenths >= bands.ready * 10) return 'ready';
  if (tenths >= bands.close * 10) return 'close';
  return 'not_ready';
}

function fail(code: ScoringErrorCode, message: string): ScoringResult {
  return { ok: false, error: { code, message } };
}

/**
 * Validates every question the session uses, against the schema and the exam. Returns them by id,
 * or the first problem found.
 */
function resolveQuestions(
  session: ExamSession,
  exam: ExamConfig,
  lookup: QuestionLookup,
): Map<string, Question> | ScoringResult {
  const questions = new Map<string, Question>();
  for (const item of session.items) {
    const parsed = questionSchema.safeParse(lookup.get(item.questionId));
    if (!parsed.success || parsed.data.id !== item.questionId) {
      const detail = parsed.success
        ? 'id does not match'
        : formatZodIssues(parsed.error).join('; ');
      return fail(
        'invalid_question',
        `position ${item.position} (question "${item.questionId}"): ${detail}`,
      );
    }
    const fit = validateQuestionForExam(parsed.data, exam);
    if (!fit.ok) {
      return fail(
        'invalid_question',
        `position ${item.position}: ${fit.errors.map((e) => e.message).join('; ')}`,
      );
    }
    questions.set(item.questionId, parsed.data);
  }
  return questions;
}

interface Tally {
  correct: number;
  total: number;
}

function addTo(tallies: Map<string, Tally>, key: string, isCorrect: boolean): void {
  const tally = tallies.get(key) ?? { correct: 0, total: 0 };
  tallies.set(key, { correct: tally.correct + (isCorrect ? 1 : 0), total: tally.total + 1 });
}

/** Builds the review rows and the domain and subtopic tallies for scored items. */
function tallyItems(session: ExamSession, questions: ReadonlyMap<string, Question>) {
  const rows: ReviewRow[] = [];
  const byDomain = new Map<string, Tally>();
  const bySubtopic = new Map<string, Tally>();
  for (const [index, item] of session.items.entries()) {
    const question = questions.get(item.questionId)!;
    const answer = session.answers[index];
    const selectedIndex = answer?.selectedIndex ?? null;
    const isCorrect = selectedIndex !== null && selectedIndex === question.correct_index;
    rows.push({
      position: item.position,
      questionId: item.questionId,
      isPretest: item.isPretest,
      flagged: answer?.flagged ?? false,
      selectedIndex,
      correctIndex: question.correct_index,
      isCorrect,
    });
    if (item.isPretest) continue;
    addTo(byDomain, question.domain, isCorrect);
    addTo(bySubtopic, question.subtopic, isCorrect);
  }
  return { rows, byDomain, bySubtopic };
}

/**
 * Scores a submitted session (PRD 6.4). Abandoned and in-progress sessions are refused. Pretest items never count; unanswered counts as wrong.
 * Domains come in config order; subtopics in config order, only those with scored items.
 */
export function scoreSession(
  session: ExamSession,
  examConfig: unknown,
  questionsById: QuestionLookup,
): ScoringResult {
  if (session.status === 'abandoned') {
    return fail('abandoned', 'an abandoned session is never scored');
  }
  if (session.status === 'in_progress' || session.submittedAt === null) {
    return fail('not_submitted', 'only a submitted session can be scored');
  }
  const examParsed = examConfigSchema.safeParse(examConfig);
  if (!examParsed.success) {
    return fail('invalid_exam_config', formatZodIssues(examParsed.error).join('; '));
  }
  const exam = examParsed.data;
  if (session.examId !== exam.id) {
    return fail('exam_mismatch', `session is for exam "${session.examId}", not "${exam.id}"`);
  }
  const questions = resolveQuestions(session, exam, questionsById);
  if (!(questions instanceof Map)) return questions;

  const { rows, byDomain, bySubtopic } = tallyItems(session, questions);
  const scoredRows = rows.filter((row) => !row.isPretest);
  const total = scoredRows.length;
  const correct = scoredRows.filter((row) => row.isCorrect).length;
  const scorePct = total === 0 ? 0 : percent(correct, total);

  const domains: DomainScore[] = exam.domains.map((domain) => {
    const tally = byDomain.get(domain.id) ?? { correct: 0, total: 0 };
    const pct = tally.total === 0 ? null : percent(tally.correct, tally.total);
    return { domainId: domain.id, ...tally, pct };
  });

  const subtopics: SubtopicScore[] = exam.domains.flatMap((domain) =>
    domain.subtopics.flatMap((subtopic) => {
      const tally = bySubtopic.get(subtopic.id);
      if (tally === undefined) return [];
      const pct = percent(tally.correct, tally.total);
      return [{ subtopicId: subtopic.id, domainId: domain.id, ...tally, pct }];
    }),
  );

  const timeUsedMs = session.submittedAt - session.startedAt;
  const answered = rows.filter((row) => row.selectedIndex !== null).length;
  const averageSecondsPerAnsweredQuestion =
    answered === 0 ? null : Math.round(timeUsedMs / answered / 100) / 10;

  return {
    ok: true,
    report: {
      total,
      correct,
      scorePct,
      domains,
      subtopics,
      readiness: readinessFor(scorePct, exam.readinessBands),
      timeUsedMs,
      averageSecondsPerAnsweredQuestion,
      items: rows,
    },
  };
}
