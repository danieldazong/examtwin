import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import type { ComponentProps } from 'react';

import { useTheme } from '@/theme/ThemeProvider';
import type { ColorTokens } from '@/theme/tokens';

type MaterialName = ComponentProps<typeof MaterialIcons>['name'];

/**
 * Our semantic icon names mapped to the closest bundled Material icon (D27). The designs use
 * Material Symbols Outlined; the bundled set is Material Icons, so outline variants are used where
 * they exist.
 */
export const ICONS = {
  flag: 'outlined-flag',
  'flag-filled': 'flag',
  timer: 'timer',
  check: 'check-circle',
  cross: 'cancel',
  lock: 'lock-outline',
  calculator: 'calculate',
  'review-grid': 'grid-view',
  streak: 'local-fire-department',
  flashcards: 'style',
  home: 'home',
  exams: 'assignment',
  practice: 'quiz',
  progress: 'bar-chart',
  settings: 'settings',
  'chevron-right': 'chevron-right',
  'chevron-left': 'chevron-left',
  'external-link': 'open-in-new',
  info: 'info-outline',
  warning: 'warning-amber',
  close: 'close',
  back: 'arrow-back',
  retry: 'replay',
  offline: 'cloud-off',
  download: 'download',
  error: 'error-outline',
  empty: 'inbox',
  'expand-more': 'expand-more',
  calendar: 'event',
  clock: 'schedule',
  domains: 'category',
  'arrow-forward': 'arrow-forward',
  'brand-pharmacy': 'local-pharmacy',
  delete: 'delete-outline',
} as const satisfies Record<string, MaterialName>;

export type IconName = keyof typeof ICONS;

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
      name={ICONS[name]}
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
