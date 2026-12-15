import type { ExamForm } from '@/config/schemas/examForm';

/** Why a form may not be started. More reasons arrive with premium access (M8). */
export type AccessDenialReason = 'premium_required';

export type AccessDecision =
  { readonly allowed: true } | { readonly allowed: false; readonly reason: AccessDenialReason };

/**
 * Decides whether a form may be started (decision D25). Injected into the exam session service,
 * so the premium check of M8 can replace the default without touching the service.
 */
export interface AccessPolicy {
  canStartForm(examId: string, form: ExamForm): AccessDecision;
}

/**
 * The default policy: deny by default. Only forms marked free may start. Premium access arrives in
 * M8, and premium content is only ever delivered after a server-side access check (D1).
 */
export const freeFormsOnlyPolicy: AccessPolicy = {
  canStartForm(_examId, form) {
    return form.isFree === true
      ? { allowed: true }
      : { allowed: false, reason: 'premium_required' };
  },
};
