import React from 'react';
import { Image, View } from 'react-native';
import Slider from '@react-native-community/slider';
import { useApp, useNav } from '@/src/AppContext';
import { AMBIENTS, PRO_AMBIENTS, useAmbient } from '@/src/ambient';
import { useI18n } from '@/src/i18n';
import { makeStyles, useTheme } from '@/src/theme';
import { IMG } from '@/src/assets';
import { Badge, Button, Card, Icon, IconBox, T, Tap, iconArt } from './ui';
import { AnimatedCat } from './AnimatedCat';
import { setQuranGuide } from '@/src/quran-guide';
import { Staged } from '@/src/warm-stage';

/**
 * Ambience mixer card. Rain and cat are free. The Pro sounds (thunder, waves, fire, birds) are tiles:
 * with Pro they toggle and get their own volume row while playing; without Pro they show a gold lock
 * and open the paywall.
 */
export function AmbientCard({ compact = false }: { compact?: boolean }) {
  const { active, volumes, pro, toggle, stop, preview, commit } = useAmbient(); const playing: string[] = active;
  const { go, setModal } = useApp(); const { screen } = useNav(); const s = useStyles(); const { colors } = useTheme(); const { t } = useI18n();
  const openPro = () => { setModal(null); go('pro'); };
  // Read the Qur'an with the calm sounds: they are app-wide, so whatever the user turned on keeps playing.
  const reading = screen === 'quran' || screen === 'reader';
  const readQuran = () => { setQuranGuide('pick'); setModal(null); go('quran'); };
  const percent = (value: number) => `${Math.round(value * 100)}%`;
  const showPro = !compact || pro;
  const mixing = PRO_AMBIENTS.filter(item => playing.includes(item.key));
  return <Card style={s.card} testID="ambient-card"><Staged per={1}>
    {!compact && <View style={s.head}><View style={{ flex: 1, gap: 4 }}><Badge text={t('ui5.ambient.badge')} icon="sparkles-outline" /><T size={17} weight="800">{t('ui5.ambient.title')}</T><T size={11} muted>{t('ui9.ambient.hint')}</T></View>{playing.includes('rain') && !playing.includes('cat') ? <Image source={IMG.rain} style={s.art} /> : <View style={s.catArt}><AnimatedCat size={90} sleepy={!playing.includes('cat')} /></View>}</View>}
    {AMBIENTS.map(item => { const on = playing.includes(item.key); const name = t(item.labelKey); return <View key={item.key} style={[s.row, on && s.rowOn]}>
      <Tap testID={`ambient-${item.key}-toggle`} onPress={() => toggle(item.key)} style={s.toggle} accessibilityState={{ selected: on }}><IconBox name={item.icon} bg={colors.brandSecondary} color={colors.onBrandSecondary} /><View style={{ flex: 1 }}><T weight="700" size={14}>{name}</T><T size={10} muted>{on ? t(playing.length > 1 ? 'ui5.ambient.mixing' : 'ui5.ambient.playing') : t(item.descKey)}</T></View><View style={[s.playPill, on && s.playPillOn]}><Icon name={on ? 'pause' : 'play'} size={16} color={on ? colors.onActionSoft : colors.onAction} /><T size={11} weight="800" color={on ? colors.onActionSoft : colors.onAction}>{t(on ? 'ui9.ambient.pause' : 'ui9.ambient.play')}</T></View></Tap>
      <View style={s.sliderRow}><Icon name="volume-low-outline" size={16} color={colors.muted} />
        <Slider testID={`ambient-${item.key}-slider`} style={s.slider} minimumValue={0} maximumValue={1} step={0.05} value={volumes[item.key]} minimumTrackTintColor={colors.brandPrimary} maximumTrackTintColor={colors.borderStrong} thumbTintColor={colors.brandTertiary} onValueChange={(v: number) => preview(item.key, v)} onSlidingComplete={(v: number) => commit(item.key, v)} accessibilityLabel={t('ui5.ambient.volume', { name })} />
        <Icon name="volume-high-outline" size={16} color={colors.muted} /><T testID={`ambient-${item.key}-volume`} size={11} weight="700" color={on ? colors.onActionSoft : colors.onBrandSecondary} style={s.percent}>{percent(volumes[item.key])}</T></View>
    </View>; })}
    {showPro && <View style={s.proHead}><T size={13} weight="800" style={{ flex: 1 }}>{t('ui5.ambient.proTitle')}</T>{!pro && <Badge gold icon="lock-closed" text={t('ui5.proBadge')} />}</View>}
    {showPro && <View style={s.proRow}>{PRO_AMBIENTS.map(item => {
      const on = playing.includes(item.key); const name = t(item.labelKey);
      return <Tap key={item.key} testID={`ambient-pro-${item.key}`} onPress={() => { if (!toggle(item.key)) openPro(); }} style={[s.proChip, !pro && s.proChipLocked, on && s.proChipOn]}
        accessibilityState={pro ? { selected: on } : undefined} accessibilityLabel={pro ? name : t('ui5.ambient.proLocked', { name })}>
        <View style={s.chipIcons}><Image source={iconArt(item.icon)} style={[s.chipArt, !pro && { opacity: 0.5 }]} />{pro && <View style={[s.chipPlay, on && s.chipPlayOn]}><Icon name={on ? 'pause' : 'play'} size={9} color={on ? colors.goldInk : colors.onAction} /></View>}</View>
        <T size={10} weight="700" numberOfLines={1} color={on ? colors.goldInk : pro ? colors.onActionSoft : colors.muted}>{name}</T>
        {!pro && <View style={s.lock}><Icon name="lock-closed" size={9} color={colors.goldText} /></View>}
      </Tap>;
    })}</View>}
    {mixing.map(item => { const name = t(item.labelKey); return <View key={item.key} style={s.mixRow}>
      <Image source={iconArt(item.icon)} style={s.mixArt} />
      <T size={12} weight="700" numberOfLines={1} style={s.mixLabel}>{name}</T>
      <Slider testID={`ambient-${item.key}-slider`} style={s.slider} minimumValue={0} maximumValue={1} step={0.05} value={volumes[item.key]} minimumTrackTintColor={colors.brandPrimary} maximumTrackTintColor={colors.borderStrong} thumbTintColor={colors.brandTertiary} onValueChange={(v: number) => preview(item.key, v)} onSlidingComplete={(v: number) => commit(item.key, v)} accessibilityLabel={t('ui5.ambient.volume', { name })} />
      <T testID={`ambient-${item.key}-volume`} size={12} weight="700" color={colors.onActionSoft}>{percent(volumes[item.key])}</T>
    </View>; })}
    {playing.length > 0 && <Tap testID="ambient-stop-all" onPress={stop} style={s.stopAll}><Icon name="stop-circle-outline" size={18} color={colors.onActionSoft} /><T size={12} weight="700" color={colors.onActionSoft}>{t('ui5.ambient.stopAll')}</T></Tap>}
    {!compact && !reading && <View style={{ gap: 6 }}>
      {!playing.length && <T size={10} muted style={{ textAlign: 'center' }}>{t('ui10.amb.pickFirst')}</T>}
      <Button testID="ambient-read-quran" title={playing.length ? t('ui10.amb.read') : t('ui10.amb.readOnly')} icon="book-outline" onPress={readQuran} /></View>}
    {!compact && !pro && <T size={10} muted>{t('ui5.ambient.proHint')}</T>}
  </Staged></Card>;
}
const useStyles = makeStyles(c => ({
  card: { gap: 12 }, head: { flexDirection: 'row', alignItems: 'center', gap: 12 }, art: { width: 74, height: 74, borderRadius: 22 }, catArt: { width: 78, height: 78, borderRadius: 24, backgroundColor: c.brandSecondary, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  row: { borderRadius: 18, padding: 10, gap: 4, backgroundColor: c.glass, borderWidth: 1, borderColor: c.border }, rowOn: { borderColor: c.gold, backgroundColor: c.actionSoft },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  playPill: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 36, paddingHorizontal: 12, borderRadius: 18, backgroundColor: c.action },
  playPillOn: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.gold }, percent: { width: 34, textAlign: 'right' },
  chipIcons: { flexDirection: 'row', alignItems: 'center', gap: 4 }, chipArt: { width: 30, height: 30 }, mixArt: { width: 24, height: 24 },
  chipPlay: { width: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: c.action }, chipPlayOn: { backgroundColor: c.surface }, sliderRow: { flexDirection: 'row', alignItems: 'center', gap: 6 }, slider: { flex: 1, height: 36 },
  stopAll: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44, borderRadius: 14, backgroundColor: c.actionSoft },
  proHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  proRow: { flexDirection: 'row', gap: 8 }, proChip: { flex: 1, minHeight: 64, borderRadius: 16, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 4, backgroundColor: c.actionSoft },
  proChipLocked: { backgroundColor: c.surfaceTertiary, opacity: 0.7 }, proChipOn: { backgroundColor: c.gold },
  lock: { position: 'absolute', top: 6, end: 6, width: 16, height: 16, borderRadius: 8, backgroundColor: c.goldSoft, alignItems: 'center', justifyContent: 'center' },
  mixRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 10, borderRadius: 14, backgroundColor: c.actionSoft },
  mixLabel: { width: 84 },
}));
