/*
 * Plain data, no React Native and no icon font, so the config schemas can check icon names
 * against it (fieldConfig's brandIcon, PROMPT 011) without importing the Icon component.
 * src/components/Icon.tsx checks every value exists in the bundled MaterialIcons font at compile
 * time, and test/components/iconGlyphs.test.ts checks it against the real glyph map.
 */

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
  play: 'play-arrow',
  unanswered: 'radio-button-unchecked',
  'radio-checked': 'radio-button-checked',
  backspace: 'backspace',
  'trending-up': 'trending-up',
  lightbulb: 'lightbulb-outline',
  touch: 'touch-app',
  'card-add': 'library-add',
  'card-added': 'library-add-check',
  'done-all': 'done-all',
} as const;

export type IconName = keyof typeof ICONS;

/** Every semantic icon name, derived from the map (never copied by hand). */
export const ICON_NAMES = Object.keys(ICONS) as [IconName, ...IconName[]];
