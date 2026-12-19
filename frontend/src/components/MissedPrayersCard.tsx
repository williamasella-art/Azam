import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useApp } from '@/src/AppContext';
import { makeStyles, useTheme } from '@/src/theme';
import { Art, Icon, T, Tap } from '@/src/components/ui';
import { useI18n } from '@/src/i18n';
import { storage } from '@/src/utils/storage';
import { missedYesterday } from '@/src/missed-prayers';

/**
 * Beranda: yesterday's prayers that were never logged, so a day left short does not quietly end the streak.
 * Each prayer opens the usual status sheet with Qadha suggested, so the user says how it really went; nothing is
 * logged from here directly. Closing the card hides it for that day.
 */
export function MissedYesterdayCard() {
  const { progress, day, setModal, user } = useApp(); const s = useStyles(); const { colors } = useTheme(); const { t, prayer } = useI18n();
  const key = `missed-card-dismissed:${user?.user_id || 'guest'}`;
  // undefined until read: the card never shows for a moment and then disappears.
  const [dismissed, setDismissed] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void storage.getItem<string>(key, '').then(value => { if (live) setDismissed(value || null); }).catch(() => { if (live) setDismissed(null); });
    return () => { live = false; };
  }, [key]);
  const missed = dismissed === undefined ? null : missedYesterday(progress.data, day, dismissed);
  if (!missed) return null;
  const dismiss = () => { setDismissed(missed.date); void storage.setItem(key, missed.date).catch(() => {}); };
  return <View testID="missed-yesterday-card" style={s.card}>
    <View style={s.head}>
      <View style={s.icon}><Art name="hourglass-outline" size={26} /></View>
      <View style={{ flex: 1, gap: 2 }}>
        <T weight="800" size={14}>{t('ui9.missed.title')}</T>
        <T size={12} muted style={{ lineHeight: 17 }}>{t('ui9.missed.sub')}</T>
      </View>
      <Tap testID="missed-yesterday-dismiss" onPress={dismiss} style={s.close} accessibilityLabel={t('ui9.missed.dismiss')}>
        <Icon name="close" size={16} color={colors.muted} />
      </Tap>
    </View>
    <View style={s.chips}>{missed.prayers.map(name => <Tap key={name} testID={`missed-yesterday-${name.toLowerCase()}`} style={s.chip}
      accessibilityLabel={t('ui9.missed.sheetTitle', { prayer: prayer(name) })}
      onPress={() => setModal({ type: 'checkin', title: t('ui9.missed.sheetTitle', { prayer: prayer(name) }), prayer: name, date: missed.date, suggested: 'qadha' })}>
      <Icon name="add" size={15} color={colors.onActionSoft} />
      <T size={12} weight="800" color={colors.onActionSoft}>{prayer(name)}</T>
    </Tap>)}</View>
  </View>;
}

const useStyles = makeStyles(c => ({
  card: { padding: 14, gap: 12, borderRadius: 20, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  icon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.tile, borderWidth: 1, borderColor: c.tileBorder },
  close: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginTop: -4, marginRight: -4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 34, paddingHorizontal: 12, borderRadius: 17, backgroundColor: c.actionSoft },
}));
