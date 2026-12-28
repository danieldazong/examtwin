import type { ExamConfig } from '@/config/schemas/examConfig';

/*
 * Subtopic ids that were saved earlier (PROMPT 026). Stored results, the questions on a phone and the
 * server's copy of finished simulations can carry a subtopic id the config no longer has. Reading
 * them through here never crashes and never makes up a topic: an id is today's subtopic, a former
 * id that became exactly one subtopic, or nothing (the answer then counts for its domain only).
 */

/** True when the id is a subtopic of this domain today. */
export function isCurrentSubtopic(exam: ExamConfig, domainId: string, subtopicId: string): boolean {
  const domain = exam.domains.find((d) => d.id === domainId);
  return domain?.subtopics.some((s) => s.id === subtopicId) ?? false;
}

/** The subtopic a saved id means today, inside its domain, or null when that cannot be known. */
export function currentSubtopicOf(
  exam: ExamConfig,
  domainId: string,
  subtopicId: string,
): string | null {
  const domain = exam.domains.find((d) => d.id === domainId);
  if (domain === undefined) return null;
  if (domain.subtopics.some((s) => s.id === subtopicId)) return subtopicId;
  const former = domain.formerSubtopics?.find((s) => s.id === subtopicId);
  return former !== undefined && former.becameOneOf.length === 1 ? former.becameOneOf[0]! : null;
}

/**
 * The subtopic of a saved answer: the question's subtopic as installed now when it is in the same
 * domain (it knows how a split topic was divided), otherwise the id saved with the answer.
 */
export function resolveSubtopic(
  exam: ExamConfig,
  domainId: string,
  savedSubtopicId: string,
  installedSubtopicId?: string,
): string | null {
  if (installedSubtopicId !== undefined) {
    const now = currentSubtopicOf(exam, domainId, installedSubtopicId);
    if (now !== null) return now;
  }
  return currentSubtopicOf(exam, domainId, savedSubtopicId);
}

/** The name of a subtopic, today's or a former one, or the id itself when the config has neither. */
export function subtopicNameOf(exam: ExamConfig, subtopicId: string): string {
  for (const domain of exam.domains) {
    const found = domain.subtopics.find((s) => s.id === subtopicId);
    if (found !== undefined) return found.name;
  }
  for (const domain of exam.domains) {
    const former = domain.formerSubtopics?.find((s) => s.id === subtopicId);
    if (former !== undefined) return former.name;
  }
  return subtopicId;
}
