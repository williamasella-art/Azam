import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useApp } from '@/src/AppContext';
import { PRAYER_NAMES } from '@/src/checkin-offline';

type SearchValue = string | string[] | undefined;
const first = (value: SearchValue) => (Array.isArray(value) ? value[0] || '' : value || '');

/**
 * `azam://reminder?date&prayer` from the pre-adhan or adhan notification (and the native
 * reminder card). Opens the full-screen reminder over the home screen.
 */
export default function ReminderRoute() {
  const router = useRouter();
  const params = useLocalSearchParams<{ date?: SearchValue; prayer?: SearchValue }>();
  const { user, settings, loading, setModal } = useApp();
  const handled = useRef(false);
  useEffect(() => {
    if (handled.current || loading || (user && !settings)) return;
    handled.current = true;
    router.replace('/');
    const date = first(params.date); const prayer = first(params.prayer);
    if (user && /^\d{4}-\d{2}-\d{2}$/.test(date) && (PRAYER_NAMES as string[]).includes(prayer)) setModal({ type: 'prayer-reminder', date, prayer });
  }, [loading, params.date, params.prayer, router, setModal, settings, user]);
  return <View style={{ flex: 1 }} />;
}
