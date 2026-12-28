import type { Services } from '@/bootstrap/services';
import type { ExamConfig } from '@/config/schemas/examConfig';
import type { AttemptSummary } from '@/data/repositories/attemptRepository';
import type { AttemptResult } from '@/data/services/attemptResult';
import { currentSubtopicOf, isCurrentSubtopic, resolveSubtopic, subtopicNameOf } from '@/engine';

/*
 * What the results, subtopic and answer review screens show for one attempt (PROMPT 013), read
 * through the session service and the repositories (D20). Pure apart from the services passed in.
 */

export type ResultsState =
  | { readonly kind: 'loading' }
  /** Not an attempt id, or no attempt has it. */
  | { readonly kind: 'not_found' }
  /** Still running: the exam screen is the right place. */
  | { readonly kind: 'in_progress'; readonly attemptId: string }
  /** Abandoned attempts have no results (they never count). */
  | { readonly kind: 'abandoned' }
  /** Submitted before PROMPT 013 and its questions are gone, so its result cannot be computed. */
  | { readonly kind: 'content_missing' }
  | { readonly kind: 'error' }
  | {
      readonly kind: 'ready';
      readonly attemptId: string;
      readonly exam: ExamConfig;
      readonly attempt: AttemptSummary;
      readonly result: AttemptResult;
      /**
       * The result's subtopic tallies as today's subtopics (PROMPT 026). The stored ones, unless the
       * result was saved with a subtopic id the config no longer has.
       */
      readonly subtopics: readonly SubtopicTally[];
      /** The simulation number, or null if its form is no longer installed. */
      readonly number: number | null;
    };

export interface SubtopicTally {
  readonly subtopicId: string;
  readonly domainId: string;
  readonly correct: number;
  readonly total: number;
}

export type ResultsServices = Pick<Services, 'sessions' | 'attempts' | 'content' | 'getExamConfig'>;

function simulationNumber(services: ResultsServices, formId: string | null): number | null {
  if (formId === null) return null;
  const found = services.content.getFormById(formId);
  return found.ok && found.form !== null ? found.form.number : null;
}

/** What regrouping an old result reads from the installed content, only when it is needed. */
export interface InstalledContent {
  /** The installed domain and subtopic of a question, if it is installed. */
  readonly questionTopic: (
    questionId: string,
  ) => { readonly domainId: string; readonly subtopicId: string } | undefined;
  /** The unscored positions of the attempt's form as installed now, or null without the form. */
  readonly pretestPositions: () => ReadonlySet<number> | null;
}

/**
 * The subtopic tallies of a result in today's subtopics (PROMPT 026). A result whose subtopics are
 * all current is returned as stored (D42). In an older one, a former subtopic that became one
 * subtopic is renamed. A split one is moved whole when all its questions are now in one subtopic,
 * and question by question when the installed form tells exactly which were scored: its scored
 * items must match the stored total and correct count (the form may have changed since). Otherwise,
 * or when a question's topic cannot be known, it stays under its former id and is shown with its
 * former name. Scored totals never change: every scored answer stays counted once.
 */
export function resultSubtopics(
  exam: ExamConfig,
  result: Pick<AttemptResult, 'subtopics' | 'items'>,
  installed: InstalledContent,
): readonly SubtopicTally[] {
  if (result.subtopics.every((t) => isCurrentSubtopic(exam, t.domainId, t.subtopicId))) {
    return result.subtopics;
  }
  const tallies = new Map<
    string,
    { subtopicId: string; domainId: string; correct: number; total: number }
  >();
  const add = (domainId: string, subtopicId: string, correct: number, total: number) => {
    const key = `${domainId}/${subtopicId}`;
    const tally = tallies.get(key) ?? { subtopicId, domainId, correct: 0, total: 0 };
    tally.correct += correct;
    tally.total += total;
    tallies.set(key, tally);
  };
  for (const t of result.subtopics) {
    const renamed = currentSubtopicOf(exam, t.domainId, t.subtopicId);
    if (renamed !== null) {
      add(t.domainId, renamed, t.correct, t.total);
      continue;
    }
    const items = result.items.filter(
      (i) => i.domainId === t.domainId && i.subtopicId === t.subtopicId,
    );
    const targetOf = (item: (typeof items)[number]) => {
      const now = installed.questionTopic(item.questionId);
      return resolveSubtopic(
        exam,
        item.domainId,
        item.subtopicId,
        now?.domainId === item.domainId ? now.subtopicId : undefined,
      );
    };
    const targets = items.map(targetOf);
    if (targets.length > 0 && targets.every((x) => x !== null && x === targets[0])) {
      add(t.domainId, targets[0]!, t.correct, t.total);
      continue;
    }
    const pretest = installed.pretestPositions();
    const scored = pretest === null ? null : items.filter((item) => !pretest.has(item.position));
    const scoredTargets = scored?.map(targetOf) ?? [];
    const exact =
      scored !== null &&
      scored.length === t.total &&
      scored.filter((item) => item.isCorrect).length === t.correct &&
      scoredTargets.every((x) => x !== null);
    if (exact) {
      scored.forEach((item, i) => add(t.domainId, scoredTargets[i]!, item.isCorrect ? 1 : 0, 1));
    } else {
      add(t.domainId, t.subtopicId, t.correct, t.total);
    }
  }
  // Config order: today's subtopics first, then any former ones, domain by domain.
  const ordered: SubtopicTally[] = [];
  const domainIds = [
    ...exam.domains.map((d) => d.id),
    ...[...tallies.values()].map((t) => t.domainId),
  ].filter((id, i, all) => all.indexOf(id) === i);
  for (const domainId of domainIds) {
    const current = exam.domains.find((d) => d.id === domainId)?.subtopics.map((s) => s.id) ?? [];
    const inDomain = [...tallies.values()].filter((t) => t.domainId === domainId && t.total > 0);
    for (const id of current) {
      const found = inDomain.find((t) => t.subtopicId === id);
      if (found !== undefined) ordered.push(found);
    }
    ordered.push(...inDomain.filter((t) => !current.includes(t.subtopicId)));
  }
  return ordered;
}

function installedContent(
  services: ResultsServices,
  examId: string,
  formId: string | null,
): InstalledContent {
  let index: Map<string, { domainId: string; subtopicId: string }> | undefined;
  return {
    questionTopic: (questionId) => {
      if (index === undefined) {
        const read = services.content.listQuestionIndex(examId);
        index = new Map(read.ok ? read.questions.map((q) => [q.id, q] as const) : []);
      }
      return index.get(questionId);
    },
    pretestPositions: () => {
      if (formId === null) return null;
      const found = services.content.getFormById(formId);
      if (!found.ok || found.form === null) return null;
      return new Set(found.form.items.filter((i) => i.isPretest).map((i) => i.position));
    },
  };
}

/**
 * Reads the results of an attempt. An attempt still in progress whose time is up is submitted
 * first (openSimulation), so it shows its results; one still running gives 'in_progress'.
 */
export function loadResults(services: ResultsServices, raw: unknown): ResultsState {
  if (typeof raw !== 'string') return { kind: 'not_found' };
  try {
    const summary = services.attempts.getSummary(raw);
    if (!summary.ok) {
      return summary.error.code === 'invalid_input' ? { kind: 'not_found' } : { kind: 'error' };
    }
    if (summary.attempt === null) return { kind: 'not_found' };
    if (summary.attempt.status === 'abandoned') return { kind: 'abandoned' };
    if (summary.attempt.status === 'in_progress') {
      const opened = services.sessions.openSimulation(raw);
      if (opened.ok) return { kind: 'in_progress', attemptId: raw };
      if (opened.error.code !== 'time_expired_submitted') return { kind: 'error' };
    }
    const read = services.sessions.getAttemptResult(raw);
    if (!read.ok) {
      return read.error.code === 'content_missing'
        ? { kind: 'content_missing' }
        : { kind: 'error' };
    }
    const exam = services.getExamConfig(read.attempt.examId);
    if (exam === undefined) return { kind: 'error' };
    return {
      kind: 'ready',
      attemptId: raw,
      exam,
      attempt: read.attempt,
      result: read.result,
      subtopics: resultSubtopics(
        exam,
        read.result,
        installedContent(services, read.attempt.examId, read.attempt.formId),
      ),
      number: simulationNumber(services, read.attempt.formId),
    };
  } catch {
    // A thrown storage error is shown as the error state, never as a crash.
    return { kind: 'error' };
  }
}

/** Minutes for display: whole minutes, rounded up, so any time used shows as at least 1. */
export function minutesOf(ms: number): number {
  return Math.ceil(Math.max(0, ms) / 60_000);
}

/**
 * The domain to mark "Weakest": only when exactly one domain has the strictly lowest score
 * (PROMPT 014). Two or more tied for lowest, or every domain equal, mark none. Domains with no
 * scored questions are left out.
 */
export function weakestDomainId(result: AttemptResult): string | null {
  return weakestOf(result.domains.map((d) => ({ ...d, id: d.domainId })));
}

/**
 * The same Weakest rule over the subtopics of the result (PROMPT 015, 5b): the one subtopic with
 * the lowest score among at least two scored ones, or null on a tie.
 */
export function weakestSubtopicId(result: Pick<AttemptResult, 'subtopics'>): string | null {
  return weakestOf(result.subtopics.map((t) => ({ ...t, id: t.subtopicId })));
}

/** The one tally with the lowest correct/total (at least two scored), or null on a tie. */
function weakestOf(
  tallies: readonly { readonly id: string; readonly correct: number; readonly total: number }[],
): string | null {
  const scored = tallies.filter((d) => d.total > 0);
  if (scored.length < 2) return null;
  // Compare correct/total exactly with integer maths: a/b < c/d when a*d < c*b.
  let weakest = scored[0]!;
  for (const tally of scored.slice(1)) {
    if (tally.correct * weakest.total < weakest.correct * tally.total) weakest = tally;
  }
  const lowest = scored.filter((d) => d.correct * weakest.total === weakest.correct * d.total);
  return lowest.length === 1 ? weakest.id : null;
}

/** A domain's or subtopic's name from the exam config, or its id if the config no longer has it. */
export function domainName(exam: ExamConfig, domainId: string): string {
  return exam.domains.find((d) => d.id === domainId)?.name ?? domainId;
}

export function subtopicName(exam: ExamConfig, subtopicId: string): string {
  // A former subtopic (PROMPT 026) keeps its old name rather than showing its id.
  return subtopicNameOf(exam, subtopicId);
}
