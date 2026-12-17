import type { ExamConfig } from '@/config/schemas/examConfig';
import type { AccessDecision, AccessDenialReason } from '@/data/services/accessPolicy';
import { readinessFor, type Readiness } from '@/engine';

/*
 * The Exams list's row states (S3, D34). Pure: everything it needs is passed in, so every state
 * and the order of precedence are unit-tested. Access always comes from the injected access policy;
 * this function never decides access itself.
 */

export const ROW_STATES = [
  'in_progress',
  'completed',
  'available',
  'not_installed',
  'locked',
] as const;
export type RowStateKind = (typeof ROW_STATES)[number];

/** The simulation in progress (PROMPT 013: with its end time and answered count). */
export interface ActiveSimulation {
  readonly number: number;
  readonly attemptId: string;
  /** When its time runs out (epoch ms); minutes left are worked out from the clock (D29). */
  readonly endsAt: number;
  readonly answered: number;
  readonly total: number;
}

/** A simulation's latest scored attempt and how many it has (PROMPT 013). */
export interface CompletedSimulation {
  /** The latest score in tenths of a percent (750 = 75.0%). */
  readonly scorePct: number;
  /** The latest scored attempt, opened by Review. */
  readonly attemptId: string;
  /** Time used by the latest attempt, never more than its limit. */
  readonly timeUsedMs: number;
  readonly timeLimitMs: number;
  /** Scored attempts of this simulation (abandoned ones never count). */
  readonly attempts: number;
}

export type SimulationRow =
  | ({ readonly kind: 'in_progress' } & ActiveSimulation)
  | ({
      readonly kind: 'completed';
      readonly number: number;
      readonly readiness: Readiness;
    } & CompletedSimulation)
  | { readonly kind: 'available'; readonly number: number }
  | { readonly kind: 'not_installed'; readonly number: number }
  | { readonly kind: 'locked'; readonly number: number; readonly reason: AccessDenialReason };

export interface SimulationRowInputs {
  readonly exam: ExamConfig;
  /** Simulation numbers whose form is on the device. */
  readonly installed: ReadonlySet<number>;
  /** The active, NOT expired simulation (expired ones are auto-submitted first), or null. */
  readonly active: ActiveSimulation | null;
  /** The latest scored attempt of each simulation with one, by simulation number. */
  readonly completed: ReadonlyMap<number, CompletedSimulation>;
  /** The access policy's decision for a simulation number. */
  readonly access: (simulationNumber: number) => AccessDecision;
}

/**
 * One row's state. Precedence: in_progress, then completed, then available, then not_installed,
 * then locked. Access only separates the last three (a simulation already started or completed
 * keeps showing it).
 */
export function simulationRowState(number: number, inputs: SimulationRowInputs): SimulationRow {
  if (inputs.active !== null && inputs.active.number === number) {
    return { kind: 'in_progress', ...inputs.active };
  }
  const completed = inputs.completed.get(number);
  if (completed !== undefined) {
    return {
      kind: 'completed',
      number,
      ...completed,
      readiness: readinessFor(completed.scorePct / 10, inputs.exam.readinessBands),
    };
  }
  const access = inputs.access(number);
  if (!access.allowed) return { kind: 'locked', number, reason: access.reason };
  return inputs.installed.has(number)
    ? { kind: 'available', number }
    : { kind: 'not_installed', number };
}

/** Every simulation of the exam, 1 to simulationsCount (from the config, never hard-coded). */
export function simulationRows(inputs: SimulationRowInputs): readonly SimulationRow[] {
  return Array.from({ length: inputs.exam.simulationsCount }, (_, index) =>
    simulationRowState(index + 1, inputs),
  );
}

/** True when the access policy opens every simulation (no "Go Premium" card then). */
export function hasFullAccess(inputs: Pick<SimulationRowInputs, 'exam' | 'access'>): boolean {
  for (let number = 1; number <= inputs.exam.simulationsCount; number += 1) {
    if (!inputs.access(number).allowed) return false;
  }
  return true;
}

/** Whole minutes left, rounded up (59.5 s left shows 1), never below 0. From the clock (D29). */
export function minutesLeft(endsAt: number, now: number): number {
  return Math.ceil(Math.max(0, endsAt - now) / 60_000);
}
