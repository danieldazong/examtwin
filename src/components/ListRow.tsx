import { Pressable, View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';

import { Icon, type IconName } from './Icon';
import { Text } from './Text';

interface ListRowBaseProps {
  readonly title: string;
  readonly subtitle?: string;
  /** Icon in a soft square before the text (decorative). */
  readonly icon?: IconName;
  /** A short value on the right (for example "71%" or "23 days"), in tabular figures. */
  readonly trailingValue?: string;
  readonly testID?: string;
}

/** A static row, or a pressable row (a button that shows a chevron unless told otherwise). */
export type ListRowProps = ListRowBaseProps &
  (
    | { readonly onPress?: undefined; readonly chevron?: boolean }
    | { readonly onPress: () => void; readonly chevron?: boolean }
  );

/** One row of a list: optional icon, title and subtitle, optional value and chevron. */
export function ListRow({
  title,
  subtitle,
  icon,
  trailingValue,
  onPress,
  chevron,
  testID,
}: ListRowProps) {
  const theme = useTheme();
  const showChevron = chevron ?? onPress !== undefined;
  const label = [title, subtitle, trailingValue].filter((part) => part !== undefined).join(', ');
  const content = (
    <>
      {icon === undefined ? null : (
        <View
          style={{
            width: 32,
            height: 32,
            borderRadius: theme.radii.sm,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: theme.colors.primaryContainer,
          }}
        >
          <Icon name={icon} size={20} color="primary" />
        </View>
      )}
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="titleMd" color="onSurface">
          {title}
        </Text>
        {subtitle === undefined ? null : (
          <Text variant="bodySm" color="onSurfaceVariant">
            {subtitle}
          </Text>
        )}
      </View>
      {trailingValue === undefined ? null : (
        <Text
          variant="labelLg"
          color="primary"
          tabular
          testID={testID === undefined ? undefined : `${testID}-value`}
        >
          {trailingValue}
        </Text>
      )}
      {showChevron ? <Icon name="chevron-right" size={22} color="onSurfaceVariant" /> : null}
    </>
  );
  const rowStyle = {
    minHeight: theme.layout.minTouchTarget,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: theme.spacing.md,
    paddingVertical: theme.spacing.md,
  };
  if (onPress === undefined) {
    return (
      <View accessible accessibilityLabel={label} style={rowStyle} testID={testID}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [rowStyle, pressed ? { opacity: 0.7 } : null]}
    >
      {content}
    </Pressable>
  );
}
