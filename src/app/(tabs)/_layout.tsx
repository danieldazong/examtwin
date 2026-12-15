import { Tabs } from 'expo-router';
import { View } from 'react-native';

import { Icon, type IconName } from '@/components';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

const t = appStrings.tabs;

/** Tab icon from design/home: the active tab's icon sits in a soft yellow pill. */
function TabIcon({ name, focused }: { readonly name: IconName; readonly focused: boolean }) {
  const theme = useTheme();
  return (
    <View
      style={{
        paddingHorizontal: theme.spacing.md,
        paddingVertical: 2,
        borderRadius: theme.radii.full,
        backgroundColor: focused ? theme.colors.accentContainer : 'transparent',
      }}
    >
      <Icon name={name} size={22} color={focused ? 'primary' : 'onSurfaceVariant'} />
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
            tabBarIcon: ({ focused }) => <TabIcon name={tab.icon} focused={focused} />,
          }}
        />
      ))}
    </Tabs>
  );
}
