import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View, type ViewStyle } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';

import { useTheme } from '@/theme/ThemeProvider';
import type { ColorTokens } from '@/theme/tokens';

export interface ScreenProps {
  readonly children: ReactNode;
  /** Scrolls its content when it does not fit. Defaults to false. */
  readonly scroll?: boolean;
  /** Background colour token. Defaults to surface (the light canvas). */
  readonly background?: keyof ColorTokens;
  /** Adds the page margin around the content. Defaults to true. */
  readonly padded?: boolean;
  /** Safe-area edges to respect. Defaults to all. */
  readonly edges?: readonly Edge[];
  readonly testID?: string;
}

/** A full screen: safe area, themed background and optional scrolling. */
export function Screen({
  children,
  scroll = false,
  background = 'surface',
  padded = true,
  edges = ['top', 'right', 'bottom', 'left'],
  testID,
}: ScreenProps) {
  const theme = useTheme();
  const content: ViewStyle = {
    padding: padded ? theme.spacing.pageMargin : 0,
    gap: theme.spacing.lg,
  };
  return (
    <SafeAreaView
      edges={edges}
      style={[styles.fill, { backgroundColor: theme.colors[background] }]}
      testID={testID}
    >
      {scroll ? (
        <ScrollView contentContainerStyle={content} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.fill, content]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
