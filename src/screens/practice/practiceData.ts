import type { Services } from '@/bootstrap/services';
import type { ExamConfig } from '@/config/schemas/examConfig';
import type { QuestionIndexEntry } from '@/data/repositories/contentRepository';
import type {
  ActiveSimulation,
  DailyUsage,
  PracticeScope,
  PracticeSetSource,
  QuestionStats,
} from '@/data/services/practiceService';
import { pctTenths } from '@/engine';

/*
 * What the Practice tab and the topic screen show (PROMPT 015), read through the practice service
 * (D20). Pure apart from the services passed in.
 */

/** The set sizes offered (PROMPT 015, 2a). */
export const PRACTICE_SET_SIZES = [5, 10, 20] as const;
export type PracticeSetSize = (typeof PRACTICE_SET_SIZES)[number];
/** The size used by entry points outside the Practice tab (5d) and selected at first. */
export const DEFAULT_SET_SIZE: PracticeSetSize = 10;

export interface Tally {
  /** Answers given (practice and simulations). */
  readonly seen: number;
  readonly correct: number;
  /** correct / seen in tenths of a percent (D16), or null when nothing was answered yet. */
  readonly accuracyTenths: number | null;
}

export interface DomainRow extends Tally {
  readonly id: string;
  readonly name: string;
  /** The domain's share of the scored questions, in tenths of a percent. */
  readonly shareTenths: number;
  /** Accessible questions in the domain. */
  readonly questionCount: number;
  /** Of those, the ones that can be practised now (not in the simulation in progress, D46). */
  readonly openCount: number;
}

export interface SubtopicRow extends Tally {
  readonly id: string;
  readonly name: string;
  readonly questionCount: number;
  readonly openCount: number;
}

export type PracticeHomeState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'no_exam' }
  | { readonly kind: 'error' }
  | {
      readonly kind: 'ready';
      readonly exam: ExamConfig;
      readonly usage: DailyUsage;
      readonly questionCount: number;
      readonly domains: readonly DomainRow[];
      /** The one domain with the lowest accuracy (the Weakest rule), or null. */
      readonly focusDomainId: string | null;
      readonly questions: readonly QuestionIndexEntry[];
      readonly stats: ReadonlyMap<string, QuestionStats>;
      /** Questions left out because they are in the simulation in progress (D46). */
      readonly excluded: ReadonlySet<string>;
      readonly activeSimulation: ActiveSimulation | null;
      /** Questions that can be practised now. */
      readonly openCount: number;
    };

type PracticeServices = Pick<Services, 'practice'>;

/** Adds up the stats of some questions. */
export function tallyOf(ids: readonly string[], stats: ReadonlyMap<string, QuestionStats>): Tally {
  let seen = 0;
  let correct = 0;
  for (const id of ids) {
    const found = stats.get(id);
    if (found === undefined) continue;
    seen += found.seen;
    correct += found.correct;
  }
  return { seen, correct, accuracyTenths: seen === 0 ? null : pctTenths(correct, seen) };
}

/**
 * The Weakest rule (PROMPT 014) on accuracy: among at least two rows with answers, the one with
 * the lowest accuracy, only if exactly one has it. Compared with integer maths (a/b < c/d when
 * a*d < c*b).
 */
export function weakestRowId(rows: readonly (Tally & { readonly id: string })[]): string | null {
  const answered = rows.filter((row) => row.seen > 0);
  if (answered.length < 2) return null;
  let weakest = answered[0]!;
  for (const row of answered.slice(1)) {
    if (row.correct * weakest.seen < weakest.correct * row.seen) weakest = row;
  }
  const lowest = answered.filter(
    (row) => row.correct * weakest.seen === weakest.correct * row.seen,
  );
  return lowest.length === 1 ? weakest.id : null;
}

/** Reads the Practice tab. A thrown storage error is shown as the error state, never a crash. */
export function loadPracticeHome(
  services: PracticeServices,
  exam: ExamConfig | null,
): PracticeHomeState {
  if (exam === null) return { kind: 'no_exam' };
  try {
    const usage = services.practice.dailyUsage(exam.id);
    const eligible = services.practice.eligibleQuestions(exam.id);
    const stats = services.practice.questionStats(exam.id);
    if (!usage.ok || !eligible.ok || !stats.ok) return { kind: 'error' };
    const scoredTotal = exam.totalQuestions - exam.unscoredQuestions;
    const domains: DomainRow[] = exam.domains.map((domain) => {
      const ids = eligible.questions.filter((q) => q.domainId === domain.id).map((q) => q.id);
      return {
        id: domain.id,
        name: domain.name,
        shareTenths: pctTenths(domain.scored, scoredTotal),
        questionCount: ids.length,
        openCount: ids.filter((id) => !eligible.excluded.has(id)).length,
        ...tallyOf(ids, stats.stats),
      };
    });
    return {
      kind: 'ready',
      exam,
      usage: usage.usage,
      questionCount: eligible.questions.length,
      domains,
      focusDomainId: weakestRowId(domains),
      questions: eligible.questions,
      stats: stats.stats,
      excluded: eligible.excluded,
      activeSimulation: eligible.activeSimulation,
      openCount: eligible.questions.length - eligible.excluded.size,
    };
  } catch {
    return { kind: 'error' };
  }
}

/** The subtopic rows of one domain, in config order. */
export function subtopicRows(
  exam: ExamConfig,
  domainId: string,
  questions: readonly QuestionIndexEntry[],
  stats: ReadonlyMap<string, QuestionStats>,
  excluded: ReadonlySet<string> = new Set(),
): readonly SubtopicRow[] {
  const domain = exam.domains.find((d) => d.id === domainId);
  if (domain === undefined) return [];
  return domain.subtopics.map((topic) => {
    const ids = questions.filter((q) => q.subtopicId === topic.id).map((q) => q.id);
    return {
      id: topic.id,
      name: topic.name,
      questionCount: ids.length,
      openCount: ids.filter((id) => !excluded.has(id)).length,
      ...tallyOf(ids, stats),
    };
  });
}

/**
 * PROMPT 016, step 1: the simulation to name when some questions exist but none can be practised
 * now because they are all in the simulation in progress; null otherwise.
 */
export function blockingSimulation(
  activeSimulation: ActiveSimulation | null,
  questionCount: number,
  openCount: number,
): ActiveSimulation | null {
  return activeSimulation !== null && questionCount > 0 && openCount === 0
    ? activeSimulation
    : null;
}

/** Whole hours and minutes until the reset (minutes rounded up, so it never shows 0 min early). */
export function untilReset(resetsAt: number, now: number): { hours: number; minutes: number } {
  const totalMinutes = Math.max(1, Math.ceil((resetsAt - now) / 60_000));
  return { hours: Math.floor(totalMinutes / 60), minutes: totalMinutes % 60 };
}

/** The route parameters of a practice session (/practice/session). */
export interface SessionRequest {
  readonly scope: PracticeScope;
  readonly size: number;
  readonly source: PracticeSetSource;
}

const SOURCES: readonly PracticeSetSource[] = ['practice', 'domain', 'retake'];

function param(value: unknown): string | null {
  if (Array.isArray(value)) return param(value[0]);
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** Parses the session's route parameters (untrusted text), or null when they are not valid. */
export function parseSessionRequest(params: Record<string, unknown>): SessionRequest | null {
  const kind = param(params.kind);
  const sizeText = param(params.size) ?? String(DEFAULT_SET_SIZE);
  const size = /^\d{1,2}$/.test(sizeText) ? Number(sizeText) : NaN;
  if (!PRACTICE_SET_SIZES.includes(size as PracticeSetSize)) return null;
  const sourceText = param(params.source) ?? 'practice';
  const source = SOURCES.find((s) => s === sourceText);
  if (source === undefined) return null;
  const id = param(params.id);
  switch (kind) {
    case 'mixed':
      return { scope: { kind: 'mixed' }, size, source };
    case 'domain':
      return id === null ? null : { scope: { kind: 'domain', domainId: id }, size, source };
    case 'subtopic':
      return id === null ? null : { scope: { kind: 'subtopic', subtopicId: id }, size, source };
    case 'retake':
      return id === null
        ? null
        : { scope: { kind: 'retake', attemptId: id }, size, source: 'retake' };
    default:
      return null;
  }
}

/** The session route for a request. */
export function sessionHref(request: SessionRequest): string {
  const { scope, size, source } = request;
  const id =
    scope.kind === 'domain'
      ? scope.domainId
      : scope.kind === 'subtopic'
        ? scope.subtopicId
        : scope.kind === 'retake'
          ? scope.attemptId
          : null;
  const query = [
    `kind=${scope.kind}`,
    id === null ? null : `id=${encodeURIComponent(id)}`,
    `size=${size}`,
    `source=${source}`,
  ]
    .filter((part): part is string => part !== null)
    .join('&');
  return `/practice/session?${query}`;
}
