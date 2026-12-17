/*
 * Design tokens from design/examtwin_design_system.md (the approved Stitch design system).
 * This is the ONLY file in src that may contain raw colour values. Components read tokens through
 * useTheme(); a test fails if a raw hex colour appears in src/components or src/app.
 */

/** Colours named by meaning. A dark theme (D26) supplies the same names with other values. */
export interface ColorTokens {
  readonly primary: string;
  readonly onPrimary: string;
  readonly primaryContainer: string;
  readonly onPrimaryContainer: string;
  readonly accent: string;
  readonly onAccent: string;
  readonly accentContainer: string;
  readonly onAccentContainer: string;
  readonly surface: string;
  readonly surfaceCard: string;
  readonly onSurface: string;
  readonly onSurfaceVariant: string;
  readonly outline: string;
  /** Decorative only: 1.70:1 on white, too low for meaningful icons or borders (D28). */
  readonly outlineStrong: string;
  readonly success: string;
  readonly onSuccess: string;
  readonly successContainer: string;
  readonly onSuccessContainer: string;
  readonly error: string;
  readonly onError: string;
  readonly errorContainer: string;
  readonly onErrorContainer: string;
  readonly streak: string;
  readonly streakContainer: string;
  /** on-primary at 10% over primary (chips inside the dark hero card). */
  readonly onPrimaryOverlay: string;
  /** Tint of the soft ambient shadow (primary navy). */
  readonly shadow: string;
  /** Dims the screen behind a dialog or the calculator sheet (PROMPT 012). Decorative. */
  readonly scrim: string;
}

export const lightColors: ColorTokens = {
  primary: '#0B1F4D',
  onPrimary: '#FFFFFF',
  primaryContainer: '#EEF0FF',
  onPrimaryContainer: '#0B1F4D',
  accent: '#FFC627',
  onAccent: '#0B1F4D',
  accentContainer: '#FFEFD2',
  onAccentContainer: '#251A00',
  surface: '#F5F6FA',
  surfaceCard: '#FFFFFF',
  onSurface: '#0B1C30',
  onSurfaceVariant: '#505F76',
  outline: '#E1E2EC',
  outlineStrong: '#C5C6D0',
  success: '#15803D',
  onSuccess: '#FFFFFF',
  successContainer: '#E8F7EE',
  onSuccessContainer: '#003916',
  error: '#B91C1C',
  onError: '#FFFFFF',
  errorContainer: '#FFEDEA',
  onErrorContainer: '#690005',
  streak: '#C2410C',
  streakContainer: '#FFF3E0',
  onPrimaryOverlay: 'rgba(255, 255, 255, 0.10)',
  shadow: '#0B1F4D',
  scrim: 'rgba(11, 31, 77, 0.45)',
};

/** The three type families of the design system. */
export type FontRole = 'heading' | 'body' | 'mono';
export type FontWeight = '400' | '500' | '600' | '700';

export interface TypeStyle {
  readonly role: FontRole;
  readonly weight: FontWeight;
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly letterSpacing: number;
}

/** The type scale, one entry per text style used in the designs. */
export const typeScale = {
  displayLg: { role: 'heading', weight: '700', fontSize: 36, lineHeight: 42, letterSpacing: -0.5 },
  displayLgMobile: {
    role: 'heading',
    weight: '700',
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.4,
  },
  headlineLg: {
    role: 'heading',
    weight: '700',
    fontSize: 24,
    lineHeight: 30,
    letterSpacing: -0.25,
  },
  headlineMd: { role: 'heading', weight: '700', fontSize: 20, lineHeight: 26, letterSpacing: -0.2 },
  titleLg: { role: 'heading', weight: '700', fontSize: 17, lineHeight: 22, letterSpacing: -0.1 },
  titleMd: { role: 'heading', weight: '600', fontSize: 15, lineHeight: 20, letterSpacing: 0 },
  bodyLg: { role: 'body', weight: '400', fontSize: 16, lineHeight: 24, letterSpacing: 0 },
  bodyMd: { role: 'body', weight: '400', fontSize: 14, lineHeight: 20, letterSpacing: 0 },
  bodySm: { role: 'body', weight: '400', fontSize: 12, lineHeight: 17, letterSpacing: 0.1 },
  labelLg: { role: 'body', weight: '600', fontSize: 15, lineHeight: 20, letterSpacing: 0 },
  labelMd: { role: 'body', weight: '600', fontSize: 13, lineHeight: 18, letterSpacing: 0.1 },
  labelSm: { role: 'body', weight: '600', fontSize: 11, lineHeight: 14, letterSpacing: 0.2 },
  monoMd: { role: 'mono', weight: '600', fontSize: 14, lineHeight: 18, letterSpacing: 0 },
  monoSm: { role: 'mono', weight: '500', fontSize: 12, lineHeight: 16, letterSpacing: 0 },
} as const satisfies Record<string, TypeStyle>;

export type TextVariant = keyof typeof typeScale;

/** 4/8 px rhythm. */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  section: 20,
  pageMargin: 16,
} as const;

export const radii = {
  sm: 8,
  default: 12,
  md: 16,
  lg: 20,
  xl: 24,
  full: 9999,
} as const;

/** Durations in milliseconds. */
export const motion = {
  stateChange: 120,
  surfaceEnter: 220,
  surfaceExit: 150,
} as const;

export const layout = {
  /** Minimum touch target in points (WCAG 2.5.8 and platform guidance). */
  minTouchTarget: 44,
  /** Text grows with the system font size up to this multiple, so layouts stay usable. */
  maxFontSizeMultiplier: 2,
  /** Opacity of disabled controls. */
  disabledOpacity: 0.4,
} as const;
