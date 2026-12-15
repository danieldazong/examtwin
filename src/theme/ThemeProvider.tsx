import { createContext, useContext, useMemo, type ReactNode } from 'react';

import { lightTheme, type Theme } from './theme';

const ThemeContext = createContext<Theme | null>(null);

export interface ThemeProviderProps {
  readonly children: ReactNode;
  /** False uses system fonts (the bundled fonts failed to load). Defaults to true. */
  readonly customFonts?: boolean;
  /** Overrides the theme (tests, and a future dark theme). */
  readonly theme?: Theme;
}

export function ThemeProvider({ children, customFonts = true, theme }: ThemeProviderProps) {
  const value = useMemo(() => theme ?? lightTheme(customFonts), [theme, customFonts]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/** The current theme. Components read every colour, size and font from here, never raw values. */
export function useTheme(): Theme {
  const theme = useContext(ThemeContext);
  if (theme === null) throw new Error('useTheme must be used inside a ThemeProvider');
  return theme;
}
