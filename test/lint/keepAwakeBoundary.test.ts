import { beforeAll, describe, expect, it, jest } from '@jest/globals';

/*
 * D44: only src/screens/exam/useExamKeepAwake.ts may import expo-keep-awake, so nothing else in the
 * app can keep the screen awake. Like devContentBoundary.test.ts, this runs the project's real
 * ESLint config on fixture code at the paths where it would live, in one child Node process.
 */

interface ChildProcess {
  spawnSync(
    command: string,
    args: readonly string[],
    options: { input: string; cwd: string; encoding: 'utf8'; timeout: number },
  ): { status: number | null; stdout: string; stderr: string };
}
const { spawnSync } = jest.requireActual<ChildProcess>('node:child_process');

const FIXTURES = {
  named: `import { activateKeepAwakeAsync } from 'expo-keep-awake';\n\nexport const probe = activateKeepAwakeAsync;\n`,
  hook: `import { useKeepAwake } from 'expo-keep-awake';\n\nexport const probe = useKeepAwake;\n`,
  // Storage stays off limits in the allowed file (D20).
  storage: `import { openDatabaseSync } from 'expo-sqlite';\n\nexport const probe = openDatabaseSync;\n`,
};

const BLOCKED = [
  ['another exam screen file', 'src/screens/exam/LintProbe.tsx'],
  ['the results screen', 'src/screens/results/LintProbe.tsx'],
  ['a screen', 'src/screens/LintProbe.tsx'],
  ['a route', 'src/app/lint-probe.tsx'],
  ['a component', 'src/components/LintProbe.tsx'],
  ['the icon component', 'src/components/Icon.tsx'],
  ['the data layer', 'src/data/lintProbe.ts'],
  ['the development content loader', 'src/data/devContent.ts'],
  ['the bootstrap', 'src/bootstrap/lintProbe.ts'],
] as const;
const ALLOWED = 'src/screens/exam/useExamKeepAwake.ts';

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
      out[name + ' ' + filePath] = result.messages.map((m) => [m.ruleId, m.message]);
    }
  }
  process.stdout.write(JSON.stringify(out));
});
`;

let results: Record<string, [string | null, string][]> = {};

beforeAll(() => {
  const paths = [...BLOCKED.map(([, path]) => path), ALLOWED];
  const child = spawnSync(process.execPath, ['-e', LINT_SCRIPT], {
    input: JSON.stringify({ fixtures: FIXTURES, paths }),
    cwd: process.cwd(),
    encoding: 'utf8',
    timeout: 120_000,
  });
  if (child.status !== 0) throw new Error(`eslint child failed: ${child.stderr}`);
  results = JSON.parse(child.stdout) as typeof results;
}, 150_000);

const restricted = (fixture: keyof typeof FIXTURES, path: string) =>
  (results[`${fixture} ${path}`] ?? [])
    .filter(([rule]) => rule === 'no-restricted-imports')
    .map(([, message]) => message);

describe('expo-keep-awake import boundary (lint, D44)', () => {
  it.each(BLOCKED)('is an error in %s', (_label, filePath) => {
    for (const fixture of ['named', 'hook'] as const) {
      const messages = restricted(fixture, filePath);
      expect(messages).toHaveLength(1);
      expect(messages[0]).toContain('Only src/screens/exam/useExamKeepAwake.ts keeps the screen');
    }
  });

  it('is allowed in src/screens/exam/useExamKeepAwake.ts, where the other rules still apply', () => {
    expect(restricted('named', ALLOWED)).toEqual([]);
    expect(restricted('hook', ALLOWED)).toEqual([]);
    expect(restricted('storage', ALLOWED)).toHaveLength(1);
  });
});
