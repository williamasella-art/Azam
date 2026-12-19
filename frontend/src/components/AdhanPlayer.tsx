import React, { useEffect, useRef, useState } from 'react';
import { AppState, Image, View } from 'react-native';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { applyAudioMode } from '@/src/audio-mode';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { useApp, useLocalMinute, useModal } from '@/src/AppContext';
import { makeStyles, useTheme } from '@/src/theme';
import { storage } from '@/src/utils/storage';
import { adhanPrayersFor, blocker as nativeBlocker, isNativeBlocker, nativeAdhanPlays } from '@/src/blocker';
import { Badge, Button, Card, T } from './ui';
import { ICON3D } from '@/src/assets';
import { PRAYER_NAMES } from '@/src/checkin-offline';
import { cancelPrayerFollowup } from './PrayerNotifications';
import { translate, useI18n } from '@/src/i18n';
import { adhanGain, adhanVolume, useAdhanVolume } from '@/src/adhan-volume';
import { AdhanVolumeRow } from './AdhanVolume';

export type AdhanPreviewState = 'idle' | 'playing' | 'paused';
const control: { stop: () => void; play: (prayer?: string) => void; pause: () => void; resume: () => void; state: AdhanPreviewState; listeners: Set<(state: AdhanPreviewState) => void> } = { stop: () => {}, play: () => {}, pause: () => {}, resume: () => {}, state: 'idle', listeners: new Set() };
const setControlState = (state: AdhanPreviewState) => { control.state = state; control.listeners.forEach(fn => fn(state)); };
export const stopAdhan = () => control.stop();
export const playAdhanPreview = (prayer?: string) => control.play(prayer);
export const pauseAdhanPreview = () => control.pause();
export const resumeAdhanPreview = () => control.resume();
export function useAdhanPreviewState() { const [state, setState] = useState<AdhanPreviewState>(control.state); useEffect(() => { control.listeners.add(setState); return () => { control.listeners.delete(setState); }; }, []); return state; }
function useAdhanPlaying() { return useAdhanPreviewState() === 'playing'; }

/** Subuh has its own adhan (with "ash-shalatu khairum minan naum"); the other four prayers share the Nabawi adhan. */
const ADHAN_AUDIO = { regular: require('../../assets/audio/adhan.mp3'), Subuh: require('../../assets/audio/adhan_subuh.mp3') };
const adhanAudioFor = (prayer?: string) => prayer === 'Subuh' ? 'Subuh' : 'regular';

/** Mounted once: plays the adhan the minute a prayer time arrives while Azam is open. */
export function AdhanPlayer() {
  const { user, settings, prayers, day, setModal, notify } = useApp(); const modal = useModal(); const localMinute = useLocalMinute();
  const player = useAudioPlayer(ADHAN_AUDIO.regular);
  const loaded = useRef<keyof typeof ADHAN_AUDIO>('regular');
  const status = useAudioPlayerStatus(player);
  const playing = status.playing;
  const didJustFinish = status.didJustFinish;
  const fired = useRef('');
  const modalRef = useRef(modal); useEffect(() => { modalRef.current = modal; });
  // Android plays the adhan itself; while the app is open, show the prayer-time sheet with a mute button (once per adhan).
  const shownNative = useRef('');
  useEffect(() => { void applyAudioMode(); }, []);
  const level = useAdhanVolume();
  // eslint-disable-next-line react-hooks/immutability -- the expo-audio player is a native object
  useEffect(() => { try { player.volume = 0.9 * adhanGain(level); } catch { /* disposed */ } }, [player, level]);
  useEffect(() => {
    if (playing) setControlState('playing');
    else if (didJustFinish) setControlState('idle');
  }, [playing, didJustFinish]);
  // The imperative controls are intentionally shared with the adhan sheet.
  // eslint-disable-next-line react-hooks/immutability
  control.stop = () => { try { player.pause(); player.seekTo(0); } catch { /* disposed */ } setControlState('idle'); };
  // eslint-disable-next-line react-hooks/immutability
  control.play = (prayer?: string) => {
    try {
      const audio = adhanAudioFor(prayer);
      if (loaded.current !== audio) { player.replace(ADHAN_AUDIO[audio]); loaded.current = audio; }
      // eslint-disable-next-line react-hooks/immutability -- the expo-audio player is a native object
      player.seekTo(0); player.volume = 0.9 * adhanGain(adhanVolume()); player.play(); setControlState('playing');
    } catch { /* disposed */ }
  };
  // eslint-disable-next-line react-hooks/immutability
  control.pause = () => { try { player.pause(); setControlState('paused'); } catch { /* disposed */ } };
  // eslint-disable-next-line react-hooks/immutability
  control.resume = () => { try { player.play(); setControlState('playing'); } catch { /* disposed */ } };
  useEffect(() => {
    // Android now plays the adhan itself: stop a fallback copy that may still be playing here.
    if (isNativeBlocker && adhanPrayersFor(settings).length) control.stop();
  }, [settings?.blocker_enabled, settings?.adhan_sound, settings?.notifications]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!user || !settings?.adhan_sound || !prayers.data) return;
    const prayer = prayers.data.prayers.find((p: any) => p.time === localMinute);
    if (!prayer) return;
    const key = `${user.user_id}:${day}:${prayer.name}`;
    if (fired.current === key) return; fired.current = key;
    (async () => {
      const played = await storage.getItem('adhan-played', '');
      if (played === key) return;
      // Android's exact alarm plays this adhan itself (also when the app is closed); this player is the fallback.
      if (nativeAdhanPlays(settings, prayer.name)) {
        shownNative.current = `${day}:${prayer.name}`;
        if (!modalRef.current) setModal({ type: 'adhan', prayer: prayer.name, time: prayer.time, native: true });
        return;
      }
      await storage.setItem('adhan-played', key);
      control.play(prayer.name);
      if (!modal) setModal({ type: 'adhan', prayer: prayer.name, time: prayer.time }); else notify(translate('ui3.adhan.called', { p: translate(`prayer.${prayer.name}` as any) }));
    })();
  }, [user, settings?.adhan_sound, prayers.data, localMinute, day]); // eslint-disable-line react-hooks/exhaustive-deps
  // After the adhan, iqamah and the prayer itself (~20 min): ask once whether it was prayed, never at the adhan.
  const { progress, uzur } = useApp();
  const done: string[] = progress.data?.recent?.[day] || (progress.data?.date === day ? progress.data?.today : null) || [];
  const asked = useRef('');
  // Opening the app while the native adhan plays (e.g. by tapping its notification) shows the same sheet.
  useEffect(() => {
    if (!isNativeBlocker || !user) return;
    const check = async () => {
      const status = await nativeBlocker.getAdhanStatus().catch(() => null);
      if (!status?.active || !status.prayer) return;
      const key = `${day}:${status.prayer}`;
      if (shownNative.current === key || modalRef.current) return;
      shownNative.current = key;
      const time = prayers.data?.prayers.find((p: any) => p.name === status.prayer)?.time;
      setModal({ type: 'adhan', prayer: status.prayer, time, native: true });
    };
    void check();
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void check(); });
    return () => subscription.remove();
  }, [user, prayers.data, day]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!user || !prayers.data || uzur || !/^\d\d:\d\d$/.test(localMinute || '')) return;
    const minutes = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
    const now = minutes(localMinute);
    const due = prayers.data.prayers.find((p: any) => PRAYER_NAMES.includes(p.name) && now === minutes(p.time) + DONE_AFTER_MINUTES);
    if (!due || done.includes(due.name)) return;
    const key = `${user.user_id}:${day}:${due.name}`;
    if (asked.current === key) return; asked.current = key;
    if (modalRef.current) return; // never stack on top of another sheet; the notification still nudges
    void cancelPrayerFollowup(day, due.name);
    setModal({ type: 'prayer-done', prayer: due.name, time: due.time, minutes: DONE_AFTER_MINUTES, title: ' ' });
  }, [user, prayers.data, localMinute, day, uzur]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
/** Minutes after the adhan when a prayer is usually finished (adhan, iqamah, the prayer). */
export const DONE_AFTER_MINUTES = 20;

/**
 * Follows the adhan Android plays itself, so the sheet shows "Matikan suara azan" while it sounds. The alarm can
 * start a moment after the sheet opens, so "not playing" only counts after it played or after a few seconds.
 */
function useNativeAdhanPlaying(enabled: boolean) {
  const [state, setState] = useState<'starting' | 'playing' | 'done'>(enabled ? 'starting' : 'done');
  useEffect(() => {
    if (!enabled) return;
    const opened = Date.now(); let alive = true;
    const poll = async () => {
      const status = await nativeBlocker.getAdhanStatus().catch(() => null);
      if (!alive) return;
      setState(current => status?.active ? 'playing' : current === 'playing' || Date.now() - opened > 6000 ? 'done' : current);
    };
    void poll();
    const timer = setInterval(() => void poll(), 1000);
    return () => { alive = false; clearInterval(timer); };
  }, [enabled]);
  return [state !== 'done', () => setState('done')] as const;
}

/** Prayer-time sheet: the adhan plays by itself (when the user allowed it); the dua after it reads in Latin with its meaning. */
export function AdhanSheet() {
  const { setModal, settings } = useApp(); const modal = useModal(); const s = useStyles(); const { colors } = useTheme(); const { t, lang, prayer } = useI18n();
  const native = !!modal.native;
  const appPlaying = useAdhanPlaying();
  const [nativePlaying, markNativeStopped] = useNativeAdhanPlaying(native);
  const playing = native ? nativePlaying : appPlaying;
  const mute = () => { if (native) { markNativeStopped(); void nativeBlocker.stopAdhan(); } else stopAdhan(); };
  const wave = useSharedValue(0); const float = useSharedValue(0);
  useEffect(() => {
    wave.value = withRepeat(withTiming(1, { duration: 1700, easing: Easing.out(Easing.quad) }), -1, false);
    float.value = withRepeat(withSequence(withTiming(1, { duration: 1500, easing: Easing.inOut(Easing.sin) }), withTiming(0, { duration: 1500, easing: Easing.inOut(Easing.sin) })), -1, false);
  }, [wave, float]);
  const ring = useAnimatedStyle(() => ({ opacity: playing ? (1 - wave.value) * 0.5 : 0, transform: [{ scale: 0.75 + wave.value * 0.6 }] }));
  const art = useAnimatedStyle(() => ({ transform: [{ translateY: -float.value * 6 }] }));
  useEffect(() => () => stopAdhan(), []);
  const icon = (ICON3D as Record<string, number>)[modal.prayer] || ICON3D.mosque;
  return <View style={s.body}>
    <View style={s.artWrap}><Animated.View style={[s.ring, ring]} /><View style={s.halo} /><Animated.View style={art}><Image source={icon} style={s.art} /></Animated.View></View>
    <View style={{ alignItems: 'center', gap: 6 }}>
      <Badge text={playing ? t('ui3.adhan.badgePlaying') : t('ui3.adhan.badgeTime')} icon="volume-high-outline" gold={playing} />
      <T testID="adhan-title" size={30} weight="800" style={{ letterSpacing: -1 }}>{t('ui3.adhan.title', { p: prayer(modal.prayer) })}</T>
      <T size={16} weight="700" color={colors.brandTertiary}>{String(modal.time || '').replace(':', '.')}{settings?.city ? ` · ${settings.city}` : ''}</T>
      <T size={12} muted style={{ textAlign: 'center' }}>{t('ui3.adhan.pause')}</T>
    </View>
    <Card style={s.dua}>
      <T size={10} weight="800" color={colors.onBrandSecondary}>{t('ui3.adhan.duaTitle')}</T>
      {lang === 'ar' ? <T arabic size={20} style={{ textAlign: 'right', lineHeight: 38 }}>{t('ui7.adhan.duaLatin')}</T> : <>
        <T testID="adhan-dua-latin" size={15} weight="700" style={{ lineHeight: 24 }}>{t('ui7.adhan.duaLatin')}</T>
        <View style={s.rule} />
        <T size={10} weight="800" color={colors.onBrandSecondary}>{t('ui7.adhan.meaning').toUpperCase()}</T>
        <T size={13} muted style={{ lineHeight: 20 }}>{t('ui3.adhan.duaMeaning')}</T>
      </>}
    </Card>
    {playing && <AdhanVolumeRow testID="adhan-sheet-volume" />}
    {playing ? <Button testID="adhan-stop-button" title={t('ui4.adhan.mute')} icon="volume-mute-outline" onPress={mute} />
      : <Button testID="adhan-later-button" title={t('ui7.adhan.close')} onPress={() => setModal(null)} />}
  </View>;
}

/** ~20 minutes after the adhan: "Prayed Isha yet?" — the check-in lives here, not on the adhan card. */
export function PrayerDoneSheet() {
  const { setModal, checkin, checking } = useApp(); const modal = useModal(); const s = useStyles(); const { t, prayer } = useI18n();
  const name = prayer(modal.prayer);
  const icon = (ICON3D as Record<string, number>)[modal.prayer] || ICON3D.mosque;
  return <View style={s.body} testID="prayer-done-sheet">
    <View style={[s.artWrap, { height: 120 }]}><View style={s.halo} /><Image source={icon} style={s.art} /></View>
    <View style={{ alignItems: 'center', gap: 8 }}>
      <T size={26} weight="800" style={{ textAlign: 'center', letterSpacing: -0.6 }}>{t('ui7.done.title', { p: name })}</T>
      <T size={13} muted style={{ textAlign: 'center', lineHeight: 19 }}>{t('ui7.done.sub', { p: name, m: modal.minutes || DONE_AFTER_MINUTES })}</T>
    </View>
    <Button testID="prayer-done-yes" title={t('ui7.done.yes')} icon="checkmark-done-outline" loading={checking} onPress={() => void checkin(modal.prayer)} />
    <Button testID="prayer-done-no" title={t('ui7.done.no')} variant="secondary" onPress={() => setModal(null)} />
  </View>;
}
const useStyles = makeStyles(c => ({
  body: { gap: 16, alignItems: 'stretch' },
  artWrap: { width: 160, height: 150, alignSelf: 'center', alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: 130, height: 130, borderRadius: 65, borderWidth: 3, borderColor: c.brandTertiary },
  halo: { position: 'absolute', width: 118, height: 118, borderRadius: 59, backgroundColor: c.brandSecondary },
  art: { width: 112, height: 112 },
  dua: { gap: 8, backgroundColor: c.brandSecondary, borderColor: c.transparent },
  rule: { height: 1, backgroundColor: c.border, marginVertical: 2 },
}));
