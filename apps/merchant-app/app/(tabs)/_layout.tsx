import { useEffect } from 'react';
import { Redirect, Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FullScreenLoader } from '../../components/ui';
import { useAuthStore } from '../../store/auth-store';
import { colors, fonts } from '../../theme/tokens';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const TABS: { name: string; title: string; icon: IconName; active: IconName }[] = [
  { name: 'home', title: 'Home', icon: 'home-outline', active: 'home' },
  { name: 'referrals', title: 'Referrals', icon: 'people-outline', active: 'people' },
  { name: 'wallet', title: 'Wallet', icon: 'wallet-outline', active: 'wallet' },
  { name: 'profile', title: 'Profile', icon: 'person-outline', active: 'person' },
];

const TAB_BAR_HEIGHT = 64;

/** Signed-in shell. Without a stored merchant session the user is sent to the welcome page. */
export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const { merchant, isLoading, loadStoredSession } = useAuthStore();

  useEffect(() => {
    if (!merchant) loadStoredSession();
  }, [merchant, loadStoredSession]);

  if (!merchant && isLoading) return <FullScreenLoader />;
  if (!merchant) return <Redirect href="/" />;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.gold,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: {
          backgroundColor: colors.canvasDeep,
          borderTopColor: colors.hairline,
          borderTopWidth: 1,
          paddingTop: 6,
          height: TAB_BAR_HEIGHT + insets.bottom,
          paddingBottom: insets.bottom + 6,
        },
        tabBarLabelStyle: { fontFamily: fonts.medium, fontSize: 11 },
        sceneStyle: { backgroundColor: colors.canvas },
      }}
    >
      {TABS.map((t) => (
        <Tabs.Screen
          key={t.name}
          name={t.name}
          options={{
            title: t.title,
            tabBarIcon: ({ color, focused }) => <Ionicons name={focused ? t.active : t.icon} size={22} color={typeof color === 'string' ? color : undefined} />,
          }}
        />
      ))}
    </Tabs>
  );
}
