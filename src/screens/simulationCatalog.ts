import type { Services } from '@/bootstrap/services';
import type { ExamConfig } from '@/config/schemas/examConfig';
import type { FormSummary } from '@/data/repositories/contentRepository';

import type { CompletedSimulation, SimulationRowInputs } from './simulationRows';

/**
 * What the device holds for one exam's simulations, read through the repositories and the session
 * service (D20). Shared by the Exams list (S3) and the Exam Intro (S4).
 */
export interface SimulationCatalog {
  /** The installed form of each simulation number. */
  readonly forms: ReadonlyMap<number, FormSummary>;
  readonly inputs: SimulationRowInputs;
}

export type CatalogResult =
  { readonly ok: true; readonly catalog: SimulationCatalog } | { readonly ok: false };

type CatalogServices = Pick<Services, 'sessions' | 'content' | 'attempts' | 'accessPolicy'>;

/**
 * Reads the catalog. An expired simulation is auto-submitted first (resumeActive, D17/D23), so it
 * shows as completed rather than in progress. Any storage failure gives { ok: false }.
 */
export function loadSimulationCatalog(services: CatalogServices, exam: ExamConfig): CatalogResult {
  const resumed = services.sessions.resumeActive(exam.id);
  if (!resumed.ok) return { ok: false };
  const listed = services.content.listForms(exam.id);
  if (!listed.ok) return { ok: false };
  const scored = services.attempts.latestScoredByForm(exam.id);
  if (!scored.ok) return { ok: false };

  const forms = new Map<number, FormSummary>();
  const numberOfForm = new Map<string, number>();
  for (const form of listed.forms) {
    forms.set(form.number, form);
    numberOfForm.set(form.id, form.number);
  }

  const completed = new Map<number, CompletedSimulation>();
  for (const [formId, attempt] of scored.byForm) {
    const number = numberOfForm.get(formId);
    if (number === undefined || attempt.scorePct === null) continue;
    const limit = attempt.endsAt === null ? 0 : attempt.endsAt - attempt.startedAt;
    const end = attempt.submittedAt ?? attempt.startedAt;
    completed.set(number, {
      scorePct: attempt.scorePct,
      attemptId: attempt.id,
      timeUsedMs: Math.max(0, Math.min(end - attempt.startedAt, limit)),
      timeLimitMs: limit,
      attempts: scored.countByForm.get(formId) ?? 1,
    });
  }

  const running = resumed.resumed;
  const activeNumber =
    running === null || running.autoSubmitted
      ? undefined
      : numberOfForm.get(running.session.formId);
  const active =
    running === null || activeNumber === undefined
      ? null
      : {
          number: activeNumber,
          attemptId: running.attemptId,
          endsAt: running.session.endsAt,
          answered: running.session.answers.filter((a) => a.selectedIndex !== null).length,
          total: running.session.items.length,
        };

  return {
    ok: true,
    catalog: {
      forms,
      inputs: {
        exam,
        installed: new Set(forms.keys()),
        active,
        completed,
        access: (number) => services.accessPolicy.canAccessSimulation(exam, number),
      },
    },
  };
}
