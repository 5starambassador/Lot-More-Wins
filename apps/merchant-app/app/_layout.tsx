import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { AppState, Platform, View } from 'react-native';
import { useFonts } from 'expo-font';
import { AuthGate } from '../components/AuthGate';
import { colors, fonts } from '../theme/tokens';

// Only the four weights the design uses.
const POPPINS = {
  [fonts.regular]: require('@expo-google-fonts/poppins/Poppins_400Regular.ttf'),
  [fonts.medium]: require('@expo-google-fonts/poppins/Poppins_500Medium.ttf'),
  [fonts.semibold]: require('@expo-google-fonts/poppins/Poppins_600SemiBold.ttf'),
  [fonts.bold]: require('@expo-google-fonts/poppins/Poppins_700Bold.ttf'),
};

export default function RootLayout() {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000 } } }));
  const [fontsLoaded, fontError] = useFonts(POPPINS);

  // Refetch stale data when the app returns to the foreground.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const subscription = AppState.addEventListener('change', (state) => focusManager.setFocused(state === 'active'));
    return () => subscription.remove();
  }, []);

  if (!fontsLoaded && !fontError) return <View style={{ flex: 1, backgroundColor: colors.canvas }} />;

  return (
    <View style={{ flex: 1, backgroundColor: colors.canvas }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <StatusBar style="light" />
          <AuthGate />
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.canvas }, animation: 'slide_from_right' }}>
            <Stack.Screen name="index" options={{ animation: 'fade' }} />
            <Stack.Screen name="(auth)" />
            <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
            <Stack.Screen name="my-qr" />
            <Stack.Screen name="invite-merchants" />
            <Stack.Screen name="invite/[code]" options={{ animation: 'none' }} />
            <Stack.Screen name="payouts" />
            <Stack.Screen name="edit-profile" />
            <Stack.Screen name="change-password" />
            <Stack.Screen name="delete-account" />
          </Stack>
        </QueryClientProvider>
      </SafeAreaProvider>
    </View>
  );
}
