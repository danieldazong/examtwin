import { Tabs } from 'expo-router';
import { View } from 'react-native';

import { Icon, type IconName } from '@/components';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

const t = appStrings.tabs;

const TAB_ICON_SIZE = 22;
/** design/home: py-gutter-xs (4 pt) above and below the icon (PROMPT 014). */
const PILL_PADDING_VERTICAL = 4;

/**
 * The pill's fixed size. React Navigation draws each tab icon inside a small fixed box (31x28 on
 * iOS, 24x24 on Android). A pill wider than that box was squeezed to the box's width, leaving the
 * glyph almost no room, so only a sliver of each icon was drawn (PROMPT 010.1). The pill therefore
 * has an explicit size, and the tab's icon box is set to the same size with tabBarIconStyle.
 */
function pillSize(paddingHorizontal: number) {
  return {
    width: TAB_ICON_SIZE + paddingHorizontal * 2,
    height: TAB_ICON_SIZE + PILL_PADDING_VERTICAL * 2,
  };
}

/** Tab icon from design/home: the active tab's icon sits in a soft yellow pill. */
function TabIcon({
  name,
  tab,
  focused,
}: {
  readonly name: IconName;
  readonly tab: string;
  readonly focused: boolean;
}) {
  const theme = useTheme();
  return (
    <View
      testID={`tab-icon-pill-${tab}-${focused ? 'focused' : 'unfocused'}`}
      style={{
        ...pillSize(theme.spacing.md),
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: theme.radii.full,
        backgroundColor: focused ? theme.colors.accentContainer : 'transparent',
      }}
    >
      <Icon
        name={name}
        size={TAB_ICON_SIZE}
        color={focused ? 'primary' : 'onSurfaceVariant'}
        testID={`tab-icon-${tab}-${focused ? 'focused' : 'unfocused'}`}
      />
    </View>
  );
}

const TABS: readonly { readonly name: string; readonly title: string; readonly icon: IconName }[] =
  [
    { name: 'home', title: t.home, icon: 'home' },
    { name: 'exams', title: t.exams, icon: 'exams' },
    { name: 'practice', title: t.practice, icon: 'practice' },
    { name: 'flashcards', title: t.flashcards, icon: 'flashcards' },
    { name: 'progress', title: t.progress, icon: 'progress' },
  ];

/** The five bottom tabs (design/home): Home, Exams, Practice, Flashcards, Progress. */
export default function TabsLayout() {
  const theme = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.colors.primary,
        tabBarInactiveTintColor: theme.colors.onSurfaceVariant,
        tabBarStyle: {
          backgroundColor: theme.colors.surfaceCard,
          borderTopColor: theme.colors.outline,
        },
        tabBarLabelStyle: theme.typography.labelSm,
        tabBarIconStyle: pillSize(theme.spacing.md),
        tabBarAllowFontScaling: true,
      }}
    >
      {TABS.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: tab.title,
            tabBarAccessibilityLabel: tab.title,
            tabBarButtonTestID: `tab-button-${tab.name}`,
            tabBarIcon: ({ focused }) => (
              <TabIcon name={tab.icon} tab={tab.name} focused={focused} />
            ),
          }}
        />
      ))}
    </Tabs>
  );
}
