import type { Services } from '@/bootstrap/services';
import type { ExamConfig } from '@/config/schemas/examConfig';
import type { FormSummary } from '@/data/repositories/contentRepository';

import type { SimulationRowInputs } from './simulationRows';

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

  const lastScores = new Map<number, number>();
  for (const [formId, attempt] of scored.byForm) {
    const number = numberOfForm.get(formId);
    if (number !== undefined && attempt.scorePct !== null) lastScores.set(number, attempt.scorePct);
  }

  const running = resumed.resumed;
  const activeNumber =
    running === null || running.autoSubmitted
      ? undefined
      : numberOfForm.get(running.session.formId);
  const active =
    running === null || activeNumber === undefined
      ? null
      : { number: activeNumber, attemptId: running.attemptId };

  return {
    ok: true,
    catalog: {
      forms,
      inputs: {
        exam,
        installed: new Set(forms.keys()),
        active,
        lastScores,
        access: (number) => services.accessPolicy.canAccessSimulation(exam, number),
      },
    },
  };
}
