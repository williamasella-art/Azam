import React from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp, useModal } from '@/src/AppContext';
import { makeStyles, useTheme } from '@/src/theme';
import { T, Tap } from './ui';
import { PrayerLock, SocialFeedMock } from './SocialDemo';
import { isNativeBlocker } from '@/src/blocker';
import { useI18n } from '@/src/i18n';

/** The prayer-time pause screen (in-app demo, or the native blocker's preview). Alarms ring in AlarmRing. */
export function DemoOverlay() {
  const { setModal, notify, settings, daily, snooze, checkin, day, prayers } = useApp(); const modal = useModal(); const s = useStyles(); const { colors } = useTheme(); const insets = useSafeAreaInsets(); const { t } = useI18n();
  const lockTime = (prayers.data?.prayers || []).find((p: any) => p.name === (modal.prayer || 'Magrib'))?.time;
  const close = () => setModal(null);
  const nativeBlocker = isNativeBlocker && !!modal.nativeBlocker;
  const nativePreview = nativeBlocker && !!modal.preview;
  const done = async () => {
    if (nativeBlocker && !nativePreview) { await checkin(modal.prayer || 'Magrib', modal.date || day); notify(t('ui3.demo.unblocked')); return; }
    close();
    notify(t('ui3.demo.pauseDone'));
  };
  if (nativeBlocker) return <View style={{ flex: 1, backgroundColor: colors.paper }}>
    <View style={{ flex: 1, paddingTop: insets.top }}><SocialFeedMock /></View>
    <PrayerLock prayer={modal.prayer || 'Magrib'} time={lockTime} minutes={settings.reminder_minutes ?? 10} onDone={done} pro={modal.pro} verse={daily.data}
      footer={<T size={10} color={colors.muted} style={s.center}>{nativePreview ? t('ui3.demo.nativePreview') : t('ui3.demo.nativeActive')}</T>} />
    <View style={{ height: insets.bottom, backgroundColor: colors.heroShade }} />
  </View>;
  return <View style={{ flex: 1, backgroundColor: colors.paper }}>
    <View style={{ flex: 1, paddingTop: insets.top }}><SocialFeedMock /></View>
    <PrayerLock prayer={modal.prayer || 'Magrib'} time={lockTime} minutes={settings.reminder_minutes ?? 10} onDone={done} onSnooze={snooze} pro={modal.pro} verse={daily.data}
      footer={<View style={{ gap: 6, alignItems: 'center' }}><Tap testID="demo-close-button" onPress={close} style={{ minHeight: 40, justifyContent: 'center' }}><T size={12} weight="700" color={colors.heroMuted}>{t('ui3.demo.emergencySkip')}</T></Tap><T size={10} color={colors.muted} style={s.center}>{t('ui3.demo.inAppDemo')}</T></View>} />
    <View style={{ height: insets.bottom, backgroundColor: colors.heroShade }} />
  </View>;
}
const useStyles = makeStyles(() => ({
  center: { textAlign: 'center' },
}));
