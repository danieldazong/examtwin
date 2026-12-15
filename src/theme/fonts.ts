import { InstrumentSans_400Regular } from '@expo-google-fonts/instrument-sans/400Regular';
import { InstrumentSans_600SemiBold } from '@expo-google-fonts/instrument-sans/600SemiBold';
import { RedHatText_600SemiBold } from '@expo-google-fonts/red-hat-text/600SemiBold';
import { RedHatText_700Bold } from '@expo-google-fonts/red-hat-text/700Bold';
import { SplineSansMono_500Medium } from '@expo-google-fonts/spline-sans-mono/500Medium';
import { SplineSansMono_600SemiBold } from '@expo-google-fonts/spline-sans-mono/600SemiBold';

import type { FontRole, FontWeight } from './tokens';

/*
 * Bundled fonts (D27): only the weights the designs use. Each weight is imported from its own
 * sub-path so the other weights stay out of the bundle. Nothing is downloaded at runtime.
 */

/** Font name -> bundled font file, as expo-font's useFonts expects. */
export const fontAssets = {
  RedHatText_600SemiBold,
  RedHatText_700Bold,
  InstrumentSans_400Regular,
  InstrumentSans_600SemiBold,
  SplineSansMono_500Medium,
  SplineSansMono_600SemiBold,
} as const;

export type FontName = keyof typeof fontAssets;

/** The bundled face for each role and weight used by the type scale. */
export const fontFaces: Readonly<Record<FontRole, Partial<Record<FontWeight, FontName>>>> = {
  heading: { '600': 'RedHatText_600SemiBold', '700': 'RedHatText_700Bold' },
  body: { '400': 'InstrumentSans_400Regular', '600': 'InstrumentSans_600SemiBold' },
  mono: { '500': 'SplineSansMono_500Medium', '600': 'SplineSansMono_600SemiBold' },
};
