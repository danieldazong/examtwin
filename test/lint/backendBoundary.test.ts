import { beforeAll, describe, expect, it, jest } from '@jest/globals';

/*
 * PROMPT 020: only src/data/backend may import Supabase or the session's storage, and only
 * src/lib/log.ts may write to the console. Like keepAwakeBoundary.test.ts, this runs the project's
 * real ESLint config on fixture code at the paths where it would live, in one child Node process.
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
  supabase: `import { createClient } from '@supabase/supabase-js';\n\nexport const probe = createClient;\n`,
  authPackage: `import { AuthClient } from '@supabase/auth-js';\n\nexport const probe = AuthClient;\n`,
  secureStore: `import { getItemAsync } from 'expo-secure-store';\n\nexport const probe = getItemAsync;\n`,
  asyncStorage: `import AsyncStorage from '@react-native-async-storage/async-storage';\n\nexport const probe = AsyncStorage;\n`,
  aes: `import { AES } from 'aes-js';\n\nexport const probe = AES;\n`,
  // The local database stays off limits in the backend folder.
  storage: `import { openDatabaseSync } from 'expo-sqlite';\n\nexport const probe = openDatabaseSync;\n`,
  console: `export const probe = () => console.log('x');\n`,
};
const BACKEND_FIXTURES = ['supabase', 'authPackage', 'secureStore', 'asyncStorage', 'aes'] as const;

const BLOCKED = [
  ['a screen', 'src/screens/LintProbe.tsx'],
  ['a route', 'src/app/lint-probe.tsx'],
  ['a component', 'src/components/LintProbe.tsx'],
  ['the icon component', 'src/components/Icon.tsx'],
  ['the bootstrap', 'src/bootstrap/lintProbe.ts'],
  ['the keep-awake hook', 'src/screens/exam/useExamKeepAwake.ts'],
  ['the rest of the data layer', 'src/data/lintProbe.ts'],
  ['a repository', 'src/data/repositories/lintProbe.ts'],
  ['the development content loader', 'src/data/devContent.ts'],
  ['an app test', 'test/app/lintProbe.test.ts'],
] as const;
const ALLOWED = 'src/data/backend/lintProbe.ts';
const LOGGER = 'src/lib/log.ts';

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
  const paths = [...BLOCKED.map(([, path]) => path), ALLOWED, LOGGER];
  const child = spawnSync(process.execPath, ['-e', LINT_SCRIPT], {
    input: JSON.stringify({ fixtures: FIXTURES, paths }),
    cwd: process.cwd(),
    encoding: 'utf8',
    timeout: 120_000,
  });
  if (child.status !== 0) throw new Error(`eslint child failed: ${child.stderr}`);
  results = JSON.parse(child.stdout) as typeof results;
}, 150_000);

const found = (rule: string, fixture: keyof typeof FIXTURES, path: string) =>
  (results[`${fixture} ${path}`] ?? []).filter(([id]) => id === rule).map(([, text]) => text);

describe('backend import boundary (lint, PROMPT 020)', () => {
  it.each(BLOCKED)('is an error in %s', (_label, path) => {
    for (const fixture of BACKEND_FIXTURES) {
      const messages = found('no-restricted-imports', fixture, path);
      expect(messages).toHaveLength(1);
      expect(messages[0]).toContain('only reachable through src/data/backend');
    }
  });

  it('is allowed in src/data/backend, where the local database is not', () => {
    for (const fixture of BACKEND_FIXTURES) {
      expect(found('no-restricted-imports', fixture, ALLOWED)).toEqual([]);
    }
    expect(found('no-restricted-imports', 'storage', ALLOWED)).toHaveLength(1);
  });

  it('allows the console only in the logger', () => {
    expect(found('no-console', 'console', LOGGER)).toEqual([]);
    for (const path of [ALLOWED, 'src/screens/LintProbe.tsx', 'src/bootstrap/lintProbe.ts']) {
      expect(found('no-console', 'console', path)).toHaveLength(1);
    }
  });
});
