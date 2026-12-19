import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useApp } from '@/src/AppContext';
import { PRAYER_NAMES } from '@/src/checkin-offline';
import { hasPro } from '@/src/pro';
import { translate } from '@/src/i18n';

type SearchValue = string | string[] | undefined;
const first = (value: SearchValue) => (Array.isArray(value) ? value[0] || '' : value || '');

/**
 * `azam://rakaat?prayer` from the blocker screen or the adhan notification button.
 * Pro opens the counter straight away; everyone else lands on the Pro page.
 */
export default function RakaatRoute() {
  const router = useRouter();
  const params = useLocalSearchParams<{ prayer?: SearchValue }>();
  const { user, settings, loading, setModal, go } = useApp();
  const handled = useRef(false);
  useEffect(() => {
    if (handled.current || loading || (user && !settings)) return;
    handled.current = true;
    router.replace('/');
    if (!user) return;
    const prayer = first(params.prayer);
    if (!hasPro(settings)) { go('pro'); return; }
    setModal({ type: 'rakaat-preview', title: translate('rakaat.title'), prayer: (PRAYER_NAMES as string[]).includes(prayer) ? prayer : undefined });
  }, [go, loading, params.prayer, router, setModal, settings, user]);
  return <View style={{ flex: 1 }} />;
}
