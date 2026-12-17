import { describe, expect, it } from '@jest/globals';

import { MAX_ACTIONS_PER_SAVE, type ExamAction } from '@/data/services/examSessionService';
import { compactActions } from '@/screens/exam/pendingActions';

describe('compactActions (D37)', () => {
  it('keeps the last answer change and flag per question and the last navigation, in order', () => {
    const actions: ExamAction[] = [
      { type: 'select', position: 1, optionIndex: 0 },
      { type: 'goto', position: 2 },
      { type: 'flag', position: 2, flagged: true },
      { type: 'select', position: 2, optionIndex: 3 },
      { type: 'select', position: 1, optionIndex: 2 },
      { type: 'flag', position: 2, flagged: false },
      { type: 'clear', position: 2 },
      { type: 'goto', position: 3 },
    ];
    expect(compactActions(actions)).toEqual([
      { type: 'select', position: 1, optionIndex: 2 },
      { type: 'flag', position: 2, flagged: false },
      { type: 'clear', position: 2 },
      { type: 'goto', position: 3 },
    ]);
  });

  it('stays within one save however many actions wait', () => {
    const many: ExamAction[] = Array.from({ length: 5000 }, (_, i) => ({
      type: 'select',
      position: (i % 90) + 1,
      optionIndex: i % 4,
    }));
    const compacted = compactActions(many);
    expect(compacted).toHaveLength(90);
    expect(compacted.length).toBeLessThanOrEqual(MAX_ACTIONS_PER_SAVE);
  });

  it('returns an empty list for no actions', () => {
    expect(compactActions([])).toEqual([]);
  });
});
