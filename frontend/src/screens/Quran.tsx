import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, ScrollView, TextInput, View, ViewToken, useWindowDimensions, type FlatListProps } from 'react-native';
import Slider from '@react-native-community/slider';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { useApp, useNav } from '@/src/AppContext';
import { hasPro } from '@/src/pro';
import { useAmbient } from '@/src/ambient';
import { useRecitation, useRecitationTime, type RecitationStatus, type RecitationTrack } from '@/src/recitation';
import { api, readCachedResponse } from '@/src/api';
import { fontFor, makeStyles, useTheme } from '@/src/theme';
import { Art, Badge, Card, Icon, Page, Paper, Status, T, Tap, Toggle } from '@/src/components/ui';
import { GuideSpotlight, type SpotRect } from '@/src/components/GuideSpotlight';
import { getQuranGuide, isReaderOpen, markReaderOpen, setQuranGuide, useQuranGuide } from '@/src/quran-guide';
import { translate, useI18n, type Lang } from '@/src/i18n';
import { screenText } from '@/src/screenText';
import { downloadSurah, getDownloadedSurah, loadBookmarks, readDownloads, removeDownloadedSurah, setBookmark, type QuranBookmark, type QuranDownload } from '@/src/quranOffline';
import { TabSwipeNativeControl } from '@/src/tab-swipe';
import { SURAHS, type SurahInfo } from '@/src/quran-surahs';
import { QUIET_SCROLL } from '@/src/scroll';
import { useTabOnScreen, useWarmCount, useWarming } from '@/src/warm-stage';
import { DEFAULT_QARI_ID, LAST_SURAH, audioClock, isAlafasy, orderQari, pickQari, qariFolder } from '@/src/quran-qari';

const ARABIC_FONT_SIZES = { small: 24, medium: 28, large: 34 } as const;
type ArabicFontSize = keyof typeof ARABIC_FONT_SIZES;
type AudioOption = { id: string; label: string; url: string };
const IDLE_AUDIO: RecitationStatus = { playing: false, duration: 0, error: null };
const READER_VIEWABILITY_CONFIG = { itemVisiblePercentThreshold: 50 };
/** A verse row is ~4 text views: the reader builds a few on open, then a few per batch (it built 12 at once). */
const READER_FIRST_ROWS = 5; const READER_BATCH = 4;
/** Verses added above per step when a surah opened mid-way is scrolled up. */
const EARLIER_STEP = 10; const KEEP_VISIBLE = { minIndexForVisible: 0 };

/** Surah/verse number inside a Rub el Hizb (two crossed squares), the classic Mushaf marker. */
function HizbNumber({ n, size = 40 }: { n: number | string; size?: number }) {
  const s = useStyles(); const { colors } = useTheme();
  const side = Math.round(size * 0.72);
  const square = [s.hizbSquare, { width: side, height: side, borderRadius: Math.round(side * 0.14) }];
  return <View style={[s.hizb, { width: size, height: size }]}>
    <View style={square} /><View style={[square, { transform: [{ rotate: '45deg' }] }]} />
    <T size={String(n).length > 2 ? 10 : 12} weight="800" color={colors.brandDeep}>{n}</T>
  </View>;
}

const formatAudioTime = audioClock;

// equran.id names each reciter only in the audio link (".../audio-full/Abdurrahman-as-Sudais/001.mp3").
// Every reciter is shown by name: numbered labels hid that "Qari 05" was Alafasy and looked like a gap.
const QARI_NAMES: Record<string, string> = {
  'Abdullah-Al-Juhany': 'Abdullah Al-Juhany', 'Abdul-Muhsin-Al-Qasim': 'Abdul Muhsin Al-Qasim', 'Abdurrahman-as-Sudais': 'Abdurrahman As-Sudais',
  'Ibrahim-Al-Dossari': 'Ibrahim Al-Dossari', 'Yasser-Al-Dosari': 'Yasser Al-Dosari',
};
export function qariName(id: string, url: string, lang: Lang): string {
  const folder = qariFolder(url);
  if (isAlafasy(id, url)) return translate('ui2.quran.alafasy', undefined, lang);
  if (QARI_NAMES[folder]) return QARI_NAMES[folder];
  if (folder) return decodeURIComponent(folder).replace(/-/g, ' ');
  return translate('ui2.quran.qariN', { n: id.padStart(2, '0') }, lang);
}

function audioOptions(data: any, lang: Lang): AudioOption[] {
  return orderQari(Object.entries(data?.audioFull || {})
    .filter(([, url]) => typeof url === 'string' && !!url)
    .map(([id, url]) => ({ id, label: qariName(id, String(url), lang), url: String(url) })));
}

function quranExtras(lang: string) {
  if (lang === 'en') return { bookmarks: 'My bookmarks', bookmarksEmpty: 'No verses saved yet.', bookmarkAdded: 'Verse saved to bookmarks.', bookmarkRemoved: 'Verse bookmark removed.', removeBookmark: 'Remove bookmark', downloads: 'Offline downloads', downloadsEmpty: 'No surahs saved offline yet.', savedOffline: 'Saved offline', removeDownload: 'Remove download', saveOffline: 'Save offline', downloadNeedsPro: 'Offline saving is a Pro feature. Start the free trial first.', downloaded: 'Surah saved for offline reading.', downloadFailed: 'The surah could not be saved offline.', downloadRemoved: 'Surah download removed.', verse: 'verse', versePlural: 'verses', arabicSize: 'Arabic size', fontSizes: { small: 'Small', medium: 'Medium', large: 'Large' }, qari: 'Reciter', offlineUnavailable: 'Surah is not available offline.' };
  if (lang === 'ms') return { bookmarks: 'Penanda saya', bookmarksEmpty: 'Belum ada ayat yang disimpan.', bookmarkAdded: 'Ayat disimpan ke penanda.', bookmarkRemoved: 'Penanda ayat dipadam.', removeBookmark: 'Padam penanda', downloads: 'Muat turun luar talian', downloadsEmpty: 'Belum ada surah yang disimpan luar talian.', savedOffline: 'Disimpan luar talian', removeDownload: 'Padam muat turun', saveOffline: 'Simpan luar talian', downloadNeedsPro: 'Simpan luar talian ialah ciri Pro. Mulakan percubaan percuma dahulu.', downloaded: 'Surah disimpan untuk bacaan luar talian.', downloadFailed: 'Surah belum dapat disimpan luar talian.', downloadRemoved: 'Muat turun surah dipadam.', verse: 'ayat', versePlural: 'ayat', arabicSize: 'Saiz Arab', fontSizes: { small: 'Kecil', medium: 'Sederhana', large: 'Besar' }, qari: 'Qari', offlineUnavailable: 'Surah belum tersedia luar talian.' };
  if (lang === 'ar') return { bookmarks: 'علاماتي', bookmarksEmpty: 'لم تحفظ آيات بعد.', bookmarkAdded: 'تم حفظ الآية.', bookmarkRemoved: 'تم حذف علامة الآية.', removeBookmark: 'حذف العلامة', downloads: 'تنزيلات دون اتصال', downloadsEmpty: 'لم تحفظ سور بعد.', savedOffline: 'محفوظ دون اتصال', removeDownload: 'حذف التنزيل', saveOffline: 'حفظ دون اتصال', downloadNeedsPro: 'الحفظ دون اتصال ميزة Pro. ابدأ التجربة المجانية أولاً.', downloaded: 'تم حفظ السورة للقراءة دون اتصال.', downloadFailed: 'تعذر حفظ السورة دون اتصال.', downloadRemoved: 'تم حذف تنزيل السورة.', verse: 'آية', versePlural: 'آيات', arabicSize: 'حجم العربية', fontSizes: { small: 'صغير', medium: 'متوسط', large: 'كبير' }, qari: 'القارئ', offlineUnavailable: 'السورة غير متاحة دون اتصال.' };
  return { bookmarks: 'Bookmark saya', bookmarksEmpty: 'Belum ada ayat yang disimpan.', bookmarkAdded: 'Ayat disimpan ke bookmark.', bookmarkRemoved: 'Bookmark ayat dihapus.', removeBookmark: 'Hapus bookmark', downloads: 'Unduhan offline', downloadsEmpty: 'Belum ada surah yang disimpan offline.', savedOffline: 'Tersimpan offline', removeDownload: 'Hapus unduhan', saveOffline: 'Simpan offline', downloadNeedsPro: 'Simpan offline adalah fitur Pro. Mulai uji coba gratis terlebih dahulu.', downloaded: 'Surah tersimpan untuk dibaca offline.', downloadFailed: 'Surah belum dapat disimpan offline.', downloadRemoved: 'Unduhan surah dihapus.', verse: 'ayat', versePlural: 'ayat', arabicSize: 'Ukuran Arab', fontSizes: { small: 'Kecil', medium: 'Sedang', large: 'Besar' }, qari: 'Qari', offlineUnavailable: 'Surah belum tersedia offline.' };
}

function downloadStatusLabel(status: QuranDownload['status'], lang: string) {
  const labels: Record<string, Record<QuranDownload['status'], string>> = {
    id: { downloading: 'Mengunduh…', saved: 'Tersimpan offline', failed: 'Gagal · coba lagi' },
    en: { downloading: 'Downloading…', saved: 'Saved offline', failed: 'Failed · try again' },
    ms: { downloading: 'Memuat turun…', saved: 'Disimpan luar talian', failed: 'Gagal · cuba lagi' },
    ar: { downloading: 'جارٍ التنزيل…', saved: 'محفوظ دون اتصال', failed: 'فشل · حاول مجددًا' },
  };
  return (labels[lang] || labels.id)[status];
}

function BookmarkList({ bookmarks, surahs, onOpen, onRemove, tx }: { bookmarks: QuranBookmark[]; surahs: any[]; onOpen: (item: QuranBookmark) => void; onRemove: (item: QuranBookmark) => void; tx: any }) {
  return <Card testID="quran-bookmarks-panel" style={{ gap: 8 }}>
    <T size={14} weight="800">{tx.bookmarks}</T>
    {!bookmarks.length && <T size={11} muted>{tx.bookmarksEmpty}</T>}
    {bookmarks.map(item => {
      const surah = surahs.find(value => value.nomor === item.surah);
      return <View key={`${item.surah}:${item.verse}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 }}>
        <Tap testID={`quran-bookmark-${item.surah}-${item.verse}-open`} style={{ flex: 1, gap: 2 }} onPress={() => onOpen(item)}>
          <T size={13} weight="700">{surah?.namaLatin || translate('ui2.quran.surahN', { n: item.surah })} · {tx.verse} {item.verse}</T>
          {surah?.arti && <T size={10} muted>{surah.arti}</T>}
        </Tap>
        <Tap testID={`quran-bookmark-${item.surah}-${item.verse}-remove`} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }} onPress={() => onRemove(item)} accessibilityLabel={tx.removeBookmark}><Icon name="trash-outline" size={18} /></Tap>
      </View>;
    })}
  </Card>;
}

function DownloadList({ downloads, onOpen, onRemove, tx, lang }: { downloads: QuranDownload[]; onOpen: (item: QuranDownload) => void; onRemove: (item: QuranDownload) => void; tx: any; lang: string }) {
  return <Card testID="quran-downloads-panel" style={{ gap: 8 }}>
    <T size={14} weight="800">{tx.downloads}</T>
    {!downloads.length && <T size={11} muted>{tx.downloadsEmpty}</T>}
    {downloads.map(item => <View key={item.number} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 }}>
      <Tap testID={`quran-download-${item.number}-open`} style={{ flex: 1, gap: 2 }} onPress={() => item.status === 'saved' && onOpen(item)} disabled={item.status !== 'saved'}>
        <T size={13} weight="700">{item.name}</T><T size={10} muted>{item.verses ? `${item.verses} ${tx.versePlural} · ` : ''}{downloadStatusLabel(item.status, lang)}</T>
      </Tap>
      <Tap testID={`quran-download-${item.number}-remove`} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }} onPress={() => onRemove(item)} accessibilityLabel={tx.removeDownload}><Icon name="trash-outline" size={18} /></Tap>
    </View>)}
  </Card>;
}

type RowActions = { read: (surah: number) => void; save: (surah: number) => void };
/** One surah in the list. Memoised: typing in search or a download finishing redraws only the rows that changed. */
// Name, details and download state share one text view: each native text costs ~1.4 ms to create on the UI thread.
const SurahRow = memo(function SurahRow({ item, status, busy, tx, lang, actions, spot = false, rowRef }: { item: SurahInfo; status?: QuranDownload['status']; busy: boolean; tx: any; lang: string; actions: RowActions; spot?: boolean; rowRef?: React.Ref<View> }) {
  const s = useStyles(); const { colors } = useTheme();
  const failed = status === 'failed';
  return <View ref={rowRef} collapsable={false} style={[s.surahRow, spot && s.surahSpot]}><Tap testID={`surah-${item.nomor}-button`} onPress={() => actions.read(item.nomor)} style={s.surahMain}><HizbNumber n={item.nomor} /><View style={{ flex: 1 }}><T size={15} weight="700">{item.namaLatin}{'\n'}<T size={10} muted>{item.arti} · {item.jumlahAyat} {tx.verses} · {item.tempatTurun === 'Mekah' ? tx.makki : tx.madani}</T>{status ? <T size={9} color={failed ? colors.error : busy ? colors.muted : colors.success}>{'\n'}{downloadStatusLabel(status, lang)}</T> : null}</T></View><T arabic size={22} color={colors.brandTertiary}>{item.nama}</T></Tap><Tap testID={`surah-${item.nomor}-download-button`} style={s.downloadButton} onPress={() => actions.save(item.nomor)} disabled={busy} accessibilityLabel={status ? downloadStatusLabel(status, lang) : tx.saveOffline}>{busy || failed ? <Icon name={busy ? 'hourglass-outline' : 'alert-circle-outline'} size={19} color={failed ? colors.error : colors.brandDeep} /> : <Art name={status === 'saved' ? 'checkmark-circle' : 'cloud-download'} size={24} />}</Tap></View>;
});

/** Stages the warm-up gives Al-Qur'an (app/index.tsx): one per surah row, plus the parts of the page above the list. */
export const SURAH_LIST_STAGES = SURAHS.length + 8;
const NO_BOOKMARKS: QuranBookmark[] = [];
const NO_DOWNLOADS: QuranDownload[] = [];
const surahKey = (item: SurahInfo) => String(item.nomor);

/**
 * The surah list. Building a row costs ~10 ms of native view creation on the UI thread (~25 ms with its layout and
 * drawing), so rows are built once and then stay: a window this wide never unmounts them, and scrolling only moves
 * views that already exist. Clipping is off (FlatList turns it on by default on Android): it recomputes and
 * detaches/re-attaches rows on every scroll step.
 * While the tab warms up (src/warm-stage.tsx) the list grows one row per stage, so each frame builds a single row
 * and growth stops while a finger is on the screen. FlatList's own batches kept going under a finger (two rows a
 * frame, 47-78 ms), and stopped for good once the tab was put away, leaving ~60 rows for the first visit.
 */
function SurahList({ items, ...props }: { items: SurahInfo[] } & Omit<FlatListProps<SurahInfo>, 'data'>) {
  const warming = useWarming();
  const count = useWarmCount(items.length, 1);
  const data = useMemo(() => count < items.length ? items.slice(0, count) : items, [items, count]);
  return <FlatList testID="quran-surah-list" data={data} keyExtractor={surahKey} showsVerticalScrollIndicator={false}
    initialNumToRender={warming ? 1 : 8} maxToRenderPerBatch={warming ? 1 : 4} updateCellsBatchingPeriod={warming ? 16 : 50} windowSize={41} removeClippedSubviews={false}
    {...props} />;
}

export function Quran() {
  const { read, settings, user, go, notify } = useApp(); const s = useStyles(); const { colors, scheme } = useTheme();
  const { lang, t } = useI18n(); const tx = useMemo(() => ({ ...quranExtras(lang), ...screenText(lang).quran }) as any, [lang]);
  const guide = useQuranGuide();
  // This tab stays mounted and laid out while another one is shown (app/index.tsx), so the guide and the search field
  // act only while it is on screen.
  const onScreen = useTabOnScreen(); const searchRef = useRef<TextInput>(null);
  // Step 1 of the guide spotlights the Al-Fatihah row (like the sound button in step 2) once the list has its place.
  const fatihahRef = useRef<View>(null); const [pickSpot, setPickSpot] = useState<SpotRect | null>(null);
  useEffect(() => {
    if (guide !== 'pick' || !onScreen) return undefined;
    const timer = setTimeout(() => fatihahRef.current?.measureInWindow((x, y, width, height) => { if (width > 0) setPickSpot({ x, y, width, height }); }), 450);
    return () => clearTimeout(timer);
  }, [guide, onScreen]);
  // "Lewati" skips only the pick: whichever surah is opened next still gets step 2 (the calm sounds button).
  const endPick = () => { setPickSpot(null); setQuranGuide('sound'); };
  // Opening Al-Fatihah from the spotlight moves the guide on to step 2 before the reader opens.
  const openFatihah = () => { setPickSpot(null); setQuranGuide('sound'); read(1); };
  // Leaving the list without opening a surah ends the guide (opening one moves it to the reader step first).
  useEffect(() => {
    if (!onScreen) return undefined;
    const input = searchRef.current;
    return () => { input?.blur(); setTimeout(() => { const g = getQuranGuide(); if (g === 'pick' || (g === 'sound' && !isReaderOpen())) setQuranGuide(null); }, 0); };
  }, [onScreen]);
  const [search, setSearch] = useState(''); const [filter, setFilter] = useState('Semua');
  const [panel, setPanel] = useState<'bookmarks' | 'downloads' | null>(null); const [downloading, setDownloading] = useState<number | null>(null);
  const bookmarksQuery = useQuery({ queryKey: ['quran-bookmarks', user?.user_id], enabled: !!user, queryFn: () => loadBookmarks(user.user_id) });
  const downloadsQuery = useQuery({ queryKey: ['quran-downloads', user?.user_id], enabled: !!user, queryFn: () => readDownloads(user.user_id) });
  const queryClient = useQueryClient();
  const items = useMemo(() => {
    const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
    const term = normalize(search); const lower = search.toLowerCase();
    return SURAHS.filter(q => (normalize(q.namaLatin).includes(term) || q.arti.toLowerCase().includes(lower) || String(q.nomor) === search) && (filter === 'Semua' || (filter === 'Makkiyah' ? q.tempatTurun === 'Mekah' : q.tempatTurun === 'Madinah')));
  }, [search, filter]);
  const filterLabel = (v: string) => v === 'Semua' ? tx.filterAll : v === 'Makkiyah' ? tx.makki : tx.madani;
  const bookmarks: QuranBookmark[] = bookmarksQuery.data || NO_BOOKMARKS;
  const downloads: QuranDownload[] = downloadsQuery.data || NO_DOWNLOADS;
  const toggleBookmark = async (item: QuranBookmark, enabled: boolean) => {
    if (!user) return;
    try { const next = await setBookmark(user.user_id, item, enabled); queryClient.setQueryData(['quran-bookmarks', user.user_id], next); notify(enabled ? tx.bookmarkAdded : tx.bookmarkRemoved); }
    catch (error: any) { notify(error.message); }
  };
  const saveSurahOffline = async (number: number) => {
    if (!hasPro(settings)) { notify(tx.downloadNeedsPro); go('pro'); return; }
    if (!user || downloading !== null) return;
    setDownloading(number);
    try { const item = await downloadSurah(user.user_id, number); queryClient.setQueryData(['quran-downloads', user.user_id], [item, ...downloads.filter(value => value.number !== number)]); notify(tx.downloaded); }
    catch (error: any) { if (user) queryClient.setQueryData(['quran-downloads', user.user_id], await readDownloads(user.user_id)); notify(error.message || tx.downloadFailed); }
    finally { setDownloading(null); }
  };
  // The rows get one stable pair of actions that always calls the latest handlers, so they stay memoised.
  const latest = useRef({ read, save: saveSurahOffline });
  useEffect(() => { latest.current = { read, save: saveSurahOffline }; });
  const [rowActions] = useState<RowActions>(() => ({ read: number => latest.current.read(number), save: number => void latest.current.save(number) }));
  // One function for every render that changes nothing in the rows: the list then skips its 114 cells (this tab
  // re-renders with the app even while another tab is shown).
  const renderSurah = useCallback(({ item }: { item: SurahInfo }) => {
    const status = downloads.find(value => value.number === item.nomor)?.status;
    return <SurahRow item={item} status={status} busy={downloading === item.nomor || status === 'downloading'} tx={tx} lang={lang} actions={rowActions} spot={guide === 'pick' && item.nomor === 1} rowRef={item.nomor === 1 ? fatihahRef : undefined} />;
  }, [downloads, downloading, tx, lang, rowActions, guide]);
  const removeDownload = async (item: QuranDownload) => { if (!user) return; await removeDownloadedSurah(user.user_id, item.number); queryClient.setQueryData(['quran-downloads', user.user_id], downloads.filter(value => value.number !== item.number)); notify(tx.downloadRemoved); };
  const listHeader = !search && filter === 'Semua' ? <View style={{ gap: 10 }}>
    <Tap testID="quran-continue-button" style={s.readingCard} onPress={() => read(settings.last_surah)}><LinearGradient colors={scheme === 'dark' ? [colors.solidStrong, colors.solid] : [colors.brandDeep, colors.solidStrong]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.readingBg} /><View style={{ flex: 1, gap: 6 }}><T size={10} weight="700" color={colors.heroMuted}>{tx.eyebrow}</T><T size={18} weight="800" color={colors.heroInk}>{settings.last_verse > 1 ? tx.continueReading : tx.startBismillah}</T><T size={12} color={colors.heroMuted}>{settings.last_verse > 1 ? tx.surahVerse(settings.last_surah, settings.last_verse) : tx.fullList}</T></View><View style={s.bookArt}><Art name="book" size={50} /></View></Tap>
    <View style={s.readerShortcuts}><Tap testID="quran-bookmarks-button" style={s.shortcut} onPress={() => setPanel(panel === 'bookmarks' ? null : 'bookmarks')}><Art name="bookmark" size={24} /><T size={11} weight="700" color={colors.onActionSoft}>{tx.bookmarks} ({bookmarks.length})</T></Tap><Tap testID="quran-downloads-button" style={s.shortcut} onPress={() => setPanel(panel === 'downloads' ? null : 'downloads')}><Art name="cloud-download" size={24} /><T size={11} weight="700" color={colors.onActionSoft}>{tx.downloads} ({downloads.length})</T></Tap></View>
    {panel === 'bookmarks' && <BookmarkList bookmarks={bookmarks} surahs={SURAHS} onOpen={item => read(item.surah, item.verse)} onRemove={item => void toggleBookmark(item, false)} tx={tx} />}
    {panel === 'downloads' && <DownloadList downloads={downloads} onOpen={item => read(item.number)} onRemove={item => void removeDownload(item)} tx={tx} lang={lang} />}
  </View> : null;
  // The guide never adds to the list header: inserting and removing a card there made React reuse the header's views
  // with new styles, and on Android the bookmark/download row kept a stale width (the download button slid off screen).
  const header = listHeader;
  const fatihah = SURAHS[0];
  return <Page title={tx.title} subtitle={tx.subtitle} scroll={false}>
    <View style={s.search}><Icon name="search-outline" color={colors.muted} size={20} /><TextInput ref={searchRef} testID="quran-search-input" placeholder={tx.searchPlaceholder} placeholderTextColor={colors.muted} value={search} onChangeText={setSearch} style={s.searchInput} />{search !== '' && <Tap testID="quran-search-clear-button" style={s.smallButton} onPress={() => setSearch('')}><Icon name="close" size={18} /></Tap>}</View>
    <View style={s.chipRow}><TabSwipeNativeControl><ScrollView scrollEventThrottle={QUIET_SCROLL} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipContent}>{['Semua', 'Makkiyah', 'Madaniyah'].map(value => <Tap testID={`quran-filter-${value.toLowerCase()}`} key={value} onPress={() => setFilter(value)} style={[s.chip, filter === value && s.chipActive]} accessibilityState={{ selected: filter === value }}><T size={12} weight={filter === value ? '800' : '600'} color={filter === value ? colors.goldInk : colors.onPaper}>{filterLabel(value)}</T></Tap>)}</ScrollView></TabSwipeNativeControl></View>
    {/* The surah list ships with the app: it opens at once, offline too, with no loading step. A short
        first batch is drawn and the rest follows in small batches, so the tab switch stays quick. */}
    <SurahList items={items} extraData={guide} contentContainerStyle={s.list} ListHeaderComponent={header} renderItem={renderSurah}
      ListEmptyComponent={<Card><T testID="quran-empty-state" muted style={{ textAlign: 'center' }}>{tx.empty}</T></Card>}
      ListFooterComponent={<T size={10} muted style={s.source}>{tx.listSource}</T>} />
    {onScreen && guide === 'pick' && pickSpot && <GuideSpotlight rect={pickSpot} step={t('ui10.guide.step', { n: 1 })} text={t('ui10.guide.pick')} okLabel={t('ui10.guide.skip')} onClose={endPick} onPress={openFatihah}>
      <View testID="quran-guide-pick" style={[s.surahRow, s.surahSpot, { flex: 1 }]}><View style={s.surahMain}><HizbNumber n={fatihah.nomor} /><View style={{ flex: 1 }}><T size={15} weight="700">{fatihah.namaLatin}{'\n'}<T size={10} muted>{fatihah.arti} · {fatihah.jumlahAyat} {tx.verses}</T></T></View><T arabic size={22} color={colors.brandTertiary}>{fatihah.nama}</T></View></View>
    </GuideSpotlight>}
  </Page>;
}

function ReaderContent({ data }: { data: any }) {
  const { settings, updateSettings, updateReadingProgress, user, notify, setModal, go } = useApp(); const { surah, readerVerse } = useNav(); const { active } = useAmbient(); const playing: string[] = active; const s = useStyles(); const { colors } = useTheme();
  const { lang, t } = useI18n(); const tx = { ...quranExtras(lang), ...screenText(lang).quran } as any; const queryClient = useQueryClient();
  const listRef = useRef<FlatList>(null); const trackedProgress = useRef(`${settings.last_surah}:${settings.last_verse}`);
  const bookmarksQuery = useQuery({ queryKey: ['quran-bookmarks', user?.user_id], enabled: !!user, queryFn: () => loadBookmarks(user.user_id) });
  const downloadsQuery = useQuery({ queryKey: ['quran-downloads', user?.user_id], enabled: !!user, queryFn: () => readDownloads(user.user_id) });
  const bookmarkKeys = useMemo(() => new Set((bookmarksQuery.data || []).map(item => `${item.surah}:${item.verse}`)), [bookmarksQuery.data]);
  const downloads: QuranDownload[] = downloadsQuery.data || [];
  // Opened at a saved or chosen verse, the list starts at that verse. It used to build every verse before it and then
  // jump (resuming Al-Baqarah at 62: 190 + 54 + 129 ms frames, worse further in). Earlier verses are added ten at a time
  // as you scroll up, and the verse on screen stays where it is (maintainVisibleContentPosition).
  const [start, setStart] = useState(() => Math.max(0, readerVerse ? Math.min(readerVerse, data.ayat.length) - 1 : settings.last_surah === surah && settings.last_verse > 1 ? Math.min(settings.last_verse, data.ayat.length) - 1 : 0));
  const [keepVisible] = useState(() => (start > 0 ? KEEP_VISIBLE : undefined));
  const [showEarlier] = useState(() => () => setStart(first => Math.max(0, first - EARLIER_STEP)));
  const verses = useMemo(() => (start > 0 ? data.ayat.slice(start) : data.ayat), [data.ayat, start]);
  const options = useMemo(() => audioOptions(data, lang), [data, lang]);
  // Alafasy until the user picks another reciter; changeQari saves the pick, which is kept from then on.
  const selected = pickQari(options, settings.quran_qari_id);
  const [selectedQari, setSelectedQari] = useState(selected?.id || settings.quran_qari_id || DEFAULT_QARI_ID);
  const [downloading, setDownloading] = useState(false);
  const arabicSize = (settings.quran_font_size || 'medium') as ArabicFontSize;
  // Murottal belongs to the app, not to this page: it keeps playing after going back, and the bar at the top of
  // every screen can pause or stop it. This page shows its progress while this surah and reciter are loaded.
  const recitation = useRecitation();
  const currentAudio = options.find(item => item.id === selectedQari) || selected;
  const trackFor = (audio: AudioOption): RecitationTrack => ({ surah, name: data.namaLatin, qariId: audio.id, qari: audio.label, url: audio.url });
  const loaded = !!currentAudio && recitation.track?.url === currentAudio.url;
  const recitationStatus = loaded ? recitation.status : IDLE_AUDIO;
  useEffect(() => { if (loaded && recitation.status.error) notify(tx.audioError); }, [loaded, recitation.status.error, notify, tx.audioError]);
  // A new reciter for the surah that is loaded replaces it, paused; another surah keeps playing until Play here.
  const changeQari = (id: string) => { setSelectedQari(id); void updateSettings({ quran_qari_id: id }); const audio = options.find(item => item.id === id); const loadedTrack = recitation.track; if (audio && loadedTrack && loadedTrack.surah === surah && loadedTrack.url !== audio.url) recitation.load(trackFor(audio)); };
  const play = () => { if (!currentAudio) return notify(tx.audioUnavailable); if (recitationStatus.playing) recitation.pause(); else { if (loaded && recitationStatus.duration > 0 && recitation.position() >= recitationStatus.duration - 0.5) recitation.seekTo(0); recitation.play(trackFor(currentAudio)); } };
  const bookmarksToggle = async (verse: number) => { if (!user) return; const item = { surah, verse }; const enabled = !bookmarkKeys.has(`${surah}:${verse}`); try { const next = await setBookmark(user.user_id, item, enabled); queryClient.setQueryData(['quran-bookmarks', user.user_id], next); notify(enabled ? tx.bookmarkAdded : tx.bookmarkRemoved); } catch (error: any) { notify(error.message); } };
  const saveOffline = async () => { if (!hasPro(settings)) { notify(tx.downloadNeedsPro); go('pro'); return; } if (!user || downloading) return; setDownloading(true); try { const item = await downloadSurah(user.user_id, surah); queryClient.setQueryData(['quran-downloads', user.user_id], [item, ...downloads.filter(value => value.number !== surah)]); notify(tx.downloaded); } catch (error: any) { if (user) queryClient.setQueryData(['quran-downloads', user.user_id], await readDownloads(user.user_id)); notify(error.message || tx.downloadFailed); } finally { setDownloading(false); } };
  // FlatList refuses a new onViewableItemsChanged after mount, so it gets one stable function that
  // forwards to the latest handler.
  const viewHandler = useRef<(items: ViewToken[]) => void>(() => {});
  useEffect(() => {
    viewHandler.current = viewableItems => {
      const verse = viewableItems.find(item => item.isViewable !== false && item.item?.nomorAyat)?.item?.nomorAyat;
      if (!verse) return;
      const progressKey = `${surah}:${verse}`;
      if (trackedProgress.current === progressKey) return;
      trackedProgress.current = progressKey;
      updateReadingProgress(surah, verse);
    };
  }, [surah, updateReadingProgress]);
  const [onViewableItemsChanged] = useState(() => ({ viewableItems }: { viewableItems: ViewToken[] }) => viewHandler.current(viewableItems));
  const viewabilityConfig = READER_VIEWABILITY_CONFIG;
  const [panelOpen, setPanelOpen] = useState(false);
  const duration = recitationStatus.duration || 0;
  const { width: windowWidth } = useWindowDimensions();
  const controlsPad = windowWidth < 380 ? 16 : 22;
  const translationSwitch = <View style={s.switchLabel}><T size={11} muted>{tx.translation}</T><Toggle testID="reader-translation-switch" value={settings.translation} onValueChange={(value) => updateSettings({ translation: value })} /></View>;
  const latinSwitch = <View style={s.switchLabel}><T size={11} muted>{tx.latin}</T><Toggle testID="reader-latin-switch" value={settings.latin} onValueChange={(value) => updateSettings({ latin: value })} /></View>;
  const ambientOn = playing.length > 0;
  const ambientArt = <Art name={playing.includes('cat') && !playing.includes('rain') ? 'cat' : 'rain'} size={26} />;
  const ambientButton = <Tap testID="reader-ambient-button" style={[s.toolButton, ambientOn && s.toolButtonOn]} onPress={() => setModal({ type: 'ambient' })} accessibilityLabel={tx.ambientLabel}>{ambientArt}</Tap>;
  // Step 2 of the guide: spotlight the calm sounds button once the toolbar has its place on screen.
  const guide = useQuranGuide(); const ambientRef = useRef<View>(null); const [spot, setSpot] = useState<SpotRect | null>(null);
  useEffect(() => {
    if (guide !== 'sound') return undefined;
    const timer = setTimeout(() => ambientRef.current?.measureInWindow((x, y, width, height) => { if (width > 0) setSpot({ x, y, width, height }); }), 450);
    return () => clearTimeout(timer);
  }, [guide]);
  const endGuide = () => setQuranGuide(null);
  const downloadButton = (() => { const saved = downloads.find(item => item.number === surah); const failed = saved?.status === 'failed'; const busy = downloading || saved?.status === 'downloading'; return <Tap testID="reader-download-button" style={s.panelButton} onPress={() => void saveOffline()} disabled={busy} accessibilityLabel={saved ? downloadStatusLabel(saved.status, lang) : tx.saveOffline}><Icon name={busy ? 'hourglass-outline' : failed ? 'alert-circle-outline' : saved?.status === 'saved' ? 'checkmark-circle' : hasPro(settings) ? 'cloud-download-outline' : 'lock-closed-outline'} size={17} color={failed ? colors.error : saved?.status === 'saved' ? colors.success : colors.onActionSoft} /><T size={11} weight="800" color={colors.onActionSoft}>{saved ? downloadStatusLabel(saved.status, lang) : tx.saveOffline}</T></Tap>; })();
  return <>
    {guide === 'sound' && spot && <GuideSpotlight rect={spot} step={t('ui10.guide.step', { n: 2 })} text={t('ui10.guide.sound')} okLabel={t('ui10.guide.ok')} onClose={endGuide}
      onPress={() => { endGuide(); setModal({ type: 'ambient' }); }}><View style={[s.toolButton, ambientOn && s.toolButtonOn, { flex: 1 }]}>{ambientArt}</View></GuideSpotlight>}
    {/* One slim bar keeps the page for reading; everything else folds into the "Aa" panel. */}
    <View style={[s.toolbar, { marginHorizontal: controlsPad }]}>
      <Tap testID="reader-audio-button" style={s.playCircle} onPress={play} accessibilityLabel={recitationStatus.playing ? tx.pause : tx.murottal}><Icon name={recitationStatus.playing ? 'pause' : 'play'} size={20} color={colors.onAction} /></Tap>
      <View style={s.toolbarMid}>
        <T size={11} weight="800" numberOfLines={1}>{recitationStatus.playing ? tx.pause : tx.murottal}{currentAudio ? ` · ${currentAudio.label}` : ''}</T>
        {currentAudio ? <ReaderProgress loaded={loaded} duration={duration} /> : <T size={10} muted numberOfLines={1}>{tx.audioUnavailable}</T>}
      </View>
      <View ref={ambientRef} collapsable={false}>{ambientButton}</View>
      <Tap testID="reader-settings-toggle" style={[s.toolButton, s.aaButton, panelOpen && s.toolButtonOn]} onPress={() => setPanelOpen(open => !open)} accessibilityLabel={t('ui9.quran.settings')} accessibilityState={{ expanded: panelOpen }}><T size={13} weight="800" color={panelOpen ? colors.goldInk : colors.onActionSoft}>Aa</T><Icon name={panelOpen ? 'chevron-up' : 'chevron-down'} size={13} color={panelOpen ? colors.goldInk : colors.onActionSoft} /></Tap>
    </View>
    {panelOpen && <View testID="reader-settings-panel" style={[s.panel, { marginHorizontal: controlsPad }]}>
      <View style={s.panelRow}>{translationSwitch}{latinSwitch}</View>
      <View style={s.panelRow}><T size={11} muted style={s.panelLabel}>{tx.arabicSize}</T>{(Object.keys(ARABIC_FONT_SIZES) as ArabicFontSize[]).map(size => <Tap key={size} testID={`reader-font-size-${size}`} onPress={() => updateSettings({ quran_font_size: size })} style={[s.fontChip, arabicSize === size && s.fontChipActive]} accessibilityState={{ selected: arabicSize === size }}><T size={11} weight={arabicSize === size ? '800' : '600'} color={arabicSize === size ? colors.goldInk : colors.onPaper}>{tx.fontSizes[size]}</T></Tap>)}</View>
      {options.length > 0 && <View style={s.qariRow}><T size={11} muted>{tx.qari}</T><ScrollView scrollEventThrottle={QUIET_SCROLL} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.qariContent}>{options.map(option => <Tap key={option.id} testID={`reader-qari-${option.id}`} onPress={() => changeQari(option.id)} style={[s.qariChip, currentAudio?.id === option.id && s.qariChipActive]} accessibilityState={{ selected: currentAudio?.id === option.id }}><T size={10} weight={currentAudio?.id === option.id ? '800' : '600'} color={currentAudio?.id === option.id ? colors.goldInk : colors.onPaper}>{option.label}</T></Tap>)}</ScrollView></View>}
      <View style={s.panelRow}>{downloadButton}<View style={{ flex: 1 }} /><Tap testID="reader-settings-close" style={s.panelClose} onPress={() => setPanelOpen(false)}><Icon name="chevron-up" size={14} color={colors.brandDeep} /><T size={11} weight="700" color={colors.brandDeep}>{t('ui9.quran.hide')}</T></Tap></View>
    </View>}
    <FlatList ref={listRef} testID="reader-verse-list" data={verses} keyExtractor={item => String(item.nomorAyat)} showsVerticalScrollIndicator={false} contentContainerStyle={s.list} initialNumToRender={READER_FIRST_ROWS} maxToRenderPerBatch={READER_BATCH} viewabilityConfig={viewabilityConfig} onViewableItemsChanged={onViewableItemsChanged}
      maintainVisibleContentPosition={keepVisible} onStartReached={start > 0 ? showEarlier : undefined} onStartReachedThreshold={0.6}
      ListHeaderComponent={start > 0 ? null : <Card style={s.readerHero}><Badge text={tx.ayatBadge(data.tempatTurun === 'Mekah' ? tx.makki : data.tempatTurun === 'Madinah' ? tx.madani : data.tempatTurun, data.jumlahAyat)} /><T arabic size={34} color={colors.brandTertiary}>{data.nama}</T><T size={20} weight="800">{data.namaLatin}</T><T muted size={12}>{data.arti}</T>{surah !== 1 && surah !== 9 && <T arabic size={24} style={{ textAlign: 'center', marginTop: 10 }}>بِسْمِ اللّٰهِ الرَّحْمٰنِ الرَّحِيْمِ</T>}</Card>}
      renderItem={({ item }) => { const bookmarked = bookmarkKeys.has(`${surah}:${item.nomorAyat}`); return <Paper testID={`verse-${item.nomorAyat}`} style={s.verse}><View style={s.verseTop}><View style={s.verseNumber}><HizbNumber n={item.nomorAyat} size={36} /><T size={10} paper muted weight="700">{data.namaLatin} · {surah}:{item.nomorAyat}</T></View><View style={s.verseActions}><Tap testID={`verse-${item.nomorAyat}-share-button`} style={s.smallButton} onPress={() => setModal({ type: 'share-verse', verse: { ...item, surah: data.namaLatin, number: surah } })}><Icon name="share-social-outline" size={18} color={colors.paperMuted} /></Tap><Tap testID={`verse-${item.nomorAyat}-bookmark-button`} style={s.smallButton} onPress={() => void bookmarksToggle(item.nomorAyat)}><Icon name={bookmarked ? 'bookmark' : 'bookmark-outline'} size={19} color={bookmarked ? colors.brandDeep : colors.paperMuted} /></Tap></View></View><T arabic paper size={ARABIC_FONT_SIZES[arabicSize]} testID={`verse-${item.nomorAyat}-arabic`} style={s.arabic}>{item.teksArab}</T>{settings.latin && item.teksLatin && <T paper testID={`verse-${item.nomorAyat}-latin`} size={12} weight="600" color={colors.brandDeep} style={s.latin}>{item.teksLatin}</T>}{settings.translation && <T paper muted testID={`verse-${item.nomorAyat}-translation`} size={13} style={s.translation}>{item.teksIndonesia}</T>}</Paper>; }} ListFooterComponent={<T muted size={10} style={s.source}>{tx.readerSource}</T>} />
  </>;
}

/**
 * The murottal clock and seek bar: the only part of the reader that changes every second while it plays, so the
 * verses above and below it are not redrawn with it.
 */
function ReaderProgress({ loaded, duration }: { loaded: boolean; duration: number }) {
  const recitation = useRecitation(); const time = useRecitationTime(); const s = useStyles(); const { colors } = useTheme();
  const [seekValue, setSeekValue] = useState<number | null>(null);
  const shown = seekValue ?? (loaded ? time : 0); const max = Math.max(duration, 1);
  return <View style={s.audioProgress}><T size={9} muted>{formatAudioTime(shown)}</T><Slider testID="reader-audio-seek" style={s.audioSlider} minimumValue={0} maximumValue={max} value={Math.min(shown, max)} onValueChange={(value: number) => setSeekValue(value)} onSlidingComplete={(value: number) => { if (loaded) recitation.seekTo(value); setSeekValue(null); }} minimumTrackTintColor={colors.brandPrimary} maximumTrackTintColor={colors.borderStrong} thumbTintColor={colors.brandTertiary} disabled={!duration} /><T size={9} muted>{formatAudioTime(duration)}</T></View>;
}

/**
 * Previous / next surah in the reader's header. Murottal that is playing this surah moves along, by the same
 * reciter, so listening goes on from surah to surah.
 */
function SurahSteps({ surah }: { surah: number }) {
  const { read } = useApp(); const recitation = useRecitation(); const s = useStyles(); const { colors } = useTheme(); const { t } = useI18n();
  const step = (dir: 1 | -1) => {
    const target = surah + dir;
    if (target < 1 || target > LAST_SURAH) return;
    if (recitation.track?.surah === surah && recitation.status.playing) recitation.skip(dir);
    read(target);
  };
  const first = surah <= 1; const last = surah >= LAST_SURAH;
  return <View style={s.surahSteps}>
    <Tap testID="reader-surah-prev" disabled={first} onPress={() => step(-1)} style={[s.surahStep, first && s.surahStepOff]} accessibilityLabel={t('ui10.now.prev')}><Icon name="play-skip-back" size={18} color={colors.onActionSoft} /></Tap>
    <Tap testID="reader-surah-next" disabled={last} onPress={() => step(1)} style={[s.surahStep, last && s.surahStepOff]} accessibilityLabel={t('ui10.now.next')}><Icon name="play-skip-forward" size={18} color={colors.onActionSoft} /></Tap>
  </View>;
}

export function Reader() {
  const { user } = useApp(); const { surah, readerVerse } = useNav();
  // Opening a surah during the guide moves it to step 2 (spotlight the calm sounds button); leaving ends it.
  useEffect(() => { markReaderOpen(true); if (getQuranGuide() === 'pick') setQuranGuide('sound'); return () => { markReaderOpen(false); if (getQuranGuide() === 'sound') setQuranGuide(null); }; }, []); const { lang } = useI18n(); const tx = { ...quranExtras(lang), ...screenText(lang).quran } as any;
  const path = `/quran/${surah}?lang=${lang}`;
  // A surah read before opens at once from the copy stored on the phone while the server answers.
  const [stored, setStored] = useState<{ path: string; data: any } | null>(null);
  useEffect(() => { let live = true; void readCachedResponse<any>(path).then(value => { if (live && value?.data) setStored({ path, data: value.data }); }); return () => { live = false; }; }, [path]);
  const query = useQuery({ queryKey: ['surah', surah, readerVerse, lang], queryFn: async () => { const cached = user ? await getDownloadedSurah(user.user_id, surah) : null; return cached || (await api(path)).data; },
    staleTime: 3600000, gcTime: 30 * 60000, placeholderData: stored?.path === path ? stored.data : undefined });
  return <Page title={query.data?.namaLatin || tx.readerTitle} subtitle={query.data || query.isLoading ? tx.readerSubtitle : tx.offlineUnavailable} right={<SurahSteps surah={surah} />} scroll={false}>{query.isLoading || query.error ? <Status loading={query.isLoading} error={query.error} retry={query.refetch} /> : <ReaderContent key={`${surah}:${readerVerse || ''}`} data={query.data} />}</Page>;
}

const useStyles = makeStyles(c => ({
  search: { marginHorizontal: 22, backgroundColor: c.paper, borderWidth: 1, borderColor: c.paperBorder, borderRadius: 16, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 10, height: 50 }, searchInput: { flex: 1, fontFamily: fontFor('500'), fontSize: 13, color: c.onSurface, height: 48, outlineWidth: 0 },
  chipRow: { height: 56, flexShrink: 0 }, chipContent: { paddingHorizontal: 22, alignItems: 'center', gap: 8 }, chip: { height: 36, flexShrink: 0, paddingHorizontal: 18, justifyContent: 'center', borderRadius: 12, backgroundColor: c.paper, borderWidth: 2, borderColor: c.paperBorder }, chipActive: { backgroundColor: c.gold, borderColor: c.gold },
  list: { paddingHorizontal: 22, paddingBottom: 28, gap: 10 }, readingCard: { padding: 20, borderRadius: 24, marginBottom: 0, flexDirection: 'row', alignItems: 'center', gap: 8, overflow: 'hidden' }, readingBg: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }, bookArt: { width: 64, height: 78, borderRadius: 22, backgroundColor: c.glassStrong, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-9deg' }] },
  readerShortcuts: { flexDirection: 'row', gap: 8 }, shortcut: { flex: 1, minHeight: 46, borderRadius: 16, backgroundColor: c.actionSoft, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 }, surahRow: { flexDirection: 'row', gap: 8, alignItems: 'center', padding: 8, borderRadius: 20, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border }, surahMain: { flex: 1, flexDirection: 'row', gap: 12, alignItems: 'center', padding: 4 }, downloadButton: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: c.tile, borderWidth: 1, borderColor: c.tileBorder }, hizb: { alignItems: 'center', justifyContent: 'center' }, hizbSquare: { position: 'absolute', backgroundColor: c.tile, borderWidth: 1.5, borderColor: c.gold },
  source: { textAlign: 'center', marginTop: 20 }, switchLabel: { flexDirection: 'row', alignItems: 'center', gap: 5, marginEnd: 10 },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8, paddingStart: 8, marginBottom: 8, borderRadius: 20, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  playCircle: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: c.action },
  toolbarMid: { flex: 1, minWidth: 0, gap: 0, paddingTop: 2 },
  // Toolbar buttons are pale gold like every other secondary button (never blue).
  surahSteps: { flexDirection: 'row', gap: 6 }, surahStep: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: c.actionSoft }, surahStepOff: { opacity: 0.35 },
  toolButton: { height: 40, minWidth: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: c.actionSoft, borderWidth: 1, borderColor: c.actionSoft },
  surahSpot: { borderWidth: 2, borderColor: c.gold }, toolButtonOn: { backgroundColor: c.gold, borderColor: c.gold },
  aaButton: { flexDirection: 'row', gap: 2, paddingHorizontal: 9, backgroundColor: c.actionSoft, borderColor: c.actionSoft },
  panel: { gap: 10, padding: 12, marginBottom: 8, borderRadius: 20, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  panelRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }, panelLabel: { marginEnd: 2 },
  panelButton: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 12, borderRadius: 13, backgroundColor: c.actionSoft },
  panelClose: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 40, paddingHorizontal: 12, borderRadius: 13 },
 
  fontChip: { minWidth: 46, minHeight: 34, paddingHorizontal: 10, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: c.paper, borderWidth: 2, borderColor: c.paperBorder }, fontChipActive: { backgroundColor: c.gold, borderColor: c.gold }, qariRow: { gap: 6 }, qariContent: { gap: 7 }, qariChip: { minHeight: 32, paddingHorizontal: 11, borderRadius: 10, justifyContent: 'center', backgroundColor: c.paper, borderWidth: 2, borderColor: c.paperBorder }, qariChipActive: { backgroundColor: c.gold, borderColor: c.gold }, audioProgress: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: -2 }, audioSlider: { flex: 1, height: 26 },
  readerHero: { alignItems: 'center', gap: 5, marginBottom: 6, paddingVertical: 22 }, verse: { gap: 12, padding: 16 }, verseTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, verseNumber: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 }, verseActions: { flexDirection: 'row', gap: 2 }, smallButton: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' }, arabic: { writingDirection: 'rtl', textAlign: 'right' }, latin: { lineHeight: 19, fontStyle: 'italic' }, translation: { lineHeight: 22 },
}));
