import { beforeAll, describe, expect, it, jest } from '@jest/globals';

/*
 * D33: only src/data/devContent.ts may import "@dev-content". These tests run the project's real
 * ESLint config (eslint.config.js) on fixture code at the paths where it would live, so the rule
 * is proven by the same lint that "npm run lint" runs. ESLint loads its config with a dynamic
 * import, which Jest's module sandbox cannot run, so the linting happens in one child Node process.
 */

interface ChildProcess {
  spawnSync(
    command: string,
    args: readonly string[],
    options: { input: string; cwd: string; encoding: 'utf8'; timeout: number },
  ): { status: number | null; stdout: string; stderr: string };
}
const { spawnSync } = jest.requireActual<ChildProcess>('node:child_process');

const FIXTURE = `import { devContent } from '@dev-content';\n\nexport const probe = devContent;\n`;

const BLOCKED = [
  ['a screen', 'src/screens/LintProbe.tsx'],
  ['a route', 'src/app/lint-probe.tsx'],
  ['a component', 'src/components/LintProbe.tsx'],
  ['another data module', 'src/data/lintProbe.ts'],
  ['a repository', 'src/data/repositories/lintProbe.ts'],
  ['the bootstrap', 'src/bootstrap/lintProbe.ts'],
  ['a test', 'test/app/lintProbe.test.ts'],
  ['a data test', 'test/data/lintProbe.test.ts'],
  ['a script', 'scripts/lintProbe.js'],
] as const;
const ALLOWED = 'src/data/devContent.ts';

/** Lints the fixture at every path with the real config; returns [ruleId, message] per path. */
const LINT_SCRIPT = `
const { ESLint } = require('eslint');
let input = '';
process.stdin.on('data', (chunk) => (input += chunk));
process.stdin.on('end', async () => {
  const { code, paths } = JSON.parse(input);
  const eslint = new ESLint({ cwd: process.cwd() });
  const out = {};
  for (const filePath of paths) {
    const [result] = await eslint.lintText(code, { filePath });
    out[filePath] = result.messages.map((m) => [m.ruleId, m.message]);
  }
  process.stdout.write(JSON.stringify(out));
});
`;

let results: Record<string, [string | null, string][]> = {};

beforeAll(() => {
  const paths = [...BLOCKED.map(([, path]) => path), ALLOWED];
  const child = spawnSync(process.execPath, ['-e', LINT_SCRIPT], {
    input: JSON.stringify({ code: FIXTURE, paths }),
    cwd: process.cwd(),
    encoding: 'utf8',
    timeout: 120_000,
  });
  if (child.status !== 0) throw new Error(`eslint child failed: ${child.stderr}`);
  results = JSON.parse(child.stdout) as typeof results;
}, 150_000);

const restricted = (path: string) =>
  (results[path] ?? []).filter(([rule]) => rule === 'no-restricted-imports').map(([, m]) => m);

describe('"@dev-content" import boundary (lint, D33)', () => {
  it.each(BLOCKED)('is an error in %s', (_label, filePath) => {
    const messages = restricted(filePath);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('Development content is only loaded by src/data/devContent.ts');
  });

  it('is allowed in src/data/devContent.ts, and the alias is not reported as unresolved', () => {
    expect(results[ALLOWED]).toBeDefined();
    const problems = (results[ALLOWED] ?? []).filter(
      ([rule]) => rule === 'no-restricted-imports' || rule === 'import/no-unresolved',
    );
    expect(problems).toEqual([]);
  });
});
