import { describe, expect, it } from '@jest/globals';

import { ptceExamConfig } from '@exams/ptce/exam.config';

import type { ExamConfig } from '@/config/schemas/examConfig';
import { freeFormsOnlyPolicy, type AccessDecision } from '@/data/services/accessPolicy';

import { fakeExamConfig } from '../../../test/fixtures/fakeExam.config';
import {
  hasFullAccess,
  ROW_STATES,
  simulationRows,
  minutesLeft,
  simulationRowState,
  type ActiveSimulation,
  type CompletedSimulation,
  type SimulationRowInputs,
} from '../simulationRows';

const ALLOW: AccessDecision = { allowed: true };
const DENY: AccessDecision = { allowed: false, reason: 'premium_required' };
const ID = '00000000-0000-4000-8000-000000000001';
const DONE_ID = '00000000-0000-4000-8000-000000000002';
const MINUTE = 60_000;
const END = 1_800_000_000_000;

/** The simulation in progress (PROMPT 013 adds its end time and answered count). */
const running = (number: number): ActiveSimulation => ({
  number,
  attemptId: ID,
  endsAt: END,
  answered: 34,
  total: 90,
});

/** A completed simulation's latest attempt (PROMPT 013 adds attempt, time and count). */
const done = (scorePct: number): CompletedSimulation => ({
  scorePct,
  attemptId: DONE_ID,
  timeUsedMs: 98 * MINUTE,
  timeLimitMs: 110 * MINUTE,
  attempts: 2,
});

function inputs(overrides: Partial<SimulationRowInputs> = {}): SimulationRowInputs {
  const exam = overrides.exam ?? (ptceExamConfig as ExamConfig);
  return {
    exam,
    installed: new Set(),
    active: null,
    completed: new Map(),
    access: (n) => freeFormsOnlyPolicy.canAccessSimulation(exam, n),
    ...overrides,
  };
}

describe('simulationRowState: each state', () => {
  it('in_progress: an active, non-expired session for that simulation', () => {
    const row = simulationRowState(1, inputs({ active: running(1) }));
    expect(row).toEqual({
      kind: 'in_progress',
      number: 1,
      attemptId: ID,
      endsAt: END,
      answered: 34,
      total: 90,
    });
  });

  it('completed: the last score and its readiness band from the config', () => {
    const at = (score: number) =>
      simulationRowState(1, inputs({ completed: new Map([[1, done(score)]]) }));
    expect(at(750)).toEqual({
      kind: 'completed',
      number: 1,
      scorePct: 750,
      readiness: 'ready',
      attemptId: DONE_ID,
      timeUsedMs: 98 * MINUTE,
      timeLimitMs: 110 * MINUTE,
      attempts: 2,
    });
    expect(at(749)).toMatchObject({ readiness: 'close' });
    expect(at(650)).toMatchObject({ readiness: 'close' });
    expect(at(649)).toMatchObject({ readiness: 'not_ready' });
  });

  it('completed: uses the exam’s own bands (fake exam: ready 80, close 60)', () => {
    const fake = inputs({
      exam: fakeExamConfig as ExamConfig,
      completed: new Map([[1, done(750)]]),
    });
    expect(simulationRowState(1, fake)).toMatchObject({ readiness: 'close' });
  });

  it('available: access allowed and the form is on the device', () => {
    expect(simulationRowState(1, inputs({ installed: new Set([1]) }))).toEqual({
      kind: 'available',
      number: 1,
    });
  });

  it('not_installed: access allowed but the form is not on the device', () => {
    expect(simulationRowState(2, inputs())).toEqual({ kind: 'not_installed', number: 2 });
  });

  it('locked: the access policy denies it, even when its form is on the device', () => {
    expect(simulationRowState(3, inputs({ installed: new Set([3]) }))).toEqual({
      kind: 'locked',
      number: 3,
      reason: 'premium_required',
    });
  });
});

describe('simulationRowState: precedence (in_progress > completed > available > not_installed > locked)', () => {
  const everything = (number: number, access: AccessDecision) =>
    inputs({
      installed: new Set([number]),
      active: running(number),
      completed: new Map([[number, done(800)]]),
      access: () => access,
    });

  it('in_progress beats completed, available and locked', () => {
    expect(simulationRowState(5, everything(5, ALLOW)).kind).toBe('in_progress');
    expect(simulationRowState(5, everything(5, DENY)).kind).toBe('in_progress');
  });

  it('completed beats available and locked', () => {
    const base = { ...everything(5, DENY), active: null };
    expect(simulationRowState(5, base).kind).toBe('completed');
    expect(simulationRowState(5, { ...base, access: () => ALLOW }).kind).toBe('completed');
  });

  it('available beats not_installed; locked comes last', () => {
    const base = inputs({ installed: new Set([5]), access: () => ALLOW });
    expect(simulationRowState(5, base).kind).toBe('available');
    expect(simulationRowState(5, { ...base, installed: new Set() }).kind).toBe('not_installed');
    expect(simulationRowState(5, { ...base, access: () => DENY }).kind).toBe('locked');
  });

  it('an active session of another simulation does not affect this one', () => {
    const row = simulationRowState(2, inputs({ active: running(1) }));
    expect(row.kind).toBe('not_installed');
  });

  it('covers exactly the five states', () => {
    expect(ROW_STATES).toEqual([
      'in_progress',
      'completed',
      'available',
      'not_installed',
      'locked',
    ]);
  });
});

describe('simulationRows', () => {
  it('has one row per simulation from the config (40 for the PTCE), numbered 1 to N', () => {
    const rows = simulationRows(inputs());
    expect(rows).toHaveLength(ptceExamConfig.simulationsCount);
    expect(rows.map((r) => r.number)).toEqual(
      Array.from({ length: ptceExamConfig.simulationsCount }, (_, i) => i + 1),
    );
  });

  it('with the dev form installed: 1 available, 2 not installed, 3 to 40 locked', () => {
    const kinds = simulationRows(inputs({ installed: new Set([1]) })).map((r) => r.kind);
    expect(kinds[0]).toBe('available');
    expect(kinds[1]).toBe('not_installed');
    expect(kinds.slice(2)).toEqual(Array(ptceExamConfig.simulationsCount - 2).fill('locked'));
  });

  it('follows another exam’s count (fake exam: 3 simulations, 1 free)', () => {
    const fake = inputs({ exam: fakeExamConfig as ExamConfig });
    expect(simulationRows(fake).map((r) => r.kind)).toEqual(['not_installed', 'locked', 'locked']);
  });

  it('asks the access policy for each simulation, and nothing else decides access', () => {
    const asked: number[] = [];
    simulationRows(
      inputs({
        access: (n) => {
          asked.push(n);
          return ALLOW;
        },
      }),
    );
    expect(asked).toEqual(Array.from({ length: ptceExamConfig.simulationsCount }, (_, i) => i + 1));
  });
});

describe('hasFullAccess', () => {
  it('is false under the default policy, true when the policy opens every simulation', () => {
    expect(hasFullAccess(inputs())).toBe(false);
    expect(hasFullAccess(inputs({ access: () => ALLOW }))).toBe(true);
  });
});

describe('freeFormsOnlyPolicy.canAccessSimulation (default-deny, D25)', () => {
  const exam = ptceExamConfig as ExamConfig;
  it('opens only the configured free simulations', () => {
    expect(freeFormsOnlyPolicy.canAccessSimulation(exam, 1)).toEqual(ALLOW);
    expect(freeFormsOnlyPolicy.canAccessSimulation(exam, 2)).toEqual(ALLOW);
    expect(freeFormsOnlyPolicy.canAccessSimulation(exam, 3)).toEqual(DENY);
    expect(freeFormsOnlyPolicy.canAccessSimulation(exam, 40)).toEqual(DENY);
  });

  it.each([0, -1, 41, 1.5, Number.NaN, Number.POSITIVE_INFINITY])('denies %p', (n) => {
    expect(freeFormsOnlyPolicy.canAccessSimulation(exam, n)).toEqual(DENY);
  });

  it('denies every simulation of an exam with no free simulations (nothing is open by default)', () => {
    const unknown = { ...exam, id: 'unknown-exam', freeSimulations: [] } as ExamConfig;
    for (let n = 1; n <= unknown.simulationsCount; n += 1) {
      expect(freeFormsOnlyPolicy.canAccessSimulation(unknown, n)).toEqual(DENY);
    }
  });
});

describe('minutesLeft (PROMPT 013: the in-progress cards, from the clock, D29)', () => {
  it('rounds up to whole minutes and never goes below 0', () => {
    expect(minutesLeft(END, END - 62 * MINUTE)).toBe(62);
    expect(minutesLeft(END, END - 61 * MINUTE - 1)).toBe(62);
    expect(minutesLeft(END, END - 1)).toBe(1);
    expect(minutesLeft(END, END)).toBe(0);
    expect(minutesLeft(END, END + MINUTE)).toBe(0);
  });
});
