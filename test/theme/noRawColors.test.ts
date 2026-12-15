import { describe, expect, it, jest } from '@jest/globals';

/*
 * Components and screens must use theme tokens, never raw colour values (D26). Raw colours live
 * only in src/theme/tokens.ts. Paths are relative to the repository root, where Jest runs.
 */

/** The parts of node:fs this test uses (@types/node is not installed). */
interface FsSubset {
  readdirSync(
    path: string,
    options: { withFileTypes: true },
  ): { name: string; isDirectory(): boolean }[];
  readFileSync(path: string, encoding: 'utf8'): string;
}
const fs = jest.requireActual<FsSubset>('node:fs');

const SCANNED = ['src/components', 'src/app'];
const RAW_COLOUR = /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(/;

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

function rawColourLines(file: string): string[] {
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .flatMap((line, i) => (RAW_COLOUR.test(line) ? [`${file}:${i + 1}: ${line.trim()}`] : []));
}

describe('no raw colours outside the theme tokens', () => {
  it.each(SCANNED)('%s uses theme tokens only', (dir) => {
    const files = sourceFiles(dir);
    expect(files.length).toBeGreaterThan(0);
    expect(files.flatMap(rawColourLines)).toEqual([]);
  });

  it('detects a raw colour (self-check)', () => {
    expect(RAW_COLOUR.test("color: '#0B1F4D'")).toBe(true);
    expect(RAW_COLOUR.test('backgroundColor: rgba(0, 0, 0, 0.5)')).toBe(true);
    expect(RAW_COLOUR.test('color: theme.colors.primary')).toBe(false);
  });
});
