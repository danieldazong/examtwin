import type { ExamAction } from '@/data/services/examSessionService';

/**
 * Shrinks the actions waiting after failed saves to those that still matter (D37): per question,
 * the last answer change (select or clear) and the last flag; and the last navigation. The result
 * leads to the same answers, flags and question, and stays far below MAX_ACTIONS_PER_SAVE however
 * long saving keeps failing (at most two per question plus one).
 */
export function compactActions(actions: readonly ExamAction[]): ExamAction[] {
  const last = new Map<string, number>();
  actions.forEach((action, index) => {
    const key =
      action.type === 'goto'
        ? 'goto'
        : action.type === 'flag'
          ? `flag:${action.position}`
          : `answer:${action.position}`;
    last.set(key, index);
  });
  const keep = new Set(last.values());
  return actions.filter((_, index) => keep.has(index));
}
