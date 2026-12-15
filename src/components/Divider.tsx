import { View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';

/** A 1 pt hairline in the outline colour. Decorative: hidden from screen readers. */
export function Divider({ testID }: { readonly testID?: string }) {
  const theme = useTheme();
  return (
    <View
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ height: 1, alignSelf: 'stretch', backgroundColor: theme.colors.outline }}
    />
  );
}
