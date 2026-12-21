import type { ExamForm } from '@/config/schemas/examForm';
import type { Question } from '@/config/schemas/question';
import { storedSessionSchema, type ExamSession } from '@/engine';

import { parseJson } from './shared';

/*
 * A downloaded simulation (PROMPT 022) has no option text and does not say which questions are unscored:
 * the server never holds those. Its session is stored with an empty options list for every question, and
 * both are filled in from the installed content each time it is read. So it can be downloaded before its
 * content is on the phone, and it opens as soon as the content is there. A real question always has
 * options, so an empty list means "not filled in".
 */

export function readStoredSession(sessionJson: string): ExamSession | null {
  const json = parseJson(sessionJson);
  if (!json.ok) return null;
  const parsed = storedSessionSchema.safeParse(json.value);
  return parsed.success ? parsed.data : null;
}

export function needsContent(session: ExamSession): boolean {
  return session.items.every((item) => item.options.length === 0);
}

/**
 * What restoreSession should check: a downloaded session with its options and unscored questions filled
 * in, or the stored text as it is. Nothing is decided here: restoreSession still checks everything.
 */
export function withContent(
  sessionJson: string,
  form: ExamForm,
  questions: ReadonlyMap<string, Question>,
): unknown {
  const session = readStoredSession(sessionJson);
  if (session === null || !needsContent(session)) return sessionJson;
  const formItems = new Map(form.items.map((item) => [item.position, item]));
  return {
    ...session,
    items: session.items.map((item) => ({
      ...item,
      isPretest: formItems.get(item.position)?.isPretest ?? false,
      options: [...(questions.get(item.questionId)?.options ?? [])],
    })),
  };
}
