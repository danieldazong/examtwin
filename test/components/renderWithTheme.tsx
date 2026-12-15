import '../helpers/preloadReactNative';

import { render } from '@testing-library/react-native';
import type { ReactElement, ReactNode } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ThemeProvider } from '@/theme/ThemeProvider';

const METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

/** The providers the app puts around every screen: safe area and the light theme. */
export function Themed({
  children,
  customFonts = true,
}: {
  readonly children: ReactNode;
  readonly customFonts?: boolean;
}) {
  return (
    <SafeAreaProvider initialMetrics={METRICS}>
      <ThemeProvider customFonts={customFonts}>{children}</ThemeProvider>
    </SafeAreaProvider>
  );
}

/** Renders inside the light theme and a safe-area provider, as the app does. */
export function renderWithTheme(element: ReactElement, customFonts = true) {
  return render(<Themed customFonts={customFonts}>{element}</Themed>);
}
