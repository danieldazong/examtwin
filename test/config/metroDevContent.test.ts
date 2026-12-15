import { describe, expect, it, jest } from '@jest/globals';

/*
 * D33: metro.config.js decides at bundle time what "@dev-content" is. Each case loads the real
 * metro.config.js in a fresh Node process with a given EXPO_PUBLIC_DEV_CONTENT, then asks its
 * resolver for "@dev-content" and for an ordinary module. (The full bundle proof, an export with
 * and without the variable, is in docs/TESTING.md and the PROMPT 011 report.)
 */

interface ChildProcess {
  spawnSync(
    command: string,
    args: readonly string[],
    options: { cwd: string; encoding: 'utf8'; timeout: number; env: Record<string, string> },
  ): { status: number | null; stdout: string; stderr: string };
}
const { spawnSync } = jest.requireActual<ChildProcess>('node:child_process');
const nodeProcess = process as unknown as { env: Record<string, string | undefined> };

const PROBE = `
const config = require('./metro.config.js');
const resolve = config.resolver.resolveRequest;
const context = { resolveRequest: (_ctx, name) => ({ type: 'upstream', name }) };
const alias = resolve(context, '@dev-content', 'ios');
const other = resolve(context, 'react', 'ios');
process.stdout.write(JSON.stringify({ alias, other }));
`;

function resolveWith(value: string | undefined) {
  const env: Record<string, string> = {};
  for (const [key, val] of Object.entries(nodeProcess.env)) {
    if (val !== undefined && key !== 'EXPO_PUBLIC_DEV_CONTENT') env[key] = val;
  }
  if (value !== undefined) env.EXPO_PUBLIC_DEV_CONTENT = value;
  const child = spawnSync(process.execPath, ['-e', PROBE], {
    cwd: process.cwd(),
    encoding: 'utf8',
    timeout: 60_000,
    env,
  });
  if (child.status !== 0) throw new Error(`metro config probe failed: ${child.stderr}`);
  return JSON.parse(child.stdout) as {
    alias: { type: string; filePath: string };
    other: { type: string; name: string };
  };
}

const file = (path: string) => path.replace(/\\/g, '/');

describe('metro.config.js "@dev-content" alias (D33)', () => {
  it('resolves to the development content only when EXPO_PUBLIC_DEV_CONTENT is "1"', () => {
    const { alias } = resolveWith('1');
    expect(alias.type).toBe('sourceFile');
    expect(file(alias.filePath)).toMatch(/\/exams\/dev-content\.ts$/);
  }, 60_000);

  it.each([
    ['unset', undefined],
    ['empty', ''],
    ['"0"', '0'],
    ['"true" (only "1" enables it)', 'true'],
    ['" 1" with a space', ' 1'],
  ])(
    'resolves to the stub when the variable is %s',
    (_label, value) => {
      const { alias } = resolveWith(value);
      expect(alias.type).toBe('sourceFile');
      expect(file(alias.filePath)).toMatch(/\/exams\/dev-content\.stub\.ts$/);
    },
    60_000,
  );

  it('passes every other module to the normal resolver', () => {
    expect(resolveWith('1').other).toEqual({ type: 'upstream', name: 'react' });
  }, 60_000);
});
