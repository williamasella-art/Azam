import React from 'react';
import { ImageBackground, View } from 'react-native';
import { useApp, useModal } from '@/src/AppContext';
import { makeStyles, useTheme } from '@/src/theme';
import { Button, Icon, IconBox, T, Tap } from '@/src/components/ui';
import { useI18n } from '@/src/i18n';
import { IMG } from '@/src/assets';
import { STATUS_ICON } from '@/src/prayer-status';
import { statusTone } from '@/src/components/PrayerStatusSheets';
import type { PrayerStatus } from '@/src/checkin-offline';

// Words on the card picture stay white with a dark shadow in every theme, like the share card itself (ShareComposer).
const INK = '#FFFFFF';

/**
 * After a prayer is logged: one calm confirmation, with the share card offered up front. The card is the
 * feature people miss when it is a plain second button, so it shows a small preview of the real story card
 * (the same picture, the prayer's name) and the main button. The editor (templates, tone, photo) opens only
 * when asked, and a mis-tap is one button from a fix.
 */
export function CheckinDoneSheet() {
  const { setModal } = useApp(); const modal = useModal(); const s = useStyles(); const { colors } = useTheme(); const { t, prayer } = useI18n();
  const status: PrayerStatus = modal.status || 'ontime';
  const tone = statusTone(status, colors);
  const name = prayer(modal.prayer);
  const share = () => setModal({ type: 'success', prayer: modal.prayer, status });
  return <View style={s.body} testID="checkin-done">
    <View style={s.row}>
      <IconBox name={STATUS_ICON[status]} size={56} icon={28} bg={tone.bg} color={tone.fg} />
      <View style={{ flex: 1, gap: 2 }}>
        <T size={18} weight="800">{t('ui4.done.logged', { prayer: name })}</T>
        <T size={13} muted>{t('ui4.done.note', { status: t(`status.${status}` as any) })}</T>
      </View>
    </View>
    <View style={s.shareCard} testID="checkin-done-share-card">
      <Tap testID="checkin-done-share-preview" onPress={share} style={s.shareTop} accessibilityLabel={t('ui4.done.shareTitle', { prayer: name })}>
        <ImageBackground source={IMG.shareCalm} style={s.thumb} imageStyle={s.thumbImage} resizeMode="cover">
          <View style={s.thumbShade} />
          <Icon name="checkmark-circle" size={18} color={INK} />
          <T size={11} weight="800" color={INK} style={s.thumbText} numberOfLines={1}>{name}</T>
        </ImageBackground>
        <View style={{ flex: 1, gap: 4 }}>
          <T size={16} weight="800">{t('ui4.done.shareTitle', { prayer: name })}</T>
          <T size={12} muted>{t('ui4.done.shareSub')}</T>
        </View>
      </Tap>
      <Button testID="checkin-done-share" title={t('ui4.done.share')} icon="share-social" onPress={share} />
    </View>
    <Button testID="checkin-done-close" title={t('ui9.rk.done')} icon="checkmark" variant="secondary" onPress={() => setModal(null)} />
    <Button testID="checkin-done-change" title={t('ui4.done.change')} icon="create-outline" variant="paper"
      onPress={() => setModal({ type: 'checkin', title: t('checkin.title', { prayer: name }), prayer: modal.prayer, date: modal.date, done: true, current: { status } })} />
  </View>;
}

const useStyles = makeStyles(c => ({
  body: { gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 18, backgroundColor: c.paper, borderWidth: 1, borderColor: c.paperBorder },
  shareCard: { gap: 12, padding: 14, borderRadius: 20, backgroundColor: c.paper, borderWidth: 2, borderColor: c.gold },
  shareTop: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  thumb: { width: 62, height: 110, borderRadius: 12, overflow: 'hidden', justifyContent: 'flex-end', alignItems: 'center', paddingBottom: 9, gap: 3 },
  thumbImage: { borderRadius: 12 },
  thumbShade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 52, backgroundColor: 'rgba(3,14,28,0.55)' },
  thumbText: { textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 3, textShadowOffset: { width: 0, height: 1 }, paddingHorizontal: 4 },
}));
