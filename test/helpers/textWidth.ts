import { jest } from '@jest/globals';

import { fontFaces } from '@/theme/fonts';
import { typeScale, type TextVariant } from '@/theme/tokens';

/*
 * Text width from the bundled font files, for layout budget tests (Jest has no layout engine).
 * Reads each glyph's advance width (TrueType hmtx table, characters mapped with cmap format 4) and
 * adds the type style's letter spacing. Kerning is ignored, so add a margin when comparing.
 */

interface Bytes {
  readonly length: number;
  readUInt16BE(offset: number): number;
  readInt16BE(offset: number): number;
  readUInt32BE(offset: number): number;
}
const fs = jest.requireActual<{ readFileSync(path: string): Bytes }>('node:fs');

const FONT_DIRS: Readonly<Record<string, string>> = {
  RedHatText: 'red-hat-text',
  InstrumentSans: 'instrument-sans',
  SplineSansMono: 'spline-sans-mono',
};

interface Font {
  readonly unitsPerEm: number;
  readonly advance: (char: string) => number;
}

function parseFont(bytes: Bytes): Font {
  const tables = new Map<string, number>();
  const count = bytes.readUInt16BE(4);
  for (let i = 0; i < count; i += 1) {
    const at = 12 + i * 16;
    const tag = String.fromCharCode(
      bytes.readUInt16BE(at) >> 8,
      bytes.readUInt16BE(at) & 0xff,
      bytes.readUInt16BE(at + 2) >> 8,
      bytes.readUInt16BE(at + 2) & 0xff,
    );
    tables.set(tag, bytes.readUInt32BE(at + 8));
  }
  const table = (tag: string) => {
    const offset = tables.get(tag);
    if (offset === undefined) throw new Error(`font has no ${tag} table`);
    return offset;
  };
  const unitsPerEm = bytes.readUInt16BE(table('head') + 18);
  const metrics = bytes.readUInt16BE(table('hhea') + 34);
  const hmtx = table('hmtx');
  const advanceOf = (glyph: number) => bytes.readUInt16BE(hmtx + Math.min(glyph, metrics - 1) * 4);

  // cmap: the Unicode BMP subtable (format 4).
  const cmap = table('cmap');
  let sub = -1;
  for (let i = 0; i < bytes.readUInt16BE(cmap + 2); i += 1) {
    const at = cmap + 4 + i * 8;
    const offset = cmap + bytes.readUInt32BE(at + 4);
    if (bytes.readUInt16BE(offset) === 4) {
      sub = offset;
      break;
    }
  }
  if (sub < 0) throw new Error('font has no cmap format 4 subtable');
  const segments = bytes.readUInt16BE(sub + 6) / 2;
  const ends = sub + 14;
  const starts = ends + segments * 2 + 2;
  const deltas = starts + segments * 2;
  const ranges = deltas + segments * 2;
  const glyphOf = (code: number): number => {
    for (let i = 0; i < segments; i += 1) {
      if (code > bytes.readUInt16BE(ends + i * 2)) continue;
      const start = bytes.readUInt16BE(starts + i * 2);
      if (code < start) return 0;
      const delta = bytes.readInt16BE(deltas + i * 2);
      const rangeAt = ranges + i * 2;
      const range = bytes.readUInt16BE(rangeAt);
      if (range === 0) return (code + delta) & 0xffff;
      const glyph = bytes.readUInt16BE(rangeAt + range + (code - start) * 2);
      return glyph === 0 ? 0 : (glyph + delta) & 0xffff;
    }
    return 0;
  };
  return { unitsPerEm, advance: (char) => advanceOf(glyphOf(char.codePointAt(0) ?? 0)) };
}

const cache = new Map<string, Font>();
function fontFor(variant: TextVariant): Font {
  const style = typeScale[variant];
  const name = fontFaces[style.role][style.weight];
  if (name === undefined) throw new Error(`no bundled font for ${variant}`);
  let font = cache.get(name);
  if (font === undefined) {
    const family = name.split('_')[0]!;
    const dir = FONT_DIRS[family];
    if (dir === undefined) throw new Error(`unknown font family ${family}`);
    const weight = name.slice(family.length + 1);
    font = parseFont(
      fs.readFileSync(`node_modules/@expo-google-fonts/${dir}/${weight}/${name}.ttf`),
    );
    cache.set(name, font);
  }
  return font;
}

/** The width in points of `text` in a type style, from the font's advance widths. */
export function textWidth(text: string, variant: TextVariant): number {
  const style = typeScale[variant];
  const font = fontFor(variant);
  const chars = [...text];
  const units = chars.reduce((sum, char) => sum + font.advance(char), 0);
  return (units / font.unitsPerEm) * style.fontSize + style.letterSpacing * chars.length;
}
