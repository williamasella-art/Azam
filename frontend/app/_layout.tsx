import { useEffect } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { ActivityIndicator, Platform, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useFonts } from 'expo-font';
import { Ionicons, Feather } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import { ErrorBoundary } from '@/src/components/error-boundary';
import { queryClient } from '@/src/query-client';
import { AppProvider } from '@/src/AppContext';
import { AmbientProvider } from '@/src/ambient';
import { RecitationProvider } from '@/src/recitation';
import { storage } from '@/src/utils/storage';
import { useTheme } from '@/src/theme';
import * as SplashScreen from 'expo-splash-screen';
import { LAUNCH_BG, LaunchCurtain, NATIVE_FADE_MS } from '@/src/components/LaunchCurtain';

// Android's launch screen stays up until LaunchCurtain (below) has drawn its copy of it and then fades
// out over it; the curtain opens onto the finished first screen.
if (Platform.OS !== 'web') {
  void SplashScreen.preventAutoHideAsync().catch(() => {});
  SplashScreen.setOptions({ duration: NATIVE_FADE_MS, fade: true });
}

// expo-notifications is loaded lazily: in Expo Go (SDK 53+, Android) the module throws on evaluation,
// which would otherwise break the whole root layout. Returns null when unavailable.
async function loadNotifications() {
  if (Platform.OS === 'web') return null;
  try { return await import('expo-notifications'); } catch { return null; }
}

export default function RootLayout() {
  // Prewarm vector icon fonts before rendering, including Expo Go Android.
  const [ready, error] = useFonts({
    'PlusJakartaSans-Regular': require('../assets/fonts/PlusJakartaSans-Regular.ttf'), 'PlusJakartaSans-Medium': require('../assets/fonts/PlusJakartaSans-Medium.ttf'),
    'PlusJakartaSans-SemiBold': require('../assets/fonts/PlusJakartaSans-SemiBold.ttf'), 'PlusJakartaSans-Bold': require('../assets/fonts/PlusJakartaSans-Bold.ttf'), 'PlusJakartaSans-ExtraBold': require('../assets/fonts/PlusJakartaSans-ExtraBold.ttf'),
    Amiri: require('../assets/fonts/Amiri.ttf'), ...Ionicons.font, ...Feather.font,
  });
  const { colors } = useTheme();

  // Never leave the launch screen up if the app fails before the curtain is drawn.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const timer = setTimeout(() => SplashScreen.hide(), 6000);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    let tapSub: { remove: () => void } | null = null;
    let cancelled = false;
    const openUrl = (url?: string) => { if (!url) return; Linking.openURL(url.startsWith('http') ? url : Linking.createURL(url)).catch(() => {}); };
    (async () => {
      const Notifications = await loadNotifications();
      if (!Notifications || cancelled) return;
      try {
        // Foreground display behaviour.
        Notifications.setNotificationHandler({
          handleNotification: async () => ({ shouldShowAlert: true, shouldPlaySound: true, shouldSetBadge: false, shouldShowBanner: true, shouldShowList: true }),
        });
        // Android channel so it exists before any push arrives.
        if (Platform.OS === 'android') {
          await Notifications.setNotificationChannelAsync('default', { name: 'Azam', importance: Notifications.AndroidImportance.MAX, sound: 'default' }).catch(() => {});
        }
        // Warm tap — notification tapped while app is open.
        tapSub = Notifications.addNotificationResponseReceivedListener((response) => {
          const data: any = response.notification.request.content.data || {};
          openUrl(response.actionIdentifier === 'rakaat' && data.rakaat ? data.rakaat : data.deeplink || data.action_url);
        });
        // Cold-start tap — app was killed when the notification was tapped.
        const last = await Notifications.getLastNotificationResponseAsync().catch(() => null);
        const data: any = last?.notification.request.content.data || {};
        const coldLink = last?.actionIdentifier === 'rakaat' && data.rakaat ? data.rakaat : data.deeplink || data.action_url;
        if (coldLink) openUrl(coldLink);
        // Weekly nudge for users who denied notifications (never auto-opens without throttle).
        const { status, canAskAgain } = await Notifications.getPermissionsAsync();
        if (status !== 'denied' || canAskAgain) return;
        const lastNudge = await storage.getItem<number>('pushNudgeAt', 0);
        const week = 7 * 24 * 60 * 60 * 1000;
        if (lastNudge && Date.now() - Number(lastNudge) <= week) return;
        await storage.setItem('pushNudgeAt', Date.now());
        Linking.openSettings().catch(() => {});
      } catch { /* notifications are non-blocking */ }
    })();
    return () => { cancelled = true; tapSub?.remove(); };
  }, []);

  // On a phone the launch curtain covers this; keep its colour underneath.
  const app = !ready && !error ? Platform.OS === 'web' ? <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.pageTop }}><ActivityIndicator color={colors.brandPrimary} /></View> : <View style={{ flex: 1, backgroundColor: LAUNCH_BG }} />
    : <GestureHandlerRootView style={{ flex: 1 }}><SafeAreaProvider><ErrorBoundary><QueryClientProvider client={queryClient}>
      <AppProvider><AmbientProvider><RecitationProvider><Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.pageTop } }} /></RecitationProvider></AmbientProvider></AppProvider>
    </QueryClientProvider></ErrorBoundary></SafeAreaProvider></GestureHandlerRootView>;
  // The curtain sits above everything from the first frame, before fonts and data, so Android's
  // launch screen can hand over early and the app builds underneath it.
  return <View style={{ flex: 1 }}>{app}<LaunchCurtain /></View>;
}
