import React, { useEffect, useState } from 'react';
import { Image, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useApp } from '@/src/AppContext';
import { readCachedResponse } from '@/src/api';
import { ICON3D } from '@/src/assets';
import { useI18n } from '@/src/i18n';
import { fetchSedekah, SEDEKAH_PATH, type SedekahState } from '@/src/sedekah';
import { makeStyles, useTheme } from '@/src/theme';
import { T, Tap } from './ui';

/** "SEGERA": solid gold pill with dark ink, shown while giving is not open yet. */
export function SoonBadge({ testID = 'sedekah-soon-badge' }: { testID?: string }) {
  const s = useStyles(); const { colors } = useTheme(); const { t } = useI18n();
  return <View style={s.soon} testID={testID}><T size={10} weight="800" color={colors.goldInk} style={s.soonText}>{t('sedekah.soon')}</T></View>;
}

/**
 * Home entry to Sedekah Jumat: a narrow card beside Mode puasa, which keeps the rest of the row (one row to scroll past,
 * not two). It never calls the server (Home stays light): it reads what the Sedekah screen last loaded, and says
 * "Segera" until a load shows real payments are live.
 */
export function SedekahHomeCard() {
  const { user, go } = useApp(); const { t } = useI18n(); const s = useStyles(); const { colors } = useTheme();
  const userId: string | undefined = user?.user_id;
  const { data } = useQuery({ queryKey: ['sedekah', userId], queryFn: fetchSedekah, enabled: false });
  const [stored, setStored] = useState<SedekahState | null>(null);
  useEffect(() => {
    let live = true;
    void readCachedResponse<SedekahState>(SEDEKAH_PATH).then(value => { if (live) setStored(value); });
    return () => { live = false; };
  }, [userId]);
  // "Segera" until real payments are live (a test backend's test donations do not count as open).
  const soon = !(data || stored)?.payments_live;
  return <Tap testID="home-sedekah-button" onPress={() => go('sedekah')} style={s.card} accessibilityLabel={t('sedekah.home.title')}>
    <View style={s.icon}><Image source={ICON3D.heart} style={s.art} accessibilityIgnoresInvertColors /></View>
    <T size={12} weight="700" numberOfLines={1}>{t('sedekah.home.short')}</T>
    {soon && <View style={s.dot} testID="home-sedekah-soon"><T size={8} weight="800" color={colors.goldInk}>{t('sedekah.soon')}</T></View>}
  </Tap>;
}

const useStyles = makeStyles(c => ({
  soon: { alignSelf: 'center', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: c.gold },
  soonText: { letterSpacing: 0.6, lineHeight: 14 },
  // 92 dp wide; when Mode puasa is not in the row (a fast is on), it fills the row alone.
  card: { flexGrow: 1, flexBasis: 92, alignItems: 'center', justifyContent: 'center', gap: 5, paddingVertical: 10, paddingHorizontal: 8, borderRadius: 20, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  icon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.tile, borderWidth: 1, borderColor: c.tileBorder },
  art: { width: 32, height: 32 },
  // Across the card's top edge, at the right.
  dot: { position: 'absolute', top: -8, right: 8, paddingHorizontal: 5, height: 16, borderRadius: 8, justifyContent: 'center', backgroundColor: c.gold },
}));
