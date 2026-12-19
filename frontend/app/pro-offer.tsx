import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useApp } from '@/src/AppContext';
import { hasPro } from '@/src/pro';
import { showProOffer } from '@/src/pro-offer';

/** `azam://pro-offer?reason=reels` from the reels bill card when a free user taps "lock the app". */
export default function ProOfferRoute() {
  const router = useRouter();
  const params = useLocalSearchParams<{ reason?: string }>();
  const { user, settings, loading } = useApp();
  const handled = useRef(false);
  useEffect(() => {
    if (handled.current || loading || (user && !settings)) return;
    handled.current = true;
    router.replace('/');
    if (user && !hasPro(settings)) showProOffer('plans', typeof params.reason === 'string' ? params.reason : '');
  }, [loading, params.reason, router, settings, user]);
  return <View style={{ flex: 1 }} />;
}
