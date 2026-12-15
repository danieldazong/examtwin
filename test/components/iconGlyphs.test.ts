import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { describe, expect, it } from '@jest/globals';

import { ICONS } from '@/components';

/**
 * Every semantic icon name must point at a glyph that exists in the icon font we bundle
 * (MaterialIcons). A missing name renders as a "?" or blank on a phone, and Jest would not notice
 * because the font itself never loads in tests. The glyph map here is the real one shipped with
 * the font, read from the icon component itself; nothing is mocked.
 */

const glyphMap: Readonly<Record<string, number | string>> = MaterialIcons.getRawGlyphMap();

/** The semantic names whose Material name has no glyph in the bundled font. */
function missingGlyphs(icons: Readonly<Record<string, string>>): string[] {
  return Object.entries(icons)
    .filter(([, material]) => !Object.hasOwn(glyphMap, material))
    .map(([semantic, material]) => `${semantic} -> ${material}`);
}

describe('icon names against the bundled MaterialIcons glyph map', () => {
  it('reads a real, non-empty glyph map from the bundled family', () => {
    expect(MaterialIcons.getFontFamily()).toBe('material');
    expect(Object.keys(glyphMap).length).toBeGreaterThan(1000);
  });

  it('has a glyph for every name in the Icon map', () => {
    expect(missingGlyphs(ICONS)).toEqual([]);
  });

  it('maps every name to a private-use code point (a real icon, not a letter)', () => {
    for (const material of Object.values(ICONS)) {
      const code = glyphMap[material];
      expect(typeof code).toBe('number');
      expect(code).toBeGreaterThanOrEqual(0xe000);
    }
  });

  it('catches a misspelt name', () => {
    expect(missingGlyphs({ ...ICONS, home: 'hom' })).toEqual(['home -> hom']);
  });

  it('catches names from other icon families that we do not bundle', () => {
    // Ionicons, MaterialCommunityIcons and SF Symbols names respectively.
    const foreign = {
      a: 'home-outline',
      b: 'cards-outline',
      c: 'house.fill',
      d: 'chevron-forward',
    };
    expect(missingGlyphs(foreign)).toEqual([
      'a -> home-outline',
      'b -> cards-outline',
      'c -> house.fill',
      'd -> chevron-forward',
    ]);
  });
});
