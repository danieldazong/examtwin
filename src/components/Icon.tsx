import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import type { ComponentProps } from 'react';

import { useTheme } from '@/theme/ThemeProvider';
import type { ColorTokens } from '@/theme/tokens';

import { ICON_NAMES, ICONS, type IconName } from './iconNames';

type MaterialName = ComponentProps<typeof MaterialIcons>['name'];

/** Compile-time check: every semantic name maps to a glyph in the bundled MaterialIcons font. */
const GLYPHS: Readonly<Record<IconName, MaterialName>> = ICONS;

export { ICON_NAMES, ICONS, type IconName };

interface IconBaseProps {
  readonly name: IconName;
  /** Size in points. Defaults to 24. */
  readonly size?: number;
  /** A colour token. Defaults to onSurface. */
  readonly color?: keyof ColorTokens;
  readonly testID?: string;
}

/**
 * An icon is decorative by default (hidden from screen readers, because a visible label beside it
 * says the same). An icon that carries meaning on its own must pass `label`.
 */
export type IconProps = IconBaseProps & { readonly label?: string };

export function Icon({ name, size = 24, color = 'onSurface', label, testID }: IconProps) {
  const theme = useTheme();
  const accessible = label !== undefined;
  return (
    <MaterialIcons
      name={GLYPHS[name]}
      size={size}
      color={theme.colors[color]}
      testID={testID}
      accessible={accessible}
      accessibilityRole={accessible ? 'image' : undefined}
      accessibilityLabel={label}
      accessibilityElementsHidden={!accessible}
      importantForAccessibility={accessible ? 'yes' : 'no-hide-descendants'}
      allowFontScaling={false}
    />
  );
}
