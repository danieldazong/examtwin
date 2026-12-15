import * as ReactNative from 'react-native';

/*
 * Import this (for its side effect) in any test file that renders React Native components.
 *
 * Why (PROMPT 009.1 flaky-test root cause): react-native exposes its components through lazy
 * getters, so the first render in a test file loads ScrollView, Pressable and friends inside that
 * test. Measured on the owner's PC this one-time load costs about 0.6 to 1.4 s, and several times
 * more when the machine is busy. It was billed to the 5 s timeout of whichever test rendered
 * first; under load the first diagnostics test timed out, and its abandoned render then finished
 * during the next test and replaced RNTL's global `screen`, failing that test too.
 *
 * Loading the components here moves that cost to test-file load, which has no per-test timeout,
 * so each test's time measures only its own work. Keep the list in step with the react-native
 * components that src uses.
 */
const PRELOADED = [
  ReactNative.View,
  ReactNative.Text,
  ReactNative.ScrollView,
  ReactNative.Pressable,
  ReactNative.ActivityIndicator,
  ReactNative.StyleSheet,
  ReactNative.Platform,
] as const;

/** How many react-native modules were preloaded (for the self-check test). */
export const preloadedCount = PRELOADED.filter((module) => module !== undefined).length;
