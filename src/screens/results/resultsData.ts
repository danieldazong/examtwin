import type { Services } from '@/bootstrap/services';
import type { ExamConfig } from '@/config/schemas/examConfig';
import type { AttemptSummary } from '@/data/repositories/attemptRepository';
import type { AttemptResult } from '@/data/services/attemptResult';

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
      /** The simulation number, or null if its form is no longer installed. */
      readonly number: number | null;
    };

export type ResultsServices = Pick<Services, 'sessions' | 'attempts' | 'content' | 'getExamConfig'>;

function simulationNumber(services: ResultsServices, formId: string | null): number | null {
  if (formId === null) return null;
  const found = services.content.getFormById(formId);
  return found.ok && found.form !== null ? found.form.number : null;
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
export function weakestSubtopicId(result: AttemptResult): string | null {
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
  for (const domain of exam.domains) {
    const found = domain.subtopics.find((s) => s.id === subtopicId);
    if (found !== undefined) return found.name;
  }
  return subtopicId;
}
