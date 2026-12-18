import type { Services } from '@/bootstrap/services';
import type { ExamConfig } from '@/config/schemas/examConfig';
import type { QuestionOfTheDay } from '@/data/services/practiceService';
import type { DomainMastery } from '@/data/services/progressService';
import { readinessFor, type Readiness } from '@/engine';

import { loadSimulationCatalog } from '../simulationCatalog';
import { simulationRowState, type SimulationRow } from '../simulationRows';
import { loadTodayPlan, type TodayPlan } from './todayPlanData';

/*
 * Home's content cards (PROMPT 013, step 5): Continue, only while a simulation is in progress,
 * and the readiness estimate (D41, provisional). Pure apart from the services passed in.
 */

/** How many of the latest scored simulations the readiness estimate averages (D41). */
export const READINESS_WINDOW = 3;

export interface HomeReadiness {
  /** The average of the stored scores, in tenths of a percent (integer maths, D16). */
  readonly tenths: number;
  readonly readiness: Readiness;
  /** How many simulations it is based on (1 to READINESS_WINDOW). */
  readonly count: number;
}

/**
 * The average of stored scores in tenths, rounded half up with integer maths only:
 * floor((2 * sum + n) / (2n)). Null for no scores.
 */
export function averageTenths(scores: readonly number[]): number | null {
  if (scores.length === 0) return null;
  const sum = scores.reduce((total, score) => total + score, 0);
  return Math.floor((2 * sum + scores.length) / (2 * scores.length));
}

/** D41: the average of the last (up to) three stored scores, with its readiness band. */
export function homeReadiness(
  latestFirst: readonly number[],
  exam: Pick<ExamConfig, 'readinessBands'>,
): HomeReadiness | null {
  const window = latestFirst.slice(0, READINESS_WINDOW);
  const tenths = averageTenths(window);
  if (tenths === null) return null;
  return {
    tenths,
    readiness: readinessFor(tenths / 10, exam.readinessBands),
    count: window.length,
  };
}

export type HomeState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'no_exam' }
  | { readonly kind: 'error' }
  | {
      readonly kind: 'ready';
      readonly exam: ExamConfig;
      /** The simulation in progress, or null (then there is no Continue card). */
      readonly active: (SimulationRow & { readonly kind: 'in_progress' }) | null;
      /** Null when no simulation has been submitted yet. */
      readonly readiness: HomeReadiness | null;
      /**
       * Whether Simulation 1 can be started or resumed now (on the device and allowed). Without it,
       * the empty readiness card shows no button (PROMPT 014).
       */
      readonly canStartFirst: boolean;
      /** Today's Question of the Day (PROMPT 015), or null when none is eligible (hidden). */
      readonly qotd: QuestionOfTheDay | null;
      /**
       * Domain mastery for the readiness card's mini bars (PROMPT 017, 4a), in config order; null
       * when it cannot be read (then the bars are hidden, Home still shows).
       */
      readonly domains: readonly DomainMastery[] | null;
      /** The study streak (D57) for the Question of the Day card (4b); 0 when unknown. */
      readonly streak: number;
      /** Today's plan (PROMPT 018, F13, D59); null when it cannot be read (then hidden). */
      readonly plan: TodayPlan | null;
    };

type HomeServices = Pick<
  Services,
  'sessions' | 'content' | 'attempts' | 'accessPolicy' | 'practice' | 'progress' | 'flashcards'
>;

/** Domain mastery and the streak; a failure only hides them (PROMPT 017, 4). */
function readSummary(services: HomeServices, exam: ExamConfig) {
  const read = services.progress.homeSummary(exam.id);
  return read.ok ? { domains: read.domains, streak: read.streak } : { domains: null, streak: 0 };
}

/** Today's Question of the Day, or null when there is none or it cannot be read (then hidden). */
function readQuestionOfTheDay(services: HomeServices, exam: ExamConfig): QuestionOfTheDay | null {
  const read = services.practice.questionOfTheDay(exam.id);
  return read.ok ? read.today : null;
}

/**
 * Reads Home's cards. An expired simulation is submitted first (through the catalog), so it counts
 * in the readiness and has no Continue card. Abandoned attempts never count.
 */
export function loadHome(
  services: HomeServices,
  exam: ExamConfig | null,
  /** The exam date (for today's plan) and the time Home was opened, from the clock (D29). */
  when: { readonly examDate: string | null; readonly now: number } | null = null,
): HomeState {
  if (exam === null) return { kind: 'no_exam' };
  try {
    const catalog = loadSimulationCatalog(services, exam);
    if (!catalog.ok) return { kind: 'error' };
    const recent = services.attempts.recentScored(exam.id, { limit: READINESS_WINDOW });
    if (!recent.ok) return { kind: 'error' };
    const { inputs } = catalog.catalog;
    const row = inputs.active === null ? null : simulationRowState(inputs.active.number, inputs);
    const scores = recent.attempts.flatMap((a) => (a.scorePct === null ? [] : [a.scorePct]));
    const first = simulationRowState(1, inputs).kind;
    const qotd = readQuestionOfTheDay(services, exam);
    const summary = readSummary(services, exam);
    return {
      kind: 'ready',
      exam,
      active: row !== null && row.kind === 'in_progress' ? row : null,
      readiness: homeReadiness(scores, exam),
      canStartFirst: first === 'available' || first === 'in_progress' || first === 'completed',
      qotd,
      ...summary,
      plan:
        when === null
          ? null
          : loadTodayPlan(services, {
              exam,
              inputs,
              domains: summary.domains,
              qotd,
              examDate: when.examDate,
              now: when.now,
            }),
    };
  } catch {
    // A thrown storage error is shown as the error state, never as a crash.
    return { kind: 'error' };
  }
}
