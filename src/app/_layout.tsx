import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';

import { ThemeProvider, useAppFonts } from '@/theme';

// Keep the splash screen up until the fonts are ready (or have fallen back to system fonts).
SplashScreen.preventAutoHideAsync().catch(() => {
  // Already hidden or not available (for example in tests): nothing to do.
});

export default function RootLayout() {
  const fonts = useAppFonts();

  useEffect(() => {
    if (fonts !== 'loading') SplashScreen.hideAsync().catch(() => undefined);
  }, [fonts]);

  if (fonts === 'loading') return null;
  return (
    <ThemeProvider customFonts={fonts === 'loaded'}>
      <Stack screenOptions={{ headerShown: false }} />
    </ThemeProvider>
  );
}
