import { beforeAll, describe, expect, it, jest } from '@jest/globals';

/*
 * PROMPT 020.1: raw db.get(sql...) is an error everywhere in src. Like backendBoundary.test.ts, this
 * runs the project's real ESLint config on fixture code, in one child Node process.
 */

interface ChildProcess {
  spawnSync(
    command: string,
    args: readonly string[],
    options: { input: string; cwd: string; encoding: 'utf8'; timeout: number },
  ): { status: number | null; stdout: string; stderr: string };
}
const { spawnSync } = jest.requireActual<ChildProcess>('node:child_process');

const BAD = {
  template: 'export const probe = (db, sql) => db.get(sql`PRAGMA journal_mode`);\n',
  transaction: 'export const probe = (tx, sql) => tx.get(sql`SELECT 1`);\n',
  raw: "export const probe = (db, sql) => db.get(sql.raw('SELECT 1'));\n",
};
const GOOD = {
  all: 'export const probe = (db, sql) => db.all(sql`PRAGMA journal_mode`)[0];\n',
  builder: 'export const probe = (db, table) => db.select().from(table).get();\n',
  map: "export const probe = (map) => map.get('key');\n",
};
const CLOCK = 'export const probe = () => new Date();\n';

const PATHS = [
  'src/data/lintProbe.ts',
  'src/data/repositories/lintProbe.ts',
  'src/data/diagnostics.ts',
  'src/screens/LintProbe.tsx',
  // These two are left out of the clock rules, which share the same ESLint rule.
  'src/lib/clock.ts',
  'src/data/__tests__/lintProbe.test.ts',
];

const LINT_SCRIPT = `
const { ESLint } = require('eslint');
let input = '';
process.stdin.on('data', (chunk) => (input += chunk));
process.stdin.on('end', async () => {
  const { fixtures, paths } = JSON.parse(input);
  const eslint = new ESLint({ cwd: process.cwd() });
  const out = {};
  for (const [name, code] of Object.entries(fixtures)) {
    for (const filePath of paths) {
      const [result] = await eslint.lintText(code, { filePath });
      out[name + ' ' + filePath] = result.messages
        .filter((m) => m.ruleId === 'no-restricted-syntax')
        .map((m) => m.message);
    }
  }
  process.stdout.write(JSON.stringify(out));
});
`;

let results: Record<string, string[]> = {};

beforeAll(() => {
  const child = spawnSync(process.execPath, ['-e', LINT_SCRIPT], {
    input: JSON.stringify({ fixtures: { ...BAD, ...GOOD, clock: CLOCK }, paths: PATHS }),
    cwd: process.cwd(),
    encoding: 'utf8',
    timeout: 120_000,
  });
  if (child.status !== 0) throw new Error(`eslint child failed: ${child.stderr}`);
  results = JSON.parse(child.stdout) as typeof results;
}, 150_000);

describe('raw db.get(sql...) (lint, PROMPT 020.1)', () => {
  it.each(PATHS)('is an error in %s', (path) => {
    for (const name of Object.keys(BAD)) {
      const messages = results[`${name} ${path}`];
      expect(messages).toHaveLength(1);
      expect(messages?.[0]).toContain('Use db.all(sql...)[0]');
    }
  });

  it.each(PATHS)('leaves db.all, the query builder and other get calls alone in %s', (path) => {
    for (const name of Object.keys(GOOD)) expect(results[`${name} ${path}`]).toEqual([]);
  });

  it('keeps the clock rule (D29), which shares this ESLint rule', () => {
    expect(results['clock src/data/lintProbe.ts']).toHaveLength(1);
    expect(results['clock src/lib/clock.ts']).toEqual([]);
  });
});
