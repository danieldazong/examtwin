import { describe, expect, it } from '@jest/globals';

import { appStrings } from '@/strings';

const st = appStrings.settings;

describe('Settings > Developer load message (PROMPT 017, 1a)', () => {
  it('names questions, forms and flashcards, in the plural', () => {
    expect(st.devContentLoaded(90, 1, 90)).toBe('Loaded 90 questions, 1 form and 90 flashcards');
    expect(st.devContentLoaded(20, 2, 0)).toBe('Loaded 20 questions, 2 forms and 0 flashcards');
  });

  it('uses the singular for one of each', () => {
    expect(st.devContentLoaded(1, 1, 1)).toBe('Loaded 1 question, 1 form and 1 flashcard');
  });
});
