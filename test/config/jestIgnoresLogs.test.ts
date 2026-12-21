import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';

/*
 * PROMPT 021: a file in .logs/ is never collected as a test (it once was, and failed a check). A
 * real test file is put there and Jest itself lists the tests it would run.
 */

interface ChildProcess {
  spawnSync(
    command: string,
    args: readonly string[],
    options: { cwd: string; encoding: 'utf8'; timeout: number },
  ): { status: number | null; stdout: string; stderr: string };
}
interface FileSystem {
  mkdirSync(path: string, options: { recursive: boolean }): void;
  writeFileSync(path: string, text: string): void;
  readFileSync(path: string, encoding: 'utf8'): string;
  rmSync(path: string, options: { force: boolean }): void;
}
const { spawnSync } = jest.requireActual<ChildProcess>('node:child_process');
const fs = jest.requireActual<FileSystem>('node:fs');

const PROBE = '.logs/jestIgnoreProbe.test.js';
const PATTERN = '/\\.logs/';

type JestConfig = Record<string, unknown> & {
  testPathIgnorePatterns: string[];
  modulePathIgnorePatterns: string[];
};
const shipped = (JSON.parse(fs.readFileSync('package.json', 'utf8')) as { jest: JestConfig }).jest;

/** The tests Jest would run with these ignore patterns, in .logs/ and this folder only. */
function listTests(
  ignore: Pick<JestConfig, 'testPathIgnorePatterns' | 'modulePathIgnorePatterns'>,
) {
  const config = {
    rootDir: process.cwd(),
    roots: ['<rootDir>/.logs', '<rootDir>/test/config'],
    ...ignore,
  };
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    ['node_modules/jest/bin/jest.js', '--listTests', '--config', JSON.stringify(config)],
    { cwd: process.cwd(), encoding: 'utf8', timeout: 60_000 },
  );
  if (status !== 0) throw new Error(`jest --listTests failed: ${stderr}`);
  return stdout.replace(/\\/g, '/');
}

const without = (patterns: readonly string[]) => patterns.filter((p) => p !== PATTERN);

describe('Jest and the .logs folder', () => {
  beforeAll(() => {
    fs.mkdirSync('.logs', { recursive: true });
    fs.writeFileSync(PROBE, "test('probe', () => undefined);\n");
  });
  afterAll(() => fs.rmSync(PROBE, { force: true }));

  it('is left out of the tests and of the modules', () => {
    expect(shipped.testPathIgnorePatterns).toContain(PATTERN);
    expect(shipped.modulePathIgnorePatterns).toContain(PATTERN);
  });

  it.each([
    [
      'the test paths alone',
      {
        testPathIgnorePatterns: shipped.testPathIgnorePatterns,
        modulePathIgnorePatterns: without(shipped.modulePathIgnorePatterns),
      },
    ],
    [
      'the module paths alone',
      {
        testPathIgnorePatterns: without(shipped.testPathIgnorePatterns),
        modulePathIgnorePatterns: shipped.modulePathIgnorePatterns,
      },
    ],
  ])('a test file in .logs/ is not collected: %s', (_name, ignore) => {
    const listed = listTests(ignore);
    expect(listed).toContain('test/config/jestIgnoresLogs.test.ts');
    expect(listed).not.toContain('.logs/');
  });

  it('self-check: without the patterns the same file is collected', () => {
    const listed = listTests({
      testPathIgnorePatterns: without(shipped.testPathIgnorePatterns),
      modulePathIgnorePatterns: without(shipped.modulePathIgnorePatterns),
    });
    expect(listed).toContain(PROBE);
  });
});
