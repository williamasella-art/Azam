import { translate } from './i18n';
export const IMG = {
  // The real app icon (crescent + shield lock), full bleed: round it with borderRadius.
  logo: require('../assets/images/gen/logo-app.webp'),
  logoLarge: require('../assets/images/gen/logo-app-512.webp'),
  heroBirds: require('../assets/images/gen/hero_birds.jpg'),
  welcome: require('../assets/images/gen/welcome_hero.jpg'),
  cat: require('../assets/images/gen/cat_sleeping.jpg'),
  rain: require('../assets/images/gen/rain_window.jpg'),
  kaaba: require('../assets/images/gen/kaaba.jpg'),
  hajj: require('../assets/images/gen/hajj.jpg'),
  shareBg: require('../assets/images/gen/share_bg.jpg'),
  // Share-story templates (9:16, Flow, WebP ~10–28 KB): calm dark middle so the card's white text reads.
  shareSky: require('../assets/images/share/langit.webp'),
  shareBirds: require('../assets/images/share/burung.webp'),
  shareCalm: require('../assets/images/share/tenang.webp'),
  shareKaaba: require('../assets/images/share/haji.webp'),
  notif: require('../assets/images/gen/onboard_notif.jpg'),
  location: require('../assets/images/gen/onboard_location.jpg'),
  gender: require('../assets/images/gen/onboard_gender.jpg'),
  creator: require('../assets/images/gen/onboard_creator.jpg'),
  instagram: require('../assets/images/gen/onboard_instagram.jpg'),
  timer: require('../assets/images/gen/onboard_timer.jpg'),
};

export const PRAYER_CARD_ASSETS = {
  Subuh: require('../assets/images/prayer-cards/subuh.webp'),
  Zuhur: require('../assets/images/prayer-cards/zuhur.webp'),
  Asar: require('../assets/images/prayer-cards/asar.webp'),
  Magrib: require('../assets/images/prayer-cards/magrib.webp'),
  Isya: require('../assets/images/prayer-cards/isya.webp'),
} as const;


const LEVEL_NAMES = ['Awan', 'Bintang', 'Purnama', 'Syams'] as const;
/** Short motivating line for a level, in the app language. Level names are identifiers from the server. */
export function levelCopy(name?: string | null) {
  return name && (LEVEL_NAMES as readonly string[]).includes(name) ? translate(`level.copy.${name}` as `level.copy.${typeof LEVEL_NAMES[number]}`) : '';
}

/** One matching set of glossy 3D icons (navy, sky blue, gold, cream), generated in Google Flow on a
 * chroma-green background and keyed to transparent WebP (192 px). */
export const ICON3D = {
  rakaat: require('../assets/images/icons3d/rakaat.webp'),
  alarm: require('../assets/images/icons3d/alarm.webp'),
  sunnah: require('../assets/images/icons3d/sunnah.webp'),
  hajj: require('../assets/images/icons3d/hajj.webp'),
  mosque: require('../assets/images/icons3d/mosque.webp'),
  shield: require('../assets/images/icons3d/shield.webp'),
  quran: require('../assets/images/icons3d/quran.webp'),
  qibla: require('../assets/images/icons3d/qibla.webp'),
  streak: require('../assets/images/icons3d/streak.webp'),
  adhan: require('../assets/images/icons3d/adhan.webp'),
  settings: require('../assets/images/icons3d/settings.webp'),
  bell: require('../assets/images/icons3d/bell.webp'),
  globe: require('../assets/images/icons3d/globe.webp'),
  pin: require('../assets/images/icons3d/pin.webp'),
  hourglass: require('../assets/images/icons3d/hourglass.webp'),
  megaphone: require('../assets/images/icons3d/megaphone.webp'),
  night: require('../assets/images/icons3d/night.webp'),
  palette: require('../assets/images/icons3d/palette.webp'),
  battery: require('../assets/images/icons3d/battery.webp'),
  widget: require('../assets/images/icons3d/widget.webp'),
  rain: require('../assets/images/icons3d/rain.webp'),
  tap: require('../assets/images/icons3d/tap.webp'),
  info: require('../assets/images/icons3d/info.webp'),
  privacy: require('../assets/images/icons3d/privacy.webp'),
  play: require('../assets/images/icons3d/play.webp'),
  crown: require('../assets/images/icons3d/crown.webp'),
  sparkles: require('../assets/images/icons3d/sparkles.webp'),
  logout: require('../assets/images/icons3d/logout.webp'),
  sliders: require('../assets/images/icons3d/sliders.webp'),
  calendar: require('../assets/images/icons3d/calendar.webp'),
  profile: require('../assets/images/icons3d/profile.webp'),
  map: require('../assets/images/icons3d/map.webp'),
  accessibility: require('../assets/images/icons3d/accessibility.webp'),
  lotus: require('../assets/images/icons3d/lotus.webp'),
  check: require('../assets/images/icons3d/check.webp'),
  people: require('../assets/images/icons3d/people.webp'),
  clock: require('../assets/images/icons3d/clock.webp'),
  trophy: require('../assets/images/icons3d/trophy.webp'),
  gift: require('../assets/images/icons3d/gift.webp'),
  share: require('../assets/images/icons3d/share.webp'),
  heart: require('../assets/images/icons3d/heart.webp'),
  plane: require('../assets/images/icons3d/plane.webp'),
  medkit: require('../assets/images/icons3d/medkit.webp'),
  trash: require('../assets/images/icons3d/trash.webp'),
  phone: require('../assets/images/icons3d/phone.webp'),
  mic: require('../assets/images/icons3d/mic.webp'),
  chart: require('../assets/images/icons3d/chart.webp'),
  ban: require('../assets/images/icons3d/ban.webp'),
  lock: require('../assets/images/icons3d/lock.webp'),
  bookmark: require('../assets/images/icons3d/bookmark.webp'),
  download: require('../assets/images/icons3d/download.webp'),
  iftar: require('../assets/images/icons3d/iftar.webp'),
  lantern: require('../assets/images/icons3d/lantern.webp'),
  reels: require('../assets/images/icons3d/reels.webp'),
  timer: require('../assets/images/icons3d/timer.webp'),
  game: require('../assets/images/icons3d/game.webp'),
  chat: require('../assets/images/icons3d/chat.webp'),
  study: require('../assets/images/icons3d/study.webp'),
  cat: require('../assets/images/icons3d/cat.webp'),
  thunder: require('../assets/images/icons3d/thunder.webp'),
  wave: require('../assets/images/icons3d/wave.webp'),
  fire: require('../assets/images/icons3d/fire.webp'),
  bird: require('../assets/images/icons3d/bird.webp'),
  calm: require('../assets/images/icons3d/calm.webp'),
  health: require('../assets/images/icons3d/health.webp'),
  pause: require('../assets/images/icons3d/pause.webp'),
  voice: require('../assets/images/icons3d/voice.webp'),
  Subuh: require('../assets/images/icons3d/fajr.webp'),
  Zuhur: require('../assets/images/icons3d/dhuhr.webp'),
  Asar: require('../assets/images/icons3d/asr.webp'),
  Magrib: require('../assets/images/icons3d/maghrib.webp'),
  Isya: require('../assets/images/icons3d/isha.webp'),
} as const;
export type Icon3DName = keyof typeof ICON3D;

/** The same objects at 512 px, for the large intro scenes. */
export const ICON3D_HERO = {
  adhan: require('../assets/images/icons3d/hero/adhan.webp'),
  alarm: require('../assets/images/icons3d/hero/alarm.webp'),
  shield: require('../assets/images/icons3d/hero/shield.webp'),
  streak: require('../assets/images/icons3d/hero/streak.webp'),
} as const;

/** The two story characters (generated in Google Flow), one pose per file. */
export const STORY_ART = {
  wave: require('../assets/images/story/wave.webp'),
  scroll: require('../assets/images/story/scroll.webp'),
  hear: require('../assets/images/story/hear.webp'),
  putdown: require('../assets/images/story/putdown.webp'),
  takbir: require('../assets/images/story/takbir.webp'),
  celebrate: require('../assets/images/story/celebrate.webp'),
  sujud: require('../assets/images/story/sujud.webp'),
  sujudTouch: require('../assets/images/story/sujud-touch.webp'),
  bed: require('../assets/images/story/bed.webp'),
  duo: require('../assets/images/story/duo.webp'),
  hwave: require('../assets/images/story/hwave.webp'),
  hscroll: require('../assets/images/story/hscroll.webp'),
  hcelebrate: require('../assets/images/story/hcelebrate.webp'),
  // Sedekah Jumat: the two carrying a food box, and the two in dua (cut at the thigh, shown standing in a tile).
  sedekahGive: require('../assets/images/story/sedekah-give.webp'),
  sedekahDua: require('../assets/images/story/sedekah-dua.webp'),
} as const;
