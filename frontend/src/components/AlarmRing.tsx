import React, { useCallback, useEffect, useRef, useState } from 'react';
import { PermissionsAndroid, Platform, Pressable, View } from 'react-native';
import { useAudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useApp, useModal } from '@/src/AppContext';
import { makeStyles, useTheme } from '@/src/theme';
import { Alarm, dismissAlarmNotifications, scheduleSnooze, showTime } from '@/src/alarms';
import { isNativeBlockerModuleAvailable, stopNativeDzikirAlarm } from '@/src/blocker';
import { FALLBACK_ALARM_SOURCE, alarmTone } from '@/src/alarm-tones';
import { DZIKIR_ARABIC, matchDzikir, speechLanguage } from '@/src/dzikir-match';
import { duckDzikirAlarm, listenSpeech, phoneAlarmSoundsAvailable, previewAlarmSound, ringDzikirAlarm, setAlarmPreviewVolume, setAlarmWindow, speechAvailable, stopAlarmPreview, type SpeechEvent } from '@/modules/azam-blocker/src';
import { isSubuhModeAlarm } from '@/src/subuh-mode';
import { useI18n } from '@/src/i18n';
import { Button, Icon, T, Tap } from './ui';
import { HoldButton } from './SocialDemo';

// The ringing screen keeps the launch screen's deep navy in both themes: calm at 4 a.m., clear on the lock screen.
const NAVY = ['#0C2D50', '#08223B'] as const;
const INK = '#EEF3F8'; const MUTED = '#B9CCE0'; const GOLD = '#EBCB86';
/** Longest single hold: the music comes back so holding the button can never silence the alarm. */
const MAX_LISTEN_MS = 10000;
/** Failed tries before "hold 10 seconds" appears for someone who cannot speak right now. */
const FALLBACK_AFTER = 5;
type Phase = 'idle' | 'listening' | 'checking' | 'done';
type Session = { stop: () => void; cancel: () => void };

/**
 * The dzikir alarm while it rings (or its "Try" preview). The chosen sound loops until the user holds the
 * microphone and says the chosen dhikr; the phone's speech service turns the voice into text and the alarm
 * stops only when that text matches. There is no close button and Back does nothing while it rings.
 */
export function AlarmRing() {
  const { user, setModal, notify, settings, saveAlarm, day } = useApp(); const modal = useModal();
  const s = useStyles(); const { colors } = useTheme(); const insets = useSafeAreaInsets(); const { t, lang, prayer } = useI18n();
  const real: Alarm | undefined = modal.alarm; const preview = !!modal.preview;
  const phrase: string = real?.phrase || settings?.alarm_phrase || 'Alhamdulillah';
  const arabic = DZIKIR_ARABIC[phrase];
  const tone = alarmTone(real?.tone);
  const nativeRing = Platform.OS === 'android' && isNativeBlockerModuleAvailable() && !!real && !preview;
  // "Try" on Android plays the phone's alarm sound in the app; the real alarm rings through the native service.
  const [nativePreview] = useState(() => preview && Platform.OS === 'android' && phoneAlarmSoundsAvailable());
  const [useJs, setUseJs] = useState(!nativeRing && !nativePreview);
  const source = useJs ? (real?.custom_audio_uri ? { uri: real.custom_audio_uri } : FALLBACK_ALARM_SOURCE) : null;
  const player = useAudioPlayer(source);
  const baseVolume = preview ? 0.55 : 1;
  const [phase, setPhase] = useState<Phase>('idle');
  const [message, setMessage] = useState('');
  const [fails, setFails] = useState(0);
  const [blocked, setBlocked] = useState(() => !speechAvailable());
  const level = useSharedValue(0);
  const holding = useRef(false); const expired = useRef(false); const finished = useRef(false); const lastHeard = useRef('');
  const session = useRef<Session | null>(null);
  const listenTimer = useRef<ReturnType<typeof setTimeout> | null>(null); const finalTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Ring through the native service (alarm volume, keeps going if Azam is left); fall back to an in-app player.
  useEffect(() => {
    if (!nativeRing || !real) return undefined;
    let active = true;
    setAlarmWindow(true);
    void ringDzikirAlarm(real.id, real.label, phrase, real.custom_audio_uri || '', tone, (real.snooze_minutes || 5) * 60).then(ok => { if (active && !ok) setUseJs(true); });
    return () => { active = false; setAlarmWindow(false); if (!finished.current) duckDzikirAlarm(false); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once: the screen is keyed by its alarm
  useEffect(() => {
    if (!nativePreview) return undefined;
    previewAlarmSound(real?.custom_audio_uri || tone, baseVolume, true);
    return () => stopAlarmPreview();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once: the screen is keyed by its alarm
  useEffect(() => {
    if (!useJs) return undefined;
    // eslint-disable-next-line react-hooks/immutability -- the expo-audio player is a native object
    try { player.loop = true; player.volume = baseVolume; player.play(); } catch { /* no sound on this platform */ }
    return () => { try { player.pause(); } catch { /* player already released */ } };
  }, [useJs, player, baseVolume]);

  // Handlers reach the in-app player through a ref: it is a native object, not render state.
  const audio = useRef<typeof player | null>(null);
  useEffect(() => { audio.current = useJs ? player : null; }, [useJs, player]);
  const pauseAudio = () => { if (nativePreview) stopAlarmPreview(); try { audio.current?.pause(); } catch { /* released */ } };
  const duck = useCallback((on: boolean) => {
    if (nativePreview) { setAlarmPreviewVolume(on ? 0.03 : baseVolume); return; }
    if (!useJs) { duckDzikirAlarm(on); return; }
    const current = audio.current; if (!current) return;
    try { current.volume = on ? 0.05 : baseVolume; if (!on && !current.playing) current.play(); } catch { /* released */ }
  }, [useJs, nativePreview, baseVolume]);

  const clearTimers = () => {
    if (listenTimer.current) clearTimeout(listenTimer.current);
    if (finalTimer.current) clearTimeout(finalTimer.current);
    listenTimer.current = null; finalTimer.current = null;
  };
  const endSession = () => { session.current?.cancel(); session.current = null; };
  const fail = (text: string) => {
    clearTimers(); endSession();
    setPhase('idle'); setMessage(text); setFails(n => n + 1);
    level.set(withTiming(0, { duration: 200 }));
    duck(false);
  };

  const turnOff = async () => {
    if (finished.current) return;
    finished.current = true; holding.current = false;
    clearTimers(); endSession();
    level.set(withTiming(0, { duration: 200 }));
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setPhase('done'); setMessage('');
    pauseAudio();
    if (real && !preview) {
      if (nativeRing) void stopNativeDzikirAlarm();
      void dismissAlarmNotifications();
      setAlarmWindow(false);
      if (!modal.loose && real.repeat === 'once' && real.enabled && !isSubuhModeAlarm(real.id)) void saveAlarm({ ...real, enabled: false }, real.id).catch(() => {});
    }
    setTimeout(() => {
      setModal(null);
      // Subuh Mode: waking up is only half the job. Go straight to logging Subuh.
      if (real && !preview && isSubuhModeAlarm(real.id)) {
        const date = real.date || day;
        setTimeout(() => setModal({ type: 'checkin', title: t('checkin.title', { prayer: prayer('Subuh') }), prayer: 'Subuh', date, suggested: 'ontime' }), 350);
        return;
      }
      notify(preview ? t('ui10.ring.tryDone') : t('ui3.demo.startDay'));
    }, 1100);
  };

  // Speech events arrive from native code: they always reach the latest render's handlers.
  const listenOnce = () => {
    endSession();
    const handle = listenSpeech(speechLanguage(lang), phrase, event => handlers.current.onEvent(event));
    if (!handle) { setBlocked(true); fail(t('ui10.ring.unavailable')); return; }
    session.current = handle;
  };
  const afterTry = () => {
    endSession();
    if (holding.current && !expired.current) { listenOnce(); return; }
    fail(expired.current ? t('ui10.ring.tooLong') : lastHeard.current ? `${t('ui10.ring.heard', { text: lastHeard.current })}\n${t('ui10.ring.notYet')}` : t('ui10.ring.silence'));
  };
  const evaluate = (texts: string[], final: boolean) => {
    const result = matchDzikir(phrase, texts);
    if (result.ok) { void turnOff(); return; }
    if (result.heard) { lastHeard.current = result.heard; setMessage(t('ui10.ring.heard', { text: result.heard })); }
    if (final) afterTry();
  };
  const onError = (code: string) => {
    if (code === 'silence' || code === 'no-match') { afterTry(); return; }
    holding.current = false;
    if (code === 'permission') { setFails(n => Math.max(n + 1, FALLBACK_AFTER)); fail(t('ui10.ring.micDenied')); return; }
    if (code === 'network') { fail(t('ui10.ring.network')); return; }
    if (code === 'unavailable' || code === 'start') { setBlocked(true); fail(t('ui10.ring.unavailable')); return; }
    fail(t('ui10.ring.notYet'));
  };
  const onEvent = (event: SpeechEvent) => {
    if (finished.current) return;
    if (event.type === 'level') level.set(withTiming(event.level, { duration: 120 }));
    else if (event.type === 'partial') evaluate(event.texts, false);
    else if (event.type === 'final') evaluate(event.texts, true);
    else if (event.type === 'error') onError(event.code);
  };
  const handlers = useRef({ onEvent });
  useEffect(() => { handlers.current = { onEvent }; });
  useEffect(() => () => { clearTimers(); session.current?.cancel(); }, []);

  const press = async () => {
    if (finished.current || holding.current) return;
    holding.current = true; expired.current = false; lastHeard.current = '';
    if (Platform.OS === 'android') {
      const allowed = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO).catch(() => false);
      if (!allowed) {
        // Android's own dialog: the user taps Allow themselves, then holds again.
        holding.current = false;
        const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO).catch(() => 'denied');
        if (result === PermissionsAndroid.RESULTS.GRANTED) setMessage(t('ui10.ring.micReady'));
        else { setFails(n => Math.max(n + 1, FALLBACK_AFTER)); setMessage(t('ui10.ring.micDenied')); }
        return;
      }
    }
    if (!holding.current || finished.current) return;
    setPhase('listening'); setMessage(t('ui10.ring.listening'));
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    duck(true);
    listenOnce();
    listenTimer.current = setTimeout(() => { expired.current = true; if (holding.current) session.current?.stop(); }, MAX_LISTEN_MS);
  };
  const release = () => {
    if (!holding.current) return;
    holding.current = false;
    if (finished.current) return;
    if (!session.current) { duck(false); setPhase('idle'); return; }
    setPhase('checking');
    session.current.stop();
    // The final guess normally lands within a second; never leave the music quiet if it does not.
    finalTimer.current = setTimeout(() => { if (!finished.current) afterTry(); }, 3000);
  };

  const snooze = async () => {
    if (!real || finished.current) return;
    finished.current = true; holding.current = false; clearTimers(); endSession();
    const expiry = settings?.pro_entitlement?.expires_at ? Date.parse(settings.pro_entitlement.expires_at) : 0;
    const ok = user?.user_id ? await scheduleSnooze(user.user_id, real, expiry).catch(() => false) : false;
    if (!ok) { finished.current = false; duck(false); setPhase('idle'); notify(t('ui3.demo.snoozeNeedsPro')); return; }
    if (nativeRing) void stopNativeDzikirAlarm();
    pauseAudio();
    void dismissAlarmNotifications(); setAlarmWindow(false);
    setModal(null); notify(t('ui3.demo.snoozed', { n: real.snooze_minutes }));
  };
  const closePreview = () => { finished.current = true; clearTimers(); endSession(); setModal(null); };

  const ringStyle = useAnimatedStyle(() => ({ transform: [{ scale: 1 + level.get() * 0.32 }], opacity: 0.22 + level.get() * 0.5 }));
  const listening = phase === 'listening' || phase === 'checking';
  const done = phase === 'done';
  const showFallback = !done && (blocked || fails >= FALLBACK_AFTER);
  const time = real?.time || settings?.alarm_time || '04:30';
  return <LinearGradient testID="alarm-ring" colors={NAVY} style={[s.root, { paddingTop: insets.top + 14, paddingBottom: insets.bottom + 18 }]}>
    <View style={s.top}>
      <View style={s.pill}><Icon name={preview ? 'sparkles-outline' : 'alarm-outline'} size={13} color={GOLD} /><T size={11} weight="800" color={GOLD} style={s.caps}>{preview ? t('ui10.ring.try') : t('ui10.ring.badge')}</T></View>
      {preview && <Tap testID="alarm-ring-close" style={s.close} onPress={closePreview} accessibilityLabel={t('common.close')}><Icon name="close" size={22} color={colors.onActionSoft} /></Tap>}
    </View>
    <View style={s.middle}>
      <T testID="alarm-ring-time" size={72} weight="800" color={INK} style={s.time}>{showTime(time)}</T>
      <T size={15} weight="700" color={MUTED} numberOfLines={1}>{real?.label || t('ui1.form.defaultLabel')}</T>
      <View style={s.card}>
        <T size={11} weight="800" color={GOLD} style={s.caps}>{t('ui10.ring.say')}</T>
        <T testID="alarm-ring-phrase" size={26} weight="800" color={INK} style={s.center}>{phrase}</T>
        {!!arabic && <T arabic size={30} color={GOLD} style={s.arabic}>{arabic}</T>}
      </View>
      <T testID="alarm-ring-message" size={13} color={done ? INK : MUTED} weight={done ? '700' : '400'} style={[s.center, s.message]} numberOfLines={4}>{done ? t(preview ? 'ui10.ring.tryDone' : 'ui10.ring.done') : message || t('ui10.ring.holdHint')}</T>
    </View>
    <View style={s.bottom}>
      <View style={s.micWrap}>
        <Animated.View pointerEvents="none" style={[s.micRing, ringStyle]} />
        <Pressable testID="alarm-ring-mic" accessibilityRole="button" accessibilityLabel={t('ui10.ring.hold')} disabled={done}
          onPressIn={() => { void press(); }} onPressOut={release} style={s.micPress}>
          <LinearGradient colors={done ? [colors.success, colors.success] : [colors.action, colors.actionDeep]} style={s.mic}>
            <Icon name={done ? 'checkmark' : listening ? 'mic' : 'mic-outline'} size={46} color={done ? colors.onSuccess : colors.onAction} />
          </LinearGradient>
        </Pressable>
      </View>
      <T size={14} weight="800" color={INK} style={s.center}>{done ? ' ' : listening ? t('ui10.ring.speakNow') : t('ui10.ring.hold')}</T>
      {showFallback && <HoldButton testID="alarm-ring-fallback" done={() => { void turnOff(); }} duration={10000} label={t('ui10.ring.fallback')} hint={t('ui10.ring.fallbackHint')} holdingHint={t('ui10.ring.fallbackHolding')} />}
      {real && !preview && !done && <Button testID="alarm-snooze-button" title={t('ui3.demo.snoozeButton', { n: real.snooze_minutes })} icon="moon-outline" variant="secondary" size="sm" onPress={snooze} style={s.snooze} />}
      <T size={10} color={MUTED} style={s.center}>{t('ui10.ring.private')}</T>
    </View>
  </LinearGradient>;
}

const useStyles = makeStyles(c => ({
  root: { flex: 1, paddingHorizontal: 22 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: '#163D66' },
  caps: { letterSpacing: 1.2, textTransform: 'uppercase' },
  close: { height: 44, width: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 15, backgroundColor: c.actionSoft },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6 },
  time: { letterSpacing: -3, lineHeight: 84 },
  card: { alignSelf: 'stretch', alignItems: 'center', gap: 8, marginTop: 18, paddingHorizontal: 18, paddingVertical: 20, borderRadius: 26, backgroundColor: '#123A63', borderWidth: 1, borderColor: 'rgba(160,200,240,0.18)' },
  arabic: { textAlign: 'center', lineHeight: 52, writingDirection: 'rtl' },
  center: { textAlign: 'center' },
  message: { minHeight: 54, marginTop: 10, paddingHorizontal: 8 },
  bottom: { alignItems: 'center', gap: 12 },
  micWrap: { width: 168, height: 168, alignItems: 'center', justifyContent: 'center' },
  micRing: { position: 'absolute', width: 168, height: 168, borderRadius: 84, backgroundColor: c.action },
  micPress: { borderRadius: 66 },
  mic: { width: 132, height: 132, borderRadius: 66, alignItems: 'center', justifyContent: 'center' },
  snooze: { alignSelf: 'stretch' },
}));
