import React, { useRef, useState } from 'react';
import { Image, ImageBackground, Linking, Platform, ScrollView, Share, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Sharing from 'expo-sharing';
import * as ImagePicker from 'expo-image-picker';
import ViewShot from 'react-native-view-shot';
import { useApp, useModal } from '@/src/AppContext';
import { makeStyles, useTheme } from '@/src/theme';
import { IMG, levelCopy } from '@/src/assets';
import { Badge, Button, Icon, Logo, T, Tap, Toggle } from './ui';
import { LevelBadge } from './LevelBadge';
import { PulseFlame } from './SkyLife';
import { CAPTIONS, useI18n } from '@/src/i18n';
import { hijriLabel } from '@/src/islamic-calendar';
import { QUIET_SCROLL } from '@/src/scroll';

// Text boxes on the card are solid white with dark text in every theme: they must stay readable on any
// sky, photo or filter, and the shared picture looks the same whatever theme the sender uses.
const BOX = '#FFFFFF'; const BOX_INK = '#0F2A44'; const BOX_MUTED = '#4A6378'; const BOX_GOLD = '#8A5A00';
// Words drawn straight on the picture use fixed bright colours with a dark shadow, in every theme: the theme's muted
// blue text faded into the blue templates, and the shared picture must look the same whoever sends it.
const INK = '#FFFFFF'; const INK_SOFT = '#F1F6FB'; const INK_GOLD = '#FFD46A'; const PILL = '#0A2340';
// Dark scrims behind the logo row (top) and the caption/date (bottom), whatever the template or tone.
const SCRIM = ['rgba(3,14,28,0.55)', 'rgba(3,14,28,0)', 'rgba(3,14,28,0)', 'rgba(3,14,28,0.72)'] as const;
const SCRIM_AT = [0, 0.2, 0.58, 1] as const;
// Tones tint the template at partial strength so the picture still shows; Langit adds no colour, only the scrims.
const TONES: (readonly [string, string] | null)[] = [null, ['#0A5D95', '#08223B'], ['#7A4E0A', '#08223B']];
const TEMPLATES = [
  { key: 'langit', label: 'ui3.share.sky', image: IMG.shareSky }, { key: 'burung', label: 'ui3.share.birds', image: IMG.shareBirds },
  { key: 'tenang', label: 'ui3.share.calm', image: IMG.shareCalm }, { key: 'haji', label: 'ui3.share.kaaba', image: IMG.shareKaaba },
];
const dayIndex = (d = new Date()) => Math.floor((d.getTime() - new Date(d.getFullYear(), 0, 0).getTime()) / 86400000);

// Preset light Islamic photo filters (translucent tints, kept identical in light/dark on purpose).
const FILTERS: { key: string; label: Record<string, string>; colors: string[] | null }[] = [
  { key: 'none', label: { id: 'Asli', en: 'Original', ms: 'Asal', ar: 'أصلي' }, colors: null },
  { key: 'warm', label: { id: 'Hangat', en: 'Warm', ms: 'Hangat', ar: 'دافئ' }, colors: ['rgba(255,176,94,0.20)', 'rgba(214,110,40,0.14)'] },
  { key: 'cool', label: { id: 'Sejuk', en: 'Cool', ms: 'Sejuk', ar: 'بارد' }, colors: ['rgba(70,150,230,0.22)', 'rgba(20,60,120,0.16)'] },
  { key: 'gold', label: { id: 'Emas', en: 'Gold', ms: 'Emas', ar: 'ذهبي' }, colors: ['rgba(242,185,59,0.26)', 'rgba(120,80,0,0.16)'] },
  { key: 'mono', label: { id: 'Klasik', en: 'Classic', ms: 'Klasik', ar: 'كلاسيكي' }, colors: ['rgba(20,30,45,0.34)', 'rgba(20,30,45,0.30)'] },
];
const SECTION_LABEL: Record<string, { filter: string }> = {
  id: { filter: 'Filter foto' }, en: { filter: 'Photo filter' }, ms: { filter: 'Penapis foto' }, ar: { filter: 'مرشّح الصورة' },
};

/** Interactive 9:16 story composer: template or own photo (full-screen background / centre), tint, optional caption, date, daily verse, stats, then share. */
export function ShareComposer() {
  const { progress, notify, user, settings, daily, prayers } = useApp(); const modal = useModal(); const s = useStyles(); const { colors } = useTheme(); const { width } = useWindowDimensions();
  const { t, lang, locale, prayer } = useI18n(); const captions = CAPTIONS[lang]; const sec = SECTION_LABEL[lang] || SECTION_LABEL.id;
  const shot = useRef<any>(null); const [busy, setBusy] = useState(false);
  const [template, setTemplate] = useState(0); const [tint, setTint] = useState(0); const [caption, setCaption] = useState(dayIndex() % captions.length); const [showCaption, setShowCaption] = useState(true);
  const [showStats, setShowStats] = useState(true); const [showName, setShowName] = useState(true); const [showVerse, setShowVerse] = useState(true);
  const [photoFilter, setPhotoFilter] = useState(0);
  // Own photo defaults to full-screen: the story card becomes the photo itself, with text laid over a soft bottom shade.
  const [photo, setPhoto] = useState<string | null>(null); const [photoMode, setPhotoMode] = useState<'bg' | 'center'>('bg'); const [blocked, setBlocked] = useState(false);
  const verse = modal.verse; const isVerse = modal.type === 'share-verse'; const completed = modal.type === 'success'; const isBadge = modal.type === 'share-badge'; const badge = modal.level;
  const level = progress.data?.levels?.filter((l: any) => l.unlocked).at(-1); const streak = progress.data?.streak || 0;
  const title = isVerse ? t('ui3.share.titleVerse') : completed ? t('ui3.share.titleDone', { p: prayer(modal.prayer) }) : isBadge ? t('ui3.share.titleBadge', { name: badge.name }) : t('ui3.share.titleStreak', { n: streak });
  const today = new Date(); const dateLabel = today.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const hijri = prayers.data?.hijri ? hijriLabel(prayers.data.hijri.day, prayers.data.hijri.month.number, prayers.data.hijri.year) : '';
  const dailyVerse = daily.data; const verseSnippet = dailyVerse ? `“${dailyVerse.teksIndonesia.length > 110 ? dailyVerse.teksIndonesia.slice(0, 108).trim() + '…' : dailyVerse.teksIndonesia}”` : '';
  const captionLine = showCaption ? `${captions[caption]}.\n` : '';
  const message = isVerse ? `${verse.teksArab}\n${verse.teksLatin ? verse.teksLatin + '\n' : ''}\n${verse.teksIndonesia}\n${t('ui3.share.quranRef', { s: verse.surah, n: verse.nomorAyat })}\n${captionLine}\n${t('ui3.share.verseFooter')}`
    : isBadge ? `${t('ui3.share.badgeMessage', { name: badge.name, days: badge.days })}\n${levelCopy(badge.name)}\n${captionLine}${dateLabel}\n\n#AzamAppBlocker`
      : `${title} 🔥 ${t('ui3.share.statsMessage', { n: progress.data?.total || 0 })}${level ? t('ui3.share.levelSuffix', { name: level.name }) : ''}.\n${captionLine}${dateLabel}${showVerse && dailyVerse ? `\n${verseSnippet} (${t('ui3.share.quranRef', { s: dailyVerse.surah, n: dailyVerse.nomorAyat })})` : ''}\n\n#AzamAppBlocker`;
  const cardWidth = Math.min(width, 560) - 44; const cardHeight = Math.round(cardWidth * 16 / 9);
  const pick = async (camera: boolean) => {
    try {
      const ask = camera ? ImagePicker.requestCameraPermissionsAsync : ImagePicker.requestMediaLibraryPermissionsAsync;
      const check = camera ? ImagePicker.getCameraPermissionsAsync : ImagePicker.getMediaLibraryPermissionsAsync;
      // Android picks photos through the system photo picker, which needs no permission.
      if (Platform.OS !== 'web' && (camera || Platform.OS === 'ios')) {
        let permission = await check();
        if (!permission.granted && permission.canAskAgain) permission = await ask();
        if (!permission.granted) { setBlocked(!permission.canAskAgain); notify(camera ? t('ui3.share.cameraPermission') : t('settings.photoPermission')); return; }
      }
      // Full-screen mode keeps the original frame (no forced square crop on iOS); the card covers it edge to edge.
      const options: ImagePicker.ImagePickerOptions = photoMode === 'bg' ? { mediaTypes: ['images'], allowsEditing: false, quality: 0.85 } : { mediaTypes: ['images'], allowsEditing: true, aspect: [3, 4], quality: 0.85 };
      const result = camera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      if (!result.canceled && result.assets[0]) { setPhoto(result.assets[0].uri); setBlocked(false); }
    } catch { notify(camera ? t('ui3.share.cameraUnavailable') : t('ui3.share.photoFailed')); }
  };
  const share = async () => {
    setBusy(true);
    try {
      if (Platform.OS !== 'web' && shot.current && await Sharing.isAvailableAsync()) {
        const uri = await shot.current.capture();
        await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: title, UTI: 'public.png' });
      } else await Share.share({ message, title });
    } catch { notify(t('ui3.share.shareUnavailable')); } finally { setBusy(false); }
  };
  const useBg = !!photo && photoMode === 'bg'; const centerPhoto = !!photo && photoMode === 'center';
  const heroSize = isBadge ? 150 : 128;
  return <View style={s.body}>
    <ViewShot ref={shot} options={{ format: 'png', quality: 1 }} style={s.shotWrap}>
      {/* No entering animation: after a check-in the sheet opens right as the previous one closes, and on Android the
          card's zoom-in then never started, leaving the card invisible (scale 0). */}
      <View>
        <ImageBackground source={useBg ? { uri: photo as string } : TEMPLATES[template].image} resizeMode="cover" style={[s.card, { width: cardWidth, height: cardHeight }]} imageStyle={{ borderRadius: 28 }} testID={useBg ? 'share-photo-full' : 'share-template'}>
          {useBg ? <LinearGradient colors={[colors.overlay, colors.transparent, colors.transparent, colors.heroShade]} locations={[0, 0.22, 0.5, 1]} style={s.shade} /> : <>{TONES[tint] && <LinearGradient colors={TONES[tint] as readonly [string, string]} style={[s.shade, s.tone]} />}<LinearGradient pointerEvents="none" colors={SCRIM} locations={SCRIM_AT} style={s.fill} testID="share-scrim" /></>}
          {FILTERS[photoFilter].colors && <LinearGradient pointerEvents="none" colors={FILTERS[photoFilter].colors as any} style={s.shade} testID="share-filter-overlay" />}
          <View style={s.cardTop}><Logo size={28} wordmark color={INK} /><Badge text={isVerse ? t('ui3.share.badgeVerse') : completed ? t('ui3.share.badgeLogged') : isBadge ? t('ui3.share.badgeBadge', { name: badge.name.toUpperCase() }) : t('ui3.share.badgeLevel', { name: (level?.name || t('ui3.share.beginner')).toUpperCase() })} gold light style={s.pill} /></View>
          {/* Own photo as the background: the words sit low, under the face, never across it. */}
          <View style={[s.middle, useBg && s.middleLow]} testID={useBg ? 'share-text-low' : undefined}>
            {centerPhoto && <View style={s.photoFrame} testID="share-photo-center"><Image source={{ uri: photo }} style={s.photo} /><View style={s.photoRing} /></View>}
            {isVerse ? <View style={s.verseBox}><T arabic size={26} color={INK} style={[s.center, s.ink]}>{verse.teksArab}</T>{verse.teksLatin && <T size={11} weight="700" color={INK_GOLD} style={[s.center, s.ink]}>{verse.teksLatin}</T>}<T size={13} weight="600" color={INK_SOFT} style={[s.center, s.ink]}>“{verse.teksIndonesia}”</T><Badge text={t('ui3.common.quranRef', { s: verse.surah, n: verse.nomorAyat })} gold light style={s.pill} /></View>
              : isBadge ? <View style={s.streakBox} testID="share-badge-box">
                {!photo && <LevelBadge name={badge.name} size={heroSize} />}
                <T size={12} weight="800" color={INK_GOLD} style={[s.ink, { letterSpacing: 1.2 }]}>{t('ui3.share.mashaAllah')}</T>
                <T testID="share-badge-title" size={32} weight="800" color={INK} style={[s.ink, { letterSpacing: -1, lineHeight: 38 }]}>{t('ui3.share.levelName', { name: badge.name })}</T>
                <T size={13} weight="600" color={INK_SOFT} style={[s.center, s.ink, { paddingHorizontal: 8, lineHeight: 19 }]}>{levelCopy(badge.name)}</T>
                <View style={s.statPill}><T size={16} weight="800" color={BOX_INK}>{t('ui3.share.daysN', { n: badge.days })}</T><T size={9} color={BOX_MUTED}>{t('ui3.share.consecutive')}</T></View>
              </View>
              : <View style={s.streakBox}>
                {!photo && <LevelBadge name={completed ? 'Bintang' : level?.name || 'Awan'} size={heroSize} locked={!completed && !level} />}
                <View style={s.streakRow}><PulseFlame size={30} color={INK_GOLD} /><T testID="share-streak-count" size={useBg ? 44 : 54} weight="800" color={INK} style={[s.ink, { letterSpacing: -2, lineHeight: useBg ? 56 : 68, paddingBottom: 2 }]}>{completed ? modal.prayer : streak}</T></View>
                <T size={16} weight="700" color={INK} style={s.ink}>{completed ? t('ui3.share.doneLogged') : t('ui3.share.streakLabel')}</T>
                {showStats && !completed && <View style={s.statsRow}>{[[progress.data?.total || 0, t('ui3.share.statPrayers')], [progress.data?.best || 0, t('ui3.share.statBest')], [progress.data?.complete_days || 0, t('ui3.share.statComplete')]].map(([v, l]) => <View key={String(l)} style={s.statPill}><T size={18} weight="800" color={BOX_INK}>{v}</T><T size={9} color={BOX_MUTED}>{l}</T></View>)}</View>}
              </View>}
            {!isVerse && showVerse && dailyVerse && <View style={s.verseStrip} testID="share-daily-verse"><T size={12} weight="600" color={BOX_INK} style={[s.center, { lineHeight: 17 }]}>{verseSnippet}</T><T size={9} weight="800" color={BOX_GOLD}>{t('ui3.common.quranRef', { s: dailyVerse.surah, n: dailyVerse.nomorAyat })}</T></View>}
          </View>
          <View style={s.cardBottom}>{showCaption && <T size={13} weight="700" color={INK} style={[s.center, s.ink]} testID="share-card-caption">{captions[caption]}</T>}
            <View style={s.dateRow}><Icon name="calendar-clear-outline" size={12} color={INK_SOFT} /><T testID="share-date" size={11} weight="600" color={INK_SOFT} style={s.ink}>{dateLabel}{hijri ? ` · ${hijri}` : ''}</T></View>
            {showName && !isVerse && <T size={11} weight="600" color={INK_SOFT} style={s.ink}>{user?.guest ? t('ui3.share.guestName') : user?.name} · {settings?.city}</T>}<T size={10} weight="700" color={INK_SOFT} style={s.ink}>#AzamAppBlocker</T></View>
        </ImageBackground>
      </View>
    </ViewShot>
    <View style={s.group}><View style={s.rowBetween}><T size={12} weight="700">{t('share.ownPhoto')}</T>{photo && <Tap testID="share-photo-remove" onPress={() => setPhoto(null)} style={s.textBtn}><Icon name="close-circle" size={14} color={colors.muted} /><T size={11} color={colors.muted}>{t('share.removePhoto')}</T></Tap>}</View>
      <View style={s.optionsRow}><Button size="sm" testID="share-photo-camera" style={{ flex: 1 }} title={t('share.selfie')} icon="camera-outline" variant="paper" onPress={() => pick(true)} disabled={Platform.OS === 'web'} /><Button size="sm" testID="share-photo-gallery" style={{ flex: 1 }} title={t('share.gallery')} icon="images-outline" variant="paper" onPress={() => pick(false)} /></View>
      {blocked && <Button size="sm" testID="share-photo-settings" title={t('settings.openSettings')} variant="paper" onPress={() => Linking.openSettings()} />}
      {photo && <View style={s.optionsRow} testID="share-photo-mode-row">{[['bg', t('share.full'), 'expand-outline'], ['center', t('share.center'), 'person-circle-outline']].map(([key, label, icon]) => <Tap key={key} testID={`share-photo-mode-${key}`} onPress={() => setPhotoMode(key as any)} style={[s.chip, { flex: 1, flexDirection: 'row', gap: 6, justifyContent: 'center' }, photoMode === key && s.chipOn]}><Icon name={icon} size={14} color={photoMode === key ? colors.goldInk : colors.onPaper} /><T size={11} weight={photoMode === key ? '800' : '600'} color={photoMode === key ? colors.goldInk : colors.onPaper}>{label}</T></Tap>)}</View>}
      <T size={10} muted>{Platform.OS === 'web' ? t('share.photoHintWeb') : t('share.photoHint')}</T></View>
    <View style={s.group}><T size={12} weight="700">{t('share.template')}</T><View style={s.chipRow}><ScrollView scrollEventThrottle={QUIET_SCROLL} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>{TEMPLATES.map((item, i) => <Tap key={item.key} testID={`share-template-${item.key}`} onPress={() => { setTemplate(i); if (photoMode === 'bg') setPhotoMode('center'); }} style={[s.thumb, template === i && !useBg && s.thumbOn]} accessibilityState={{ selected: template === i }}><Image source={item.image} style={s.thumbImage} /><T size={9} weight="700" color={colors.white}>{t(item.label as any)}</T></Tap>)}</ScrollView></View></View>
    <View style={s.group}><T size={12} weight="700">{t('share.tone')}</T><View style={s.optionsRow}>{(['ui3.share.sky', 'ui3.share.blue', 'ui3.share.gold'] as const).map((key, i) => <Tap key={key} testID={`share-style-${i}`} onPress={() => setTint(i)} style={[s.chip, { flex: 1 }, tint === i && s.chipOn]} accessibilityState={{ selected: tint === i }}><T size={12} weight={tint === i ? '800' : '600'} color={tint === i ? colors.goldInk : colors.onPaper}>{t(key)}</T></Tap>)}</View></View>
    <View style={s.group}><T size={12} weight="700">{sec.filter}</T><View style={s.chipRow}><ScrollView scrollEventThrottle={QUIET_SCROLL} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>{FILTERS.map((f, i) => <Tap key={f.key} testID={`share-filter-${f.key}`} onPress={() => setPhotoFilter(i)} style={[s.chip, photoFilter === i && s.chipOn]} accessibilityState={{ selected: photoFilter === i }}><T size={11} weight={photoFilter === i ? '800' : '600'} color={photoFilter === i ? colors.goldInk : colors.onPaper}>{f.label[lang]}</T></Tap>)}</ScrollView></View></View>
    <View style={s.group}><View style={s.rowBetween}><View style={s.captionHead}><T size={12} weight="700">{t('share.caption')}{showCaption ? ` · ${captions.length}` : ''}</T><Toggle testID="share-caption-switch" value={showCaption} onValueChange={setShowCaption} /></View>{showCaption && <Tap testID="share-caption-shuffle" onPress={() => setCaption(c => (c + 1 + Math.floor(Math.random() * (captions.length - 1))) % captions.length)} style={s.textBtn}><Icon name="shuffle" size={14} color={colors.onBrandSecondary} /><T size={11} weight="700" color={colors.onBrandSecondary}>{t('share.shuffle')}</T></Tap>}</View>
      {showCaption ? <View style={s.chipRow}><ScrollView scrollEventThrottle={QUIET_SCROLL} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>{captions.map((text, i) => <Tap key={text} testID={`share-caption-${i}`} onPress={() => setCaption(i)} style={[s.chip, caption === i && s.chipOn]} accessibilityState={{ selected: caption === i }}><T size={11} weight={caption === i ? '800' : '600'} color={caption === i ? colors.goldInk : colors.onPaper}>{text}</T></Tap>)}</ScrollView></View> : <T size={10} muted testID="share-caption-off">{t('share.captionShow')}: {t('common.inactive')}</T>}</View>
    {!isVerse && <View style={s.switchRow}>{!isBadge && <View style={s.switchItem}><T size={12}>{t('share.stats')}</T><Toggle testID="share-stats-switch" value={showStats} onValueChange={setShowStats} /></View>}<View style={s.switchItem}><T size={12}>{t('share.name')}</T><Toggle testID="share-name-switch" value={showName} onValueChange={setShowName} /></View><View style={s.switchItem}><T size={12}>{t('share.verse')}</T><Toggle testID="share-verse-switch" value={showVerse} onValueChange={setShowVerse} /></View></View>}
    <Button testID="share-confirm-button" title={Platform.OS === 'web' ? t('share.buttonWeb') : t('share.button')} icon="share-social" loading={busy} onPress={share} variant="gold" />
    <View style={s.hint}><Icon name="information-circle-outline" size={14} color={colors.muted} /><T size={10} muted style={{ flex: 1 }}>{Platform.OS === 'web' ? t('ui3.share.hintWeb') : t('ui3.share.hintNative')}</T></View>
  </View>;
}
const useStyles = makeStyles(c => ({
  body: { gap: 16 }, center: { textAlign: 'center' }, shotWrap: { borderRadius: 28, overflow: 'hidden', alignSelf: 'center' },
  card: { borderRadius: 28, overflow: 'hidden', padding: 22, justifyContent: 'space-between', backgroundColor: c.heroShade }, shade: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0.85 },
  tone: { opacity: 0.62 }, fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }, pill: { backgroundColor: PILL },
  ink: { textShadowColor: 'rgba(2,10,22,0.85)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 6 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, middle: { alignItems: 'center', gap: 14 }, middleLow: { marginTop: 'auto', marginBottom: 12, gap: 8 }, cardBottom: { alignItems: 'center', gap: 5 }, dateRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  photoFrame: { width: '58%', aspectRatio: 3 / 4, borderRadius: 26, overflow: 'hidden', backgroundColor: c.overlay }, photo: { width: '100%', height: '100%' }, photoRing: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 26, borderWidth: 3, borderColor: c.gold },
  verseBox: { gap: 14, alignItems: 'center', paddingVertical: 12 }, streakBox: { alignItems: 'center', gap: 8 }, streakRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  verseStrip: { alignItems: 'center', gap: 3, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 16, backgroundColor: BOX, alignSelf: 'stretch' },
  statsRow: { flexDirection: 'row', gap: 8, marginTop: 6 }, statPill: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 14, backgroundColor: BOX, alignItems: 'center', minWidth: 70 },
  group: { gap: 8 }, rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, textBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32, paddingHorizontal: 6 },
  chipRow: { height: 56, flexShrink: 0, marginVertical: -8 }, chips: { gap: 8, alignItems: 'center' },
  thumb: { width: 72, height: 44, flexShrink: 0, borderRadius: 12, overflow: 'hidden', borderWidth: 2, borderColor: c.border, alignItems: 'center', justifyContent: 'flex-end', backgroundColor: c.heroShade }, thumbOn: { borderColor: c.gold }, thumbImage: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, width: '100%', height: '100%', opacity: 0.8 },
  chip: { height: 36, flexShrink: 0, paddingHorizontal: 14, justifyContent: 'center', alignItems: 'center', borderRadius: 12, backgroundColor: c.paper, borderWidth: 2, borderColor: c.paperBorder }, chipOn: { backgroundColor: c.gold, borderColor: c.gold },
  captionHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  optionsRow: { flexDirection: 'row', gap: 10 }, switchRow: { flexDirection: 'row', gap: 8 }, switchItem: { flex: 1, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, padding: 10, borderRadius: 16, backgroundColor: c.paper, borderWidth: 1, borderColor: c.paperBorder },
  hint: { flexDirection: 'row', gap: 6, alignItems: 'center' },
}));
