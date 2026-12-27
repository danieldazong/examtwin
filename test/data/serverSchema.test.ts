import { describe, expect, it, jest } from '@jest/globals';

import { FLASHCARD_RATINGS, FLASHCARD_REVIEW_SOURCES, PRACTICE_SOURCES } from '@/data/db/schema';
import { REPORT_LIMIT_MESSAGE, REPORT_LIMIT_SQLSTATE } from '@/data/backend/serverPort';
import { REPORT_COMMENT_MAX, REPORT_REASONS } from '@/data/repositories/outboxRepository';
import { REPORT_WINDOW_MS, REPORTS_PER_DAY } from '@/data/services/reportService';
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
    ['question_reports_reason_check', REPORT_REASONS],
  ])('%s', (constraint, values) => {
    expect(allowedValues(constraint).sort()).toEqual([...values].sort());
  });
});

describe('question reports (D82)', () => {
  it('the server keeps to the same limit, window and comment length as the app', () => {
    expect(REPORT_WINDOW_MS).toBe(24 * 60 * 60_000);
    expect(migrations).toContain("created_at > now() - interval '24 hours'");
    expect(migrations).toContain(`if recent >= ${REPORTS_PER_DAY} then`);
    expect(migrations).toContain(`char_length(comment) between 1 and ${REPORT_COMMENT_MAX}`);
  });

  it('the limit is raised with the code and message the app knows (A)', () => {
    expect(REPORT_LIMIT_SQLSTATE).toMatch(/^PT4\d\d$/);
    expect(migrations).toContain(
      `raise exception '${REPORT_LIMIT_MESSAGE}' using errcode = '${REPORT_LIMIT_SQLSTATE}';`,
    );
  });

  it('a user may fill in the report columns only, and read nothing (B)', () => {
    expect(migrations).toContain(
      'grant insert (id, exam_id, question_id, reason, comment, content_version)\n  on public.question_reports to authenticated;',
    );
    expect(migrations).not.toMatch(/grant select[^;]*on public\.question_reports to authenticated/);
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

describe('the Edge Functions (PROMPT 023)', () => {
  const read = (name: string) => readFileSync(`${root}/${name}`, 'utf8');
  const files = ['_shared/caller.ts', 'delete-account/handler.ts', 'delete-account/index.ts'];
  const code = files.map((name) => read(`functions/${name}`)).join('\n');

  it('hold no key and name no hosted project, and nor does the configuration', () => {
    const all = code + read('config.toml') + read('functions/tests/delete_account_test.ts');
    expect(all).not.toMatch(/https:\/\/[a-z0-9]+\.supabase\.(co|in)\b/);
    expect(all).not.toMatch(/sb_(publishable|secret)_|eyJ[A-Za-z0-9_-]{10}/);
  });

  it('take the user from the token only: nothing reads the body or the address', () => {
    expect(code).not.toMatch(/\.(json|text|formData|arrayBuffer|blob|body)\b\s*\(?\)?\s*[;)]/);
    expect(code).not.toMatch(/request\.(url|body|json|text)/);
  });

  it('are refused without a valid token by Supabase itself, too', () => {
    expect(read('config.toml')).toContain('[functions.delete-account]\nverify_jwt = true');
  });

  it('use the same Supabase library as the app', () => {
    const { dependencies } = JSON.parse(readFileSync('package.json', 'utf8')) as {
      dependencies: Record<string, string>;
    };
    const version = dependencies['@supabase/supabase-js']!.replace(/^[^0-9]/, '');
    expect(code).toContain(`npm:@supabase/supabase-js@${version}'`);
  });
});
