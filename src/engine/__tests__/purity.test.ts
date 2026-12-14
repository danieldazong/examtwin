import { describe, expect, it, jest } from '@jest/globals';

// Scans the engine's source files. fs is loaded through Jest with a minimal type, so app code
// never gets Node types.
interface FsSubset {
  readdirSync(path: string): string[];
  readFileSync(path: string, encoding: 'utf8'): string;
}
const fs = jest.requireActual<FsSubset>('node:fs');

const ENGINE_DIR = 'src/engine';

/** Clock and randomness: the engine must take time as an input and be deterministic (D15). */
const FORBIDDEN_CALLS: readonly [string, RegExp][] = [
  ['Date.now', /\bDate\.now\b/],
  ['new Date() with no arguments', /\bnew\s+Date\s*\(\s*\)/],
  ['Math.random', /\bMath\.random\b/],
];

/** The engine may import only its own files, the config schemas and zod. */
const ALLOWED_IMPORT = /^(\.\/|\.\.\/|@\/config\/schemas\/|zod$)/;

function engineSources(): { name: string; text: string }[] {
  return fs
    .readdirSync(ENGINE_DIR)
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .map((name) => ({ name, text: fs.readFileSync(`${ENGINE_DIR}/${name}`, 'utf8') }));
}

function importsOf(text: string): string[] {
  const specifiers: string[] = [];
  const pattern =
    /(?:\bfrom\s+|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s+)['"]([^'"]+)['"]/gm;
  for (const match of text.matchAll(pattern)) specifiers.push(match[1]!);
  return specifiers;
}

function forbiddenCallsIn(text: string): string[] {
  return FORBIDDEN_CALLS.filter(([, pattern]) => pattern.test(text)).map(([label]) => label);
}

describe('engine purity', () => {
  it('finds the engine source files', () => {
    const names = engineSources().map((source) => source.name);
    expect(names).toEqual(
      expect.arrayContaining(['forms.ts', 'index.ts', 'scoring.ts', 'session.ts', 'timer.ts']),
    );
  });

  it('never reads the clock or uses randomness', () => {
    const found = engineSources().flatMap((s) =>
      forbiddenCallsIn(s.text).map((label) => `${s.name}: ${label}`),
    );
    expect(found).toEqual([]);
  });

  it('imports nothing from React, React Native, Expo, SQLite, Supabase or other packages', () => {
    const bad = engineSources().flatMap((s) =>
      importsOf(s.text)
        .filter((specifier) => !ALLOWED_IMPORT.test(specifier))
        .map((specifier) => `${s.name}: ${specifier}`),
    );
    expect(bad).toEqual([]);
  });

  it('the scanners detect forbidden code (self-check)', () => {
    expect(forbiddenCallsIn('const t = Date.now();')).toEqual(['Date.now']);
    expect(forbiddenCallsIn('const d = new Date( );')).toEqual(['new Date() with no arguments']);
    expect(forbiddenCallsIn('const d = new Date(endsAt);')).toEqual([]);
    expect(forbiddenCallsIn('const r = Math.random();')).toEqual(['Math.random']);
    const sample =
      "import { View } from 'react-native';\nimport x from './local';\nconst s = require('expo-sqlite');";
    expect(importsOf(sample).filter((s) => !ALLOWED_IMPORT.test(s))).toEqual([
      'react-native',
      'expo-sqlite',
    ]);
  });
});
