import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Image, StyleSheet, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useApp, useModal } from '@/src/AppContext';
import { useMinuteNow } from '@/src/clock';
import { makeStyles, useTheme } from '@/src/theme';
import { useI18n } from '@/src/i18n';
import { ICON3D } from '@/src/assets';
import { Button, T } from '@/src/components/ui';
import { hijriLabel } from '@/src/islamic-calendar';
import { storage } from '@/src/utils/storage';
import { ANDROID_WIDGETS, isNativeWidgetAvailable, pinWidget, placedPrayerWidgets, WIDGET_OFFER_DONE_KEY, WIDGET_OFFERS_KEY, WIDGET_PROMPT_KEY, type WidgetData } from './widgetData';
import { formatWidgetOffers, parseWidgetOffers, widgetOfferDue, WIDGET_MAX_OFFERS, type WidgetOfferState } from './widgetOffer';
import { prayerWidgetModel, sampleWidgetData, skyFor, type PrayerWidgetModel, type PrayerWidgetSize } from './prayerWidgetModel';

const WIDGET_FOR_SIZE: Record<PrayerWidgetSize, string> = { wide: ANDROID_WIDGETS.azan, square: ANDROID_WIDGETS.azanMini };

/** The data WidgetSync stores, for the in-app preview; a sample day until the real schedule has loaded. */
function usePreviewData(): WidgetData {
  const { settings, prayers } = useApp(); const { lang } = useI18n();
  const list = prayers.data?.prayers; const hijriDate = prayers.data?.hijri;
  const zone = prayers.data?.timezone || settings?.timezone || 'Asia/Jakarta'; const city = settings?.city || '';
  return useMemo(() => {
    const hijri = hijriDate ? hijriLabel(hijriDate.day, hijriDate.month.number, hijriDate.year) : '';
    return list?.length ? { city, timezone: zone, prayers: list, verse: null, updatedAt: '', lang, hijri } : { ...sampleWidgetData(city, zone, lang), hijri };
  }, [list, hijriDate, zone, city, lang]);
}

/** Asks the launcher to pin the widget; tells the user what happens next either way. */
export function usePinWidget() {
  const { notify } = useApp(); const { t } = useI18n();
  return useCallback(async (size: PrayerWidgetSize) => {
    const result = await pinWidget(WIDGET_FOR_SIZE[size]);
    if (result === 'requested') void storage.setItem(WIDGET_OFFER_DONE_KEY, true);
    notify(t(result === 'requested' ? 'ui5.widget.asked' : 'ui5.widget.noPin'));
    return result === 'requested';
  }, [notify, t]);
}

/** A home-screen-like frame with the widget at a realistic size: the real native render when the module exists. */
export function PrayerWidgetStage({ size }: { size: PrayerWidgetSize }) {
  const s = useStyles(); const now = useMinuteNow(); const { t } = useI18n();
  const { width: windowWidth } = useWindowDimensions();
  const data = usePreviewData();
  // Sheet content is at most 560 wide with 22 padding; the stage adds 14 padding and a 1 dp border.
  const inner = Math.min(windowWidth, 560) - 44 - 30;
  const width = size === 'wide' ? Math.min(inner, 340) : Math.min(170, Math.round(inner * 0.55));
  const height = size === 'wide' ? Math.max(150, Math.round(width * 0.5)) : width;
  const label = t('ui5.widget.preview', { size: t(size === 'wide' ? 'ui5.widget.sizeWide' : 'ui5.widget.sizeSquare') });
  return <View style={s.stage} accessible accessibilityLabel={label} testID={`widget-stage-${size}`}>
    {isNativeWidgetAvailable() ? <NativePreview data={data} size={size} width={width} height={height} now={now} />
      : <MockPreview model={prayerWidgetModel(data, now)} size={size} width={width} height={height} />}
  </View>;
}

/* eslint-disable @typescript-eslint/no-require-imports -- the widget library is loaded only in a native Android build. */
function NativePreview({ data, size, width, height, now }: { data: WidgetData; size: PrayerWidgetSize; width: number; height: number; now: Date }) {
  const { WidgetPreview } = require('react-native-android-widget');
  const { PrayerWidget } = require('./PrayerWidget');
  // WidgetPreview redraws whenever renderWidget changes, so it is memoised (a new one each minute).
  const render = useCallback(() => <PrayerWidget data={data} size={size} width={width} height={height} now={now} />, [data, size, width, height, now]); // eslint-disable-line react-hooks/exhaustive-deps -- a module export
  return <WidgetPreview renderWidget={render} width={width} height={height} />;
}
/* eslint-enable @typescript-eslint/no-require-imports */

/** Same layout in React Native, for web and Expo Go where the native renderer is missing. */
function MockPreview({ model, size, width, height }: { model: PrayerWidgetModel | null; size: PrayerWidgetSize; width: number; height: number }) {
  const s = useStyles(); const { colors } = useTheme();
  const wide = size === 'wide'; const strip = wide && height >= 148; const roomy = height >= 176;
  return <View style={[s.widget, { width, height }]}>
    {/* A bundled image gets its file size ahead of the style: give it the widget's size, or it draws too big. */}
    <Image source={skyFor(model?.sky).image} style={[StyleSheet.absoluteFill, { width, height }]} resizeMode="cover" />
    <LinearGradient colors={[`${colors.heroShade}${wide ? '1F' : '40'}`, `${colors.heroShade}EB`]} style={StyleSheet.absoluteFill} />
    {model && <View style={[s.widgetBody, { padding: wide ? 14 : 12 }]}>
      {wide && !!model.city && <View style={s.city}><Image source={ICON3D.pin} style={s.cityIcon} /><T size={10} weight="700" color={colors.heroInk} numberOfLines={1}>{model.city}</T></View>}
      <T size={wide ? 10 : 9} weight="800" color={colors.heroMuted} numberOfLines={1} style={s.eyebrow}>{model.eyebrow}</T>
      <View style={s.row}>
        <View style={{ flex: 1 }}>
          <T size={wide ? 16 : 15} weight="700" color={colors.heroInk} numberOfLines={1}>{model.name}</T>
          <T size={wide ? (strip && !roomy ? 32 : 34) : 30} weight="800" color={colors.heroInk} style={s.time}>{model.time}</T>
        </View>
        {wide && <Chip text={model.left} />}
      </View>
      {!wide && <View style={s.chipRow}><Chip text={model.left} small /></View>}
      {!!model.footer && (wide ? (strip ? roomy : height >= 124) : height >= 160) && <T size={10} color={colors.heroMuted} numberOfLines={1}>{model.footer}</T>}
      {strip && <View style={s.times}>{model.row.map(p => <View key={p.key} style={[s.timeCell, p.next && s.timeNext]}>
        <T size={9} weight="700" numberOfLines={1} color={p.next ? colors.goldInk : colors.heroMuted} style={p.past && s.past}>{p.label}</T>
        <T size={12} weight="800" numberOfLines={1} color={p.next ? colors.goldInk : colors.heroInk} style={p.past && s.past}>{p.time}</T>
      </View>)}</View>}
    </View>}
  </View>;
}

function Chip({ text, small }: { text: string; small?: boolean }) {
  const s = useStyles(); const { colors } = useTheme();
  return <View style={[s.chip, small && s.chipSmall]}><Image source={ICON3D.hourglass} style={{ width: small ? 13 : 16, height: small ? 13 : 16 }} />
    <T size={small ? 11 : 12} weight="700" color={colors.heroInk} numberOfLines={1} style={{ flexShrink: 1 }}>{text}</T></View>;
}

/** Settings sheet: pick 4×2 or 2×2, see it, add it. */
export function WidgetShowcase() {
  const s = useStyles(); const { t } = useI18n();
  const [size, setSize] = useState<PrayerWidgetSize>('wide');
  const [busy, setBusy] = useState(false);
  const pin = usePinWidget();
  const native = isNativeWidgetAvailable();
  const add = async () => { setBusy(true); try { await pin(size); } finally { setBusy(false); } };
  return <View style={s.body} testID="widget-showcase">
    <T size={13} muted>{t('ui5.widget.sheetSub')}</T>
    <View style={s.sizes}>{(['wide', 'square'] as const).map(key => <Button key={key} testID={`widget-size-${key}`} style={{ flex: 1 }} size="sm"
      title={t(key === 'wide' ? 'ui5.widget.sizeWide' : 'ui5.widget.sizeSquare')} variant={size === key ? 'primary' : 'secondary'} onPress={() => setSize(key)} />)}</View>
    <PrayerWidgetStage size={size} />
    {native ? <Button testID="widget-pin-button" title={t('ui5.widget.add')} icon="add-circle-outline" loading={busy} onPress={() => void add()} />
      : <T size={12} muted style={s.center}>{t('ui5.widget.nativeOnly')}</T>}
    <View style={s.notes}>{native && <T size={11} muted style={s.center}>{t('ui5.widget.manual')}</T>}<T size={11} muted style={s.center}>{t('ui5.widget.refresh')}</T></View>
  </View>;
}

/** The widget offer (rules in widgetOffer.ts). The second, last offer says so, and where to find the widget later. */
export function WidgetPrompt() {
  const s = useStyles(); const { t } = useI18n(); const { setModal } = useApp(); const modal = useModal();
  const [busy, setBusy] = useState(false);
  const pin = usePinWidget();
  const add = async () => { setBusy(true); try { if (await pin('wide')) setModal(null); } finally { setBusy(false); } };
  return <View style={s.body} testID="widget-prompt">
    <T size={13} muted>{t('ui5.widget.promptBody')}</T>
    {modal?.last && <T testID="widget-prompt-last" size={11} muted>{t('ui10.widget.last')}</T>}
    <PrayerWidgetStage size="wide" />
    <Button testID="widget-prompt-add" title={t('ui5.widget.add')} icon="add-circle-outline" loading={busy} onPress={() => void add()} />
    <Button testID="widget-prompt-later" title={t('ui5.widget.later')} variant="secondary" onPress={() => setModal(null)} />
  </View>;
}

/** Offers count and time; a first offer shown by an older build counts as one, timed from now. */
async function readWidgetOffers(now: number): Promise<WidgetOfferState> {
  const done = !!(await storage.getItem<boolean>(WIDGET_OFFER_DONE_KEY, false));
  const saved = parseWidgetOffers(await storage.getItem<string>(WIDGET_OFFERS_KEY, ''));
  if (saved) return { done, ...saved };
  if (await storage.getItem<boolean>(WIDGET_PROMPT_KEY, false)) {
    await storage.setItem(WIDGET_OFFERS_KEY, formatWidgetOffers(1, now));
    return { done, offers: 1, lastAt: now };
  }
  return { done, offers: 0, lastAt: 0 };
}

/** Offers the widget after the first real use of a focus feature, and once more a week later (Android build only). */
export function WidgetPromptWatcher() {
  const { user, settings, setModal } = useApp(); const modal = useModal(); const { t } = useI18n();
  const used = !!(settings?.blocker_enabled || settings?.time_limit_enabled);
  const idle = !modal;
  useEffect(() => {
    if (!user || !idle || !isNativeWidgetAvailable()) return;
    let active = true;
    // A short pause, so the offer never covers the confirmation of the feature just switched on.
    const timer = setTimeout(async () => {
      const now = Date.now();
      const state = await readWidgetOffers(now);
      if (!active || !widgetOfferDue(state, used, now)) return;
      // A widget already on the home screen ends the offers for good.
      if ((await placedPrayerWidgets()) > 0) { await storage.setItem(WIDGET_OFFER_DONE_KEY, true); return; }
      if (!active) return;
      const offers = state.offers + 1;
      await storage.setItem(WIDGET_OFFERS_KEY, formatWidgetOffers(offers, now));
      if (offers >= WIDGET_MAX_OFFERS) await storage.setItem(WIDGET_OFFER_DONE_KEY, true);
      setModal((current: any) => current || { type: 'widget-prompt', title: t('ui5.widget.promptTitle'), last: offers >= WIDGET_MAX_OFFERS });
    }, 4000);
    return () => { active = false; clearTimeout(timer); };
  }, [user, used, idle, setModal, t]);
  return null;
}

const useStyles = makeStyles(c => ({
  body: { gap: 16 }, sizes: { flexDirection: 'row', gap: 10 }, notes: { gap: 4 }, center: { textAlign: 'center' },
  stage: { alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', padding: 14, borderRadius: 28, backgroundColor: c.tile, borderWidth: 1, borderColor: c.tileBorder },
  widget: { borderRadius: 24, overflow: 'hidden', backgroundColor: c.heroShade },
  widgetBody: { flex: 1, justifyContent: 'flex-end' },
  city: { position: 'absolute', top: 14, right: 14, maxWidth: 140, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 12, backgroundColor: c.overlay },
  cityIcon: { width: 12, height: 12 },
  eyebrow: { letterSpacing: 1 },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  time: { lineHeight: 40, letterSpacing: -0.5 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1, marginBottom: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12, backgroundColor: c.glassStrong },
  chipSmall: { gap: 4, marginBottom: 0, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10 },
  chipRow: { flexDirection: 'row', marginTop: 4 },
  times: { flexDirection: 'row', gap: 4, marginTop: 8 },
  timeCell: { flex: 1, alignItems: 'center', paddingVertical: 4, borderRadius: 10, backgroundColor: c.glass },
  timeNext: { backgroundColor: c.gold },
  past: { opacity: 0.6 },
}));
