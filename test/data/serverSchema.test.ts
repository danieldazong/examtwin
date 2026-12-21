import { describe, expect, it, jest } from '@jest/globals';

import { FLASHCARD_RATINGS, FLASHCARD_REVIEW_SOURCES, PRACTICE_SOURCES } from '@/data/db/schema';
import { SESSION_STATUSES } from '@/engine';

/*
 * The server's rules are tested for real in supabase/tests (CI only, A11). These checks run
 * everywhere and only read the files: they catch the app and the server drifting apart.
 */

// Typed by hand: Node's own types would also apply to the app's code.
const { readdirSync, readFileSync } = jest.requireActual<{
  readdirSync(path: string): string[];
  readFileSync(path: string, encoding: 'utf8'): string;
}>('node:fs');

/** Jest runs from the repository root. */
const root = 'supabase';
const migrations = readdirSync(`${root}/migrations`)
  .filter((name) => name.endsWith('.sql'))
  .sort()
  .map((name) => readFileSync(`${root}/migrations/${name}`, 'utf8'))
  .join('\n');

/** The quoted values of `<column> in ('a', 'b')` inside the named constraint. */
function allowedValues(constraint: string): string[] {
  const match = new RegExp(`constraint ${constraint}\\s+check \\(\\w+ in \\(([^)]*)\\)\\)`).exec(
    migrations,
  );
  if (match?.[1] === undefined) throw new Error(`constraint ${constraint} was not found`);
  return [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1] ?? '');
}

describe('the server accepts exactly the values the app sends', () => {
  it.each([
    ['attempts_status_check', SESSION_STATUSES],
    ['practice_answers_source_check', PRACTICE_SOURCES],
    ['flashcard_reviews_rating_check', FLASHCARD_RATINGS],
    ['flashcard_reviews_source_check', FLASHCARD_REVIEW_SOURCES],
  ])('%s', (constraint, values) => {
    expect(allowedValues(constraint).sort()).toEqual([...values].sort());
  });
});

describe('changed_at (D66)', () => {
  it.each(['profiles', 'attempts', 'practice_answers', 'flashcard_reviews', 'personal_cards'])(
    '%s has the column and the trigger that sets it',
    (table) => {
      expect(migrations).toContain(
        `alter table public.${table} add column changed_at timestamptz not null default now();`,
      );
      expect(migrations).toContain(
        `create trigger c_set_changed_at before insert or update on public.${table}\n`,
      );
    },
  );
});

describe('the migrations', () => {
  it('only add, apart from the one check the owner approved replacing (D71)', () => {
    const removing = migrations
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .filter((line) => /\b(drop|truncate|rename|delete from|alter column)\b/i.test(line));
    expect(removing.map((line) => line.trim())).toEqual([
      'drop constraint attempts_answers_type_check,',
    ]);
  });

  it('name no hosted Supabase project and hold no key', () => {
    expect(migrations).not.toMatch(/supabase\.(co|in)\b/);
    expect(migrations).not.toMatch(/sb_(publishable|secret)_|eyJ[A-Za-z0-9_-]{10}/);
  });
});
