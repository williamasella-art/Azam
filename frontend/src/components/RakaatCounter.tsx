import React, { useEffect, useRef, useState } from 'react';
import { Image, Modal, PermissionsAndroid, Platform, StatusBar, View, type GestureResponderEvent } from 'react-native';
import { LightSensor } from 'expo-sensors';
import { useKeepAwake } from 'expo-keep-awake';
import * as Haptics from 'expo-haptics';
import Animated, { Easing, FadeIn, FadeInDown, ZoomIn } from 'react-native-reanimated';
import { useApp, useModal } from '@/src/AppContext';
import { hasPro } from '@/src/pro';
import { makeStyles, useTheme } from '@/src/theme';
import { Badge, Button, Icon, T, Tap } from './ui';
import { useI18n } from '@/src/i18n';
import { STORY_ART } from '@/src/assets';
import { feedRakaat, initialRakaat, initialTouch, PROXIMITY_FAR_LUX, RAKAAT_PLACE_SECONDS, RAKAAT_TARGET, RAKAAT_TICK_MS, RAKAAT_TUNING, rakaatSummary, TOUCH_TUNING, touchDown, touchTick, touchUp, type RakaatState, type TouchState } from '@/src/rakaat-counter';
import { hasFrontCamera, watchCameraLight, watchNativeProximity } from '@/modules/azam-blocker/src';
import { devToolsEnabled } from './DevTools';
import { PRAYER_NAMES } from '@/src/checkin-offline';

const easeOut = Easing.out(Easing.cubic);
type Mode = 'sensor' | 'touch';
type Result = { prayer: string; target: number; rakaat: number; sujud: number; odd: boolean; mode: Mode; dropped: number };
// Sunnah and other prayers (rawatib, Dhuha, Tahajud, Witir, Tarawih): the user sets the count. Not logged as a fardhu.
const CUSTOM = 'custom';
const CUSTOM_MAX = 20;

/** Pro: rak'ah counter. Sets up, then runs a black, distraction-free session. */
export function RakaatSheet() {
  const { settings, go, setModal, checkin, day, notify } = useApp(); const modal = useModal(); const s = useStyles(); const { colors } = useTheme(); const { t, prayer } = useI18n();
  const pro = hasPro(settings);
  const [sensor, setSensor] = useState<boolean | null>(Platform.OS === 'android' ? null : false);
  const [chosen, setChosen] = useState<string>(PRAYER_NAMES.includes(modal?.prayer) ? modal.prayer : 'Zuhur');
  const [vibrate, setVibrate] = useState(true);
  const [customCount, setCustomCount] = useState(2);
  const target = chosen === CUSTOM ? customCount : RAKAAT_TARGET[chosen] || 4;
  // Nobody prostrates on the phone: it lies under the chest position. Where the light can be read
  // (Android: light sensor, or the front camera) it counts by itself; elsewhere a fingertip marks each sujud.
  const [mode, setMode] = useState<Mode>('sensor');
  const [running, setRunning] = useState<Mode | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [lightZero, setLightZero] = useState(false);
  const [runCamera, setRunCamera] = useState(false);
  // A phone whose light sensor sees nothing can still measure the light with its front camera.
  const [frontCamera] = useState(() => Platform.OS === 'android' && hasFrontCamera());
  const picked = useRef(false); // a mode chosen by hand is never switched for the user
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    let alive = true;
    // The light sensor by the front camera sees the body's shadow in sujud. Proximity alone cannot:
    // it reads a few centimetres, and the chest stays well above the phone.
    LightSensor.isAvailableAsync().then(ok => { if (alive) setSensor(ok); })
      .catch(() => { if (alive) setSensor(false); });
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    if (!sensor || running || lightZero) return;
    // A light sensor that keeps reading 0 lux while the sheet is open sees no light at all: the room
    // is dark, or the sensor is covered (a screen protector or case) or broken. Some phones report 0
    // all day, even to their own auto-brightness. Say so before the salat, not during it. The light
    // mode then measures with the front camera; a phone without one gets finger touch, once (a later
    // hand-picked mode stays). Once seen, the sensor is not trusted again while the sheet is open.
    const openedAt = Date.now();
    let seen = false;
    let litAt = openedAt;
    let switched = false;
    let sub: { remove: () => void } | null = null;
    try {
      LightSensor.setUpdateInterval(250);
      sub = LightSensor.addListener(({ illuminance }) => { seen = true; if (illuminance >= 1) litAt = Date.now(); });
    } catch { sub = null; }
    const timer = setInterval(() => {
      if (!seen || Date.now() - litAt < 2500) return;
      setLightZero(true);
      if (!frontCamera && !picked.current && !switched) { switched = true; setMode('touch'); }
    }, 500);
    return () => { clearInterval(timer); sub?.remove(); };
  }, [sensor, running, lightZero, frontCamera]);
  const log = async () => {
    if (!result) return;
    await checkin(result.prayer, day, { status: 'ontime' });
    notify(t('rakaat.logged', { prayer: prayer(result.prayer) })); setModal(null);
  };
  // The light comes from the light sensor, or from the front camera when the sensor is missing or reads 0.
  const camera = frontCamera && (sensor === false || lightZero);
  const lightAvailable = sensor !== null && (!!sensor || frontCamera);
  const lightMode = lightAvailable && mode === 'sensor';
  const start = async () => {
    if (!lightMode) { setRunning('touch'); return; }
    if (camera) {
      let granted = false;
      try { granted = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA) === PermissionsAndroid.RESULTS.GRANTED; } catch { granted = false; }
      if (!granted) { notify(t('ui4.rakaat.cameraDenied')); picked.current = true; setMode('touch'); return; }
    }
    setRunCamera(camera);
    setRunning('sensor');
  };
  const steps = lightMode ? ['ui7.rk.g1', 'ui7.rk.g2', 'ui7.rk.g3', 'ui7.rk.g4'] : ['ui9.rk.t1', 'ui9.rk.t2', 'ui9.rk.t3'];
  return <View style={s.body} testID="rakaat-sheet">
    {result ? <Animated.View entering={ZoomIn.duration(300).easing(easeOut)} style={s.result} testID="rakaat-result">
      <T size={56} weight="800" style={{ letterSpacing: -2 }}>{result.rakaat}</T>
      <T size={13} muted>{result.prayer === CUSTOM ? t('ui4.rakaat.customSub', { sujud: result.sujud }) : t('rakaat.resultSub', { prayer: prayer(result.prayer), sujud: result.sujud })}</T>
      {result.odd && <T size={12} color={colors.warning} weight="700" style={{ textAlign: 'center' }}>{t('rakaat.odd')}</T>}
      {devToolsEnabled && result.dropped > 0 && <T size={10} muted style={{ textAlign: 'center' }}>dev: {result.dropped} sujud terakhir dianggap tangan saat mengambil HP</T>}
      {result.rakaat !== result.target && <T size={12} muted style={{ textAlign: 'center' }}>{t('rakaat.mismatch', { n: result.target })}</T>}
      {result.prayer === CUSTOM ? <Button testID="rakaat-close-button" title={t('ui9.rk.done')} icon="checkmark-circle" onPress={() => setModal(null)} style={{ alignSelf: 'stretch' }} />
        : <Button testID="rakaat-log-button" title={t('rakaat.log', { prayer: prayer(result.prayer) })} icon="checkmark-circle" onPress={() => void log()} style={{ alignSelf: 'stretch' }} />}
      <Button title={t('rakaat.again')} variant="secondary" onPress={() => setResult(null)} style={{ alignSelf: 'stretch' }} />
    </Animated.View> : <>
      <Animated.View entering={FadeInDown.delay(60).duration(300).easing(easeOut)} style={{ gap: 8 }}>
        <T size={12} weight="700">{t('rakaat.which')}</T>
        <View style={s.chips}>{PRAYER_NAMES.map(name => <Tap key={name} testID={`rakaat-prayer-${name}`} onPress={() => setChosen(name)} style={[s.chip, chosen === name && s.chipOn]} accessibilityState={{ selected: chosen === name }}>
          <T size={12} weight={chosen === name ? '800' : '600'} color={chosen === name ? colors.goldInk : colors.onPaper}>{prayer(name)} · {RAKAAT_TARGET[name]}</T></Tap>)}
          <Tap testID="rakaat-prayer-custom" onPress={() => setChosen(CUSTOM)} style={[s.chip, chosen === CUSTOM && s.chipOn]} accessibilityState={{ selected: chosen === CUSTOM }}>
            <T size={12} weight={chosen === CUSTOM ? '800' : '600'} color={chosen === CUSTOM ? colors.goldInk : colors.onPaper}>{t('ui4.rakaat.custom')}</T></Tap></View>
        {chosen === CUSTOM && <View style={s.stepper} testID="rakaat-custom-count">
          <T size={12} weight="700" style={{ flex: 1 }}>{t('ui4.rakaat.customCount')}</T>
          <Tap testID="rakaat-custom-less" accessibilityLabel={t('ui4.rakaat.less')} disabled={customCount <= 1} onPress={() => setCustomCount(n => Math.max(1, n - 1))} style={s.stepButton}>
            <Icon name="remove" size={22} color={colors.onActionSoft} /></Tap>
          <T testID="rakaat-custom-value" size={22} weight="800" style={s.stepValue}>{customCount}</T>
          <Tap testID="rakaat-custom-more" accessibilityLabel={t('ui4.rakaat.more')} disabled={customCount >= CUSTOM_MAX} onPress={() => setCustomCount(n => Math.min(CUSTOM_MAX, n + 1))} style={s.stepButton}>
            <Icon name="add" size={22} color={colors.onActionSoft} /></Tap>
        </View>}
      </Animated.View>
      {lightAvailable && <View style={s.segment}>{(['touch', 'sensor'] as Mode[]).map(item => <Tap key={item} testID={`rakaat-mode-${item}`} onPress={() => { picked.current = true; setMode(item); }} style={[s.segmentItem, mode === item && s.segmentOn]} accessibilityState={{ selected: mode === item }}>
        <Icon name={item === 'touch' ? 'hand-left-outline' : camera ? 'camera-outline' : 'sunny-outline'} size={16} color={mode === item ? colors.goldInk : colors.muted} />
        <T size={12} weight={mode === item ? '800' : '600'} color={mode === item ? colors.goldInk : colors.onPaper}>{t(item === 'touch' ? 'ui9.rk.modeTouch' : camera ? 'ui4.rakaat.modeCamera' : 'ui9.rk.modeLight')}</T></Tap>)}</View>}
      {sensor && lightZero && <View style={s.warn} testID="rakaat-light-zero">
        <Icon name="alert-circle-outline" size={18} color={colors.warning} />
        <T size={12} style={{ flex: 1, lineHeight: 18 }}>{t(frontCamera ? 'ui4.rakaat.cameraSwitch' : 'ui4.rakaat.sensorZero')}</T>
      </View>}
      <Animated.View entering={FadeInDown.delay(120).duration(300).easing(easeOut)} style={s.steps} testID="rakaat-guide">
        <View style={s.art}><Image source={lightMode ? STORY_ART.sujud : STORY_ART.sujudTouch} style={s.artImage} resizeMode="contain" accessibilityIgnoresInvertColors /></View>
        <T size={13} weight="800">{t(lightMode ? 'ui7.rk.guide' : 'ui9.rk.guide')}</T>
        {steps.map((key, i) =>
          <View key={key} style={s.step}><View style={s.stepNo}><T size={11} weight="800" color={colors.brandDeep}>{i + 1}</T></View><T size={12} style={{ flex: 1, lineHeight: 18 }}>{t(key as any)}</T></View>)}
      </Animated.View>
      {lightMode && <View style={s.privacy}>
        <Icon name={camera ? 'camera-outline' : 'eye-off-outline'} size={14} color={colors.muted} />
        <T size={11} muted style={{ flex: 1 }} testID="rakaat-privacy">{t('ui7.rk.tip')} {t(camera ? 'ui4.rakaat.cameraPrivacy' : 'ui4.rakaat.privacy2')}</T>
      </View>}
      <Tap testID="rakaat-vibrate" onPress={() => setVibrate(v => !v)} style={s.toggle}>
        <Icon name={vibrate ? 'checkbox' : 'square-outline'} size={20} color={colors.brandDeep} /><T size={12} style={{ flex: 1 }}>{t('ui4.rakaat.vibrate')}</T>
      </Tap>
      {pro ? <Button testID="rakaat-start-button" title={t('rakaat.start')} icon="play" disabled={sensor === null} onPress={() => void start()} />
        : <><Badge text={t('rakaat.proBadge')} gold /><Button testID="rakaat-pro-button" title={t('pro.trialStart')} icon="sparkles" variant="gold" onPress={() => { setModal(null); go('pro'); }} /></>}
    </>}
    {running && <RakaatSession mode={running} camera={running === 'sensor' && runCamera} prayer={chosen} target={target} vibrate={vibrate} onEnd={value => { setRunning(null); setResult(value); }} />}
  </View>;
}

/**
 * The prayer screen: pure black (OLED pixels mostly off) with a soft grey count, large and light
 * enough to read while standing (about 1.5 m away on a dimmed screen) without glaring during salat. Touch mode counts a fingertip held anywhere on the glass (the
 * ring only shows that the touch was felt); light mode counts the body's shadow. "Done" at the top
 * (or Back) ends it; nothing in the middle ends it, so a long hold can never close the session by accident.
 */
function RakaatSession({ mode, camera, prayer: chosen, target, vibrate, onEnd }: { mode: Mode; camera: boolean; prayer: string; target: number; vibrate: boolean; onEnd: (result: Result) => void }) {
  useKeepAwake();
  const { t } = useI18n();
  const state = useRef<RakaatState>(initialRakaat());
  const touch = useRef<TouchState>(initialTouch());
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [view, setView] = useState({ rakaat: 0, sujudInRakaat: 0, calibrating: mode === 'sensor', complete: false, sujud: 0, tooDark: false });
  const [pressed, setPressed] = useState(false);
  // Hands shade the sensor while the phone is being put down, and the fingers carrying it would
  // be read as a first sujud: nothing counts until the countdown is over.
  const [placing, setPlacing] = useState(RAKAAT_PLACE_SECONDS);
  const carrying = useRef(false);
  const [debug, setDebug] = useState('');
  const [cameraFailed, setCameraFailed] = useState(false);
  const finish = () => {
    if (holdTimer.current) clearTimeout(holdTimer.current);
    // The moment matters: the hand picking the phone up, or a room that went darker, is only told apart now.
    const summary = rakaatSummary(mode === 'touch' ? touch.current : state.current, target, Date.now());
    onEnd({ prayer: chosen, target, rakaat: summary.rakaat, sujud: summary.sujud, odd: summary.odd, mode, dropped: summary.dropped });
  };
  useEffect(() => {
    if (placing <= 0) return;
    const timer = setTimeout(() => setPlacing(value => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [placing]);
  useEffect(() => () => { if (holdTimer.current) clearTimeout(holdTimer.current); }, []);
  const show = (before: TouchState) => {
    if (touch.current.sujud === before.sujud) return;
    const summary = rakaatSummary(touch.current, target);
    if (vibrate) void Haptics.impactAsync(touch.current.rakaat > before.rakaat ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setView(prev => ({ ...prev, ...summary, calibrating: false, tooDark: false }));
  };
  // Dev builds: what the glass really reported. A touch the phone rejects shows "batal" a moment
  // after "mulai" and no sujud. Set from touch events only, never from a timer.
  const lastDown = useRef(0);
  const cancels = useRef(0);
  const trace = (what: string, event: GestureResponderEvent) => {
    if (!devToolsEnabled) return;
    setDebug(`${what} · ${event.nativeEvent.touches?.length ?? 0} jari · ${Date.now() - lastDown.current} ms · batal ${cancels.current}× · ${touch.current.sujud} sujud`);
  };
  const onTouchStart = (event: GestureResponderEvent) => {
    if (mode !== 'touch') return;
    lastDown.current = Date.now();
    trace('mulai', event);
    // A grip that began during the countdown is still the hand, however long it stays.
    if (placing > 0) { carrying.current = true; return; }
    // More fingers of that same grip. A touch that arrives alone means the hand has let go.
    if (carrying.current && (event.nativeEvent.touches?.length ?? 1) > 1) return;
    carrying.current = false;
    if (touch.current.downAt != null) return;
    touch.current = touchDown(touch.current, Date.now());
    setPressed(true);
    if (holdTimer.current) clearTimeout(holdTimer.current);
    // Count while the finger is still down, so the buzz confirms the sujud during it.
    holdTimer.current = setTimeout(() => {
      const before = touch.current;
      touch.current = touchTick(before, Date.now());
      show(before);
    }, TOUCH_TUNING.holdMs + 20);
  };
  const onTouchEnd = (event: GestureResponderEvent, cancelled = false) => {
    if (mode !== 'touch') return;
    if (cancelled) cancels.current += 1;
    const lifted = (event.nativeEvent.touches?.length ?? 0) === 0;
    if (lifted && carrying.current) carrying.current = false;
    else if (lifted) {
      if (holdTimer.current) clearTimeout(holdTimer.current);
      const before = touch.current;
      touch.current = touchUp(before, Date.now());
      setPressed(false);
      show(before);
    }
    trace(cancelled ? 'batal' : 'lepas', event);
  };
  const counting = mode === 'sensor' && placing <= 0;
  useEffect(() => {
    if (!counting) return;
    let lux: number | null = null;
    let near = false;
    let lastRakaat = 0;
    let ticks = 0;
    // The body's shadow on the light sensor = sujud, and so is a real proximity sensor saying "near".
    // They are fed separately: folding "near" into the lux as 0 could never cross the threshold in a
    // dim room, and a covered sensor zeroed the learned room light. A fake sensor (always "far") adds nothing.
    const prox = watchNativeProximity(value => { near = value; });
    let light: { remove: () => void } | null = null;
    // The front camera stands in for a light sensor that reads nothing: same lux scale, about five a second.
    const failed = () => setCameraFailed(true);
    if (camera) {
      light = watchCameraLight(value => { lux = value; }, failed);
      if (!light) setTimeout(failed, 0);
    } else {
      try { LightSensor.setUpdateInterval(100); light = LightSensor.addListener(({ illuminance }) => { lux = illuminance; }); } catch { light = null; }
    }
    // Android only reports changes, so a still sensor goes quiet: re-feed the last value.
    const timer = setInterval(() => {
      const value = lux ?? (prox ? PROXIMITY_FAR_LUX : null);
      if (value == null) return;
      state.current = feedRakaat(state.current, value, Date.now(), RAKAAT_TUNING, near);
      const summary = rakaatSummary(state.current, target);
      if (vibrate && summary.rakaat > lastRakaat) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      lastRakaat = summary.rakaat;
      setView(prev => prev.rakaat === summary.rakaat && prev.sujudInRakaat === summary.sujudInRakaat && prev.calibrating === summary.calibrating && prev.complete === summary.complete && prev.tooDark === summary.tooDark ? prev
        : summary);
      ticks += 1;
      if (devToolsEnabled && ticks % 4 === 0) {
        const { smooth, threshold, baseline, dark, inner, low, lastDeep, bow } = state.current;
        const share = (value: number | null) => (value == null ? '-' : `${Math.round(value * 100)}%`);
        // "sujud/redup?": a shade long enough that it may be the room; the count catches up once that is known.
        // "gelap": how dark the shade in progress (or the last one) got, as a share of the room's light; "rukuk": a bow told apart from sujud.
        setDebug(`${camera ? 'kamera ' : ''}lux ${lux == null ? '-' : Math.round(lux)} (${Math.round(smooth ?? 0)} · batas ${threshold == null ? '…' : Math.round(threshold)})${prox ? ` · jarak ${near ? 'dekat' : 'jauh'}` : ''} · ${dark ? (inner ? 'sujud/redup?' : 'sujud') : 'tegak'} · gelap ${share(low != null && baseline ? low / baseline : lastDeep)} · rukuk ${share(bow)} · ${state.current.sujud}`);
      }
    }, RAKAAT_TICK_MS);
    return () => { clearInterval(timer); light?.remove(); prox?.remove(); };
  }, [counting, camera, target, vibrate]);
  const ink = '#C8C8C8';
  const soft = '#9A9A9A';
  const doneInk = '#E0C27E';
  const hint = placing > 0 ? t(mode === 'touch' ? 'ui9.rk.t1' : 'ui4.rakaat.place') : cameraFailed ? t('ui4.rakaat.cameraFailed') : view.tooDark ? t('ui9.rk.tooDark') : view.calibrating ? t('rakaat.calibrating')
    : mode === 'touch' ? t('ui9.rk.sujudOf', { n: view.sujudInRakaat + 1 }) : t('ui9.rk.lightHint');
  return <Modal visible animationType="fade" statusBarTranslucent onRequestClose={finish}>
    <StatusBar hidden />
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', paddingTop: 28, paddingHorizontal: 18 }}>
        <Tap testID="rakaat-done" onPress={finish} haptic={false} style={{ minHeight: 44, paddingHorizontal: 16, borderRadius: 22, borderWidth: 1, borderColor: '#4A4A4A', alignItems: 'center', justifyContent: 'center' }}>
          <T size={15} weight="700" color={soft}>{t('ui9.rk.done')}</T>
        </Tap>
      </View>
      <View testID="rakaat-session" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} onTouchCancel={event => onTouchEnd(event, true)}
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
        <Animated.View entering={FadeIn.duration(600)} style={{ alignItems: 'center', gap: 10 }} pointerEvents="none">
          {placing > 0 ? <T testID="rakaat-place-countdown" size={96} weight="800" color={ink}>{placing}</T>
            : <T testID="rakaat-count" size={96} weight="800" color={view.complete ? doneInk : ink}>{view.rakaat}</T>}
          <View style={{ flexDirection: 'row', gap: 6 }}>{Array.from({ length: target }, (_, i) => <View key={i} style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: i < view.rakaat ? ink : '#3A3A3A' }} />)}</View>
          {mode === 'touch' && <View style={{ width: 180, height: 180, borderRadius: 90, marginTop: 18, borderWidth: 1.5, borderColor: pressed ? soft : '#4A4A4A', backgroundColor: pressed ? '#1A1A1A' : '#000', alignItems: 'center', justifyContent: 'center' }}>
            <T size={14} weight="700" color={soft}>{t('ui9.rk.target')}</T>
          </View>}
          <T size={15} color={view.tooDark || cameraFailed ? doneInk : soft} style={{ textAlign: 'center', maxWidth: 300, lineHeight: 21 }}>{hint}</T>
          {devToolsEnabled && debug ? <T size={10} color="#6A6A6A">{debug}</T> : null}
        </Animated.View>
      </View>
    </View>
  </Modal>;
}

const useStyles = makeStyles(c => ({
  body: { gap: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 40, paddingHorizontal: 12, borderRadius: 14, justifyContent: 'center', backgroundColor: c.paper, borderWidth: 2, borderColor: c.paperBorder },
  chipOn: { backgroundColor: c.gold, borderColor: c.gold },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingLeft: 14, paddingRight: 8, borderRadius: 14, backgroundColor: c.paper, borderWidth: 2, borderColor: c.paperBorder },
  stepButton: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.actionSoft },
  stepValue: { minWidth: 34, textAlign: 'center' },
  steps: { gap: 10, padding: 14, borderRadius: 18, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  art: { height: 150, borderRadius: 14, backgroundColor: '#0A2240', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  // Side views (600×278 art): the phone lies under the chest; in touch mode a finger is on it.
  artImage: { width: 300, height: 139 },
  step: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  stepNo: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: c.brandSecondary },
  privacy: { flexDirection: 'row', gap: 6, alignItems: 'center', paddingHorizontal: 4 },
  toggle: { flexDirection: 'row', gap: 8, alignItems: 'center', minHeight: 40 },
  segment: { flexDirection: 'row', gap: 8 },
  segmentItem: { flex: 1, minHeight: 44, borderRadius: 14, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: c.paper, borderWidth: 2, borderColor: c.paperBorder },
  segmentOn: { backgroundColor: c.gold, borderColor: c.gold },
  warn: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', padding: 12, borderRadius: 14, backgroundColor: c.paper, borderWidth: 1, borderColor: c.paperBorder },
  result: { alignItems: 'center', gap: 8, padding: 18, borderRadius: 22, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
}));
