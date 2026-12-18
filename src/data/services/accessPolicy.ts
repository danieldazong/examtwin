import type { ExamConfig } from '@/config/schemas/examConfig';
import type { ExamForm } from '@/config/schemas/examForm';

/** Why access is refused. More reasons arrive with premium access (M8). */
export type AccessDenialReason = 'premium_required';

export type AccessDecision =
  { readonly allowed: true } | { readonly allowed: false; readonly reason: AccessDenialReason };

/**
 * Decides access (decisions D25, D34). Injected into the exam session service and the screens, so
 * the premium check of M8 can replace the default without touching either. Screens never decide
 * access themselves: they ask this policy.
 */
export interface AccessPolicy {
  /** May this installed form be started? Checked again by startSimulation at every start. */
  canStartForm(examId: string, form: ExamForm): AccessDecision;
  /**
   * May the user open this simulation number at all, whether or not its form is on the device?
   * Used by the Exams list (S3) and the exam intro (S4) to show "locked" (D34).
   */
  canAccessSimulation(exam: ExamConfig, simulationNumber: number): AccessDecision;
  /**
   * PROMPT 015: how many practice questions a day the user may check for this exam, or null for no
   * limit. Optional, and deny by default: when a policy leaves it out, the exam's configured free
   * limit (freeTier.dailyPracticeQuestions) applies. Premium access (M8) answers null.
   */
  dailyPracticeLimit?(exam: ExamConfig): number | null;
  /**
   * PROMPT 016 (D53): how many cards of each domain deck the user may study, in content order, or
   * null for all. Optional, and deny by default: when a policy leaves it out, the exam's configured
   * free limit (freeTier.flashcardsPerDomain) applies. Premium access (M8) answers null.
   */
  flashcardsPerDomain?(exam: ExamConfig): number | null;
}

const PREMIUM_REQUIRED: AccessDecision = { allowed: false, reason: 'premium_required' };

/**
 * The default policy: deny by default. Only forms marked free may start, and only the exam's
 * configured free simulations are open. Premium access arrives in M8, and premium content is only
 * ever delivered after a server-side access check (D1).
 */
export const freeFormsOnlyPolicy: AccessPolicy = {
  canStartForm(_examId, form) {
    return form.isFree === true ? { allowed: true } : PREMIUM_REQUIRED;
  },
  canAccessSimulation(exam, simulationNumber) {
    return Number.isSafeInteger(simulationNumber) && exam.freeSimulations.includes(simulationNumber)
      ? { allowed: true }
      : PREMIUM_REQUIRED;
  },
};
