import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useApp } from '@/src/AppContext';

/**
 * `azam://today` from the "Prayed X yet?" follow-up and the evening recap of unlogged prayers:
 * opens Beranda, where today's prayers are logged (and yesterday's card asks about the day before).
 */
export default function TodayRoute() {
  const router = useRouter();
  const { user, settings, loading, go } = useApp();
  const handled = useRef(false);
  useEffect(() => {
    if (handled.current || loading || (user && !settings)) return;
    handled.current = true;
    router.replace('/');
    if (user) go('home');
  }, [go, loading, router, settings, user]);
  return <View style={{ flex: 1 }} />;
}
