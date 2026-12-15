import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';

import { AppBootstrap, createDefaultBootstrapDeps } from '@/bootstrap';
import { ThemeProvider, useAppFonts } from '@/theme';

// Keep the splash screen up until start-up has settled (fonts, config, database, services).
SplashScreen.preventAutoHideAsync().catch(() => {
  // Already hidden or not available (for example in tests): nothing to do.
});

const bootstrapDeps = createDefaultBootstrapDeps();

function hideSplash(): void {
  SplashScreen.hideAsync().catch(() => undefined);
}

/**
 * Start-up order (PROMPT 010): splash stays up → fonts load (or fall back) → active field config →
 * database and migrations → service container → splash hides. See docs/ARCHITECTURE.md.
 */
export default function RootLayout() {
  const fonts = useAppFonts();
  if (fonts === 'loading') return null;
  return (
    <ThemeProvider customFonts={fonts === 'loaded'}>
      <AppBootstrap deps={bootstrapDeps} onSettled={hideSplash}>
        <Stack screenOptions={{ headerShown: false }} />
      </AppBootstrap>
    </ThemeProvider>
  );
}
