import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useApp, useModal } from '@/src/AppContext';
import type { Alarm } from '@/src/alarms';

type SearchValue = string | string[] | undefined;
const first = (value: SearchValue) => (Array.isArray(value) ? value[0] || '' : value || '');
const pad = (n: number) => String(n).padStart(2, '0');

/**
 * `azam://alarm-ring?id&label&phrase&tone&snooze` from the ringing alarm's notification (and its
 * full-screen intent on the lock screen). Opens the alarm screen for that alarm; the sound keeps playing
 * from the native service until the chosen dhikr is said there.
 */
export default function AlarmRingRoute() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: SearchValue; label?: SearchValue; phrase?: SearchValue; tone?: SearchValue; snooze?: SearchValue }>();
  const { user, loading, alarms, setModal } = useApp(); const modal = useModal();
  const handled = useRef(false);
  useEffect(() => {
    if (handled.current || loading || (user && alarms.isLoading)) return;
    handled.current = true;
    router.replace('/');
    if (!user) return;
    const id = first(params.id);
    const baseId = id.split(':snooze:')[0];
    const saved = (alarms.data as Alarm[] | undefined)?.find(alarm => alarm.id === baseId);
    if (modal?.type === 'alarm' && !modal.preview && modal.alarm?.id === (saved?.id || id)) return;
    const now = new Date();
    const alarm: Alarm = saved || {
      // Subuh Mode alarms (and anything not in the list) ring from what the notification carried.
      id: id || `ring_${now.getTime()}`, label: first(params.label) || 'Alarm dzikir', phrase: first(params.phrase) || 'Alhamdulillah',
      time: `${pad(now.getHours())}:${pad(now.getMinutes())}`, repeat: 'daily', date: null, weekdays: [], enabled: true,
      snooze_minutes: Number(first(params.snooze)) || 5, tone: first(params.tone) || undefined,
    };
    setModal({ type: 'alarm', alarm, loose: !saved });
  }, [alarms.data, alarms.isLoading, loading, modal, params.id, params.label, params.phrase, params.snooze, params.tone, router, setModal, user]);
  return <View style={{ flex: 1 }} />;
}
