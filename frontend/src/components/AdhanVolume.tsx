import React from 'react';
import { View } from 'react-native';
import Slider from '@react-native-community/slider';
import { makeStyles, useTheme } from '@/src/theme';
import { useI18n } from '@/src/i18n';
import { MIN_ADHAN_VOLUME, setAdhanVolume, useAdhanVolume } from '@/src/adhan-volume';
import { Icon, T } from './ui';

/** "Volume azan" slider: heard at once on an adhan (or its test) already sounding, kept when let go. */
export function AdhanVolumeRow({ testID, hint = false }: { testID: string; hint?: boolean }) {
  const level = useAdhanVolume(); const { colors } = useTheme(); const s = useStyles(); const { t } = useI18n();
  return <View style={s.wrap} testID={testID}>
    <View style={s.head}>
      <T size={12} weight="700">{t('ui9.adhanVol.title')}</T>
      <T testID={`${testID}-value`} size={11} weight="700" color={colors.onActionSoft} style={s.value}>{Math.round(level * 100)}%</T>
    </View>
    <View style={s.row}>
      <Icon name="volume-low-outline" size={16} color={colors.muted} />
      <Slider testID={`${testID}-slider`} style={s.slider} minimumValue={MIN_ADHAN_VOLUME} maximumValue={1} step={0.05} value={level}
        minimumTrackTintColor={colors.actionDeep} maximumTrackTintColor={colors.borderStrong} thumbTintColor={colors.action}
        onValueChange={(v: number) => setAdhanVolume(v, false)} onSlidingComplete={(v: number) => setAdhanVolume(v)} accessibilityLabel={t('ui9.adhanVol.title')} />
      <Icon name="volume-high-outline" size={16} color={colors.muted} />
    </View>
    {hint && <T size={10} muted style={{ lineHeight: 15 }}>{t('ui9.adhanVol.hint')}</T>}
  </View>;
}

const useStyles = makeStyles(c => ({
  wrap: { gap: 2 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  value: { backgroundColor: c.actionSoft, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 1, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  slider: { flex: 1, height: 36 },
}));
