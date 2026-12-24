import { describe, expect, it, jest } from '@jest/globals';

/*
 * D80 (PROMPT 023.5): CI accepts two domutils advisories because ExamTwin never loads react-native-svg's
 * CSS and XML parsing. This guard keeps it so: src may use react-native-svg's drawing components only
 * (Svg, Circle and the like), never its CSS module, its XML or URI loaders, local SVG files or .svg
 * imports. Paths are relative to the repository root, where Jest runs.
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

const SVG_PARSING_MESSAGE =
  'src must not parse SVG or CSS text: react-native-svg/css, SvgCss, SvgXml, SvgUri, LocalSvg and .svg ' +
  'files load css-select and domutils, whose high advisories CI accepts only because ExamTwin never ' +
  'loads them (D80, scripts/audit-check.cjs). Draw with Svg, Circle and the like, or remove the exception first.';

/** What must not appear in src, each with what it is. */
const FORBIDDEN: readonly (readonly [RegExp, string])[] = [
  [/['"]react-native-svg\/[^'"]*['"]/, 'a react-native-svg subpath (such as react-native-svg/css)'],
  [
    /\b(SvgCss|SvgCssUri|SvgWithCss|SvgWithCssUri|inlineStyles|SvgXml|SvgFromXml|SvgUri|SvgFromUri|LocalSvg|WithLocalSvg)\b/,
    'a react-native-svg loader that parses SVG or CSS text',
  ],
  [/['"][^'"\n]*\.svg(\?[^'"\n]*)?['"]/i, 'an .svg file'],
];

/** Every forbidden use in this text, as "file:line: what". */
function svgParsingUses(file: string, text: string): string[] {
  return text
    .split('\n')
    .flatMap((line, i) =>
      FORBIDDEN.filter(([pattern]) => pattern.test(line)).map(
        ([, what]) => `${file}:${i + 1}: ${what}`,
      ),
    );
}

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(tsx?|jsx?|mjs|cjs)$/.test(entry.name) ? [full] : [];
  });
}

describe('src never parses SVG or CSS text (D80)', () => {
  it('src uses only react-native-svg drawing components', () => {
    const files = sourceFiles('src');
    expect(files.length).toBeGreaterThan(0);
    const uses = files.flatMap((file) => svgParsingUses(file, fs.readFileSync(file, 'utf8')));
    if (uses.length > 0) throw new Error(`${SVG_PARSING_MESSAGE}\n${uses.join('\n')}`);
  });

  it('the drawing components it uses today pass', () => {
    expect(fs.readFileSync('src/components/ProgressRing.tsx', 'utf8')).toContain(
      "import Svg, { Circle } from 'react-native-svg';",
    );
    for (const ok of [
      "import Svg, { Circle } from 'react-native-svg';",
      "import { Path, Rect, G } from 'react-native-svg';",
      "const Svg = require('react-native-svg');",
      "const label = 'svg';",
    ]) {
      expect(svgParsingUses('ok.tsx', ok)).toEqual([]);
    }
  });

  it.each([
    ["import { SvgCss } from 'react-native-svg/css';", 2],
    ["import { SvgCssUri } from 'react-native-svg/css';", 2],
    ["export * from 'react-native-svg/css';", 1],
    ["const css = require('react-native-svg/css');", 1],
    ["import { SvgXml } from 'react-native-svg';", 1],
    ["import { SvgUri } from 'react-native-svg';", 1],
    ["import { LocalSvg, WithLocalSvg } from 'react-native-svg/css';", 2],
    ['<Svg.SvgXml xml={text} />', 1],
    ["import Logo from '../assets/logo.svg';", 1],
    ["const icon = require('./icon.SVG');", 1],
    ["import Mark from '@/assets/mark.svg?raw';", 1],
  ])('fails on: %s', (code, found) => {
    expect(svgParsingUses('src/probe.tsx', code)).toHaveLength(found);
  });

  it('its message points to the exception', () => {
    expect(SVG_PARSING_MESSAGE).toContain('D80');
    expect(SVG_PARSING_MESSAGE).toContain('scripts/audit-check.cjs');
  });
});
