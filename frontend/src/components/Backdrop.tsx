import React, { memo, useEffect } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import Svg, { Defs, LinearGradient as SvgLinear, Mask, Path, Pattern, RadialGradient, Rect, Stop } from 'react-native-svg';
import { BackdropId, ColorScheme, useBackdrop, useTheme } from '@/src/theme';
import { LOW_END } from '@/src/lite';
import { useBackdropGender, useBackdropPhoto, type BackdropGender, type BackdropPhoto } from '@/src/backdrop-pref';
import { imageCache } from '@/src/image-cache';
import { markLaunchPart } from '@/src/launch-signal';

/** One page look: a soft three-stop sky, two light glows and the hairline star pattern. */
export type BackdropLook = { top: string; mid: string; bottom: string; glowA: string; glowB: string; line: string };
type Pair = { light: BackdropLook; dark: BackdropLook };

const LOOKS: Record<'langit' | 'fajar' | 'madinah' | 'gurun' | 'senja' | 'malam', Pair> = {
  // Default: morning sky with a warm sun glow — the app's own navy/sky/gold palette.
  langit: {
    light: { top: '#D9ECFB', mid: '#F2F7FD', bottom: '#E2EDF9', glowA: '#FFD98A', glowB: '#A6D2F4', line: '#0B6FAE' },
    dark: { top: '#15304D', mid: '#0F1C2E', bottom: '#122338', glowA: '#BE9A58', glowB: '#2D5F8F', line: '#8FB9DB' },
  },
  fajar: {
    light: { top: '#FBE2D2', mid: '#F8F1F4', bottom: '#E5EBF8', glowA: '#FFB98F', glowB: '#C5BFF1', line: '#A4566E' },
    dark: { top: '#2B2140', mid: '#141A2D', bottom: '#131F37', glowA: '#C08470', glowB: '#5A50A8', line: '#E2B6C3' },
  },
  madinah: {
    light: { top: '#D5EFE3', mid: '#F1F8F4', bottom: '#DFEEE7', glowA: '#F5D27A', glowB: '#86D3B4', line: '#0F766E' },
    dark: { top: '#11342F', mid: '#0E1D21', bottom: '#102927', glowA: '#BE9A58', glowB: '#1F8478', line: '#86D3C6' },
  },
  gurun: {
    light: { top: '#F7E4C1', mid: '#FBF6EC', bottom: '#F0E5D3', glowA: '#F7C468', glowB: '#E9B48C', line: '#8A5A00' },
    dark: { top: '#33281A', mid: '#1A1610', bottom: '#211B13', glowA: '#BE9A58', glowB: '#9C6440', line: '#E2C67E' },
  },
  senja: {
    light: { top: '#F6D9DD', mid: '#F6F0F6', bottom: '#E6E3F5', glowA: '#FFB27F', glowB: '#B9A7EA', line: '#8B4A7A' },
    dark: { top: '#352039', mid: '#17142A', bottom: '#191935', glowA: '#C08470', glowB: '#6C55B8', line: '#DDB2EA' },
  },
  malam: {
    light: { top: '#DCDDF6', mid: '#F1F2FB', bottom: '#E2E5F6', glowA: '#F5D27A', glowB: '#A5A8EE', line: '#4C51BF' },
    dark: { top: '#151F42', mid: '#0F1528', bottom: '#121A33', glowA: '#BE9A58', glowB: '#4842A8', line: '#AEB8EE' },
  },
};

/**
 * Illustrated themes (generated in Google Flow): the scene and the mascot sit in the top third,
 * the lower two thirds stay calm because cards cover them.
 */
const PICTURES = {
  langit: require('../../assets/images/backdrops/langit.webp'),
  fajar: require('../../assets/images/backdrops/fajar.webp'),
  madinah: require('../../assets/images/backdrops/madinah.webp'),
  gurun: require('../../assets/images/backdrops/gurun.webp'),
  senja: require('../../assets/images/backdrops/senja.webp'),
} as const;
const THUMBS: Record<PictureId, number> = {
  langit: require('../../assets/images/backdrops/thumb/langit.webp'),
  fajar: require('../../assets/images/backdrops/thumb/fajar.webp'),
  madinah: require('../../assets/images/backdrops/thumb/madinah.webp'),
  gurun: require('../../assets/images/backdrops/thumb/gurun.webp'),
  senja: require('../../assets/images/backdrops/thumb/senja.webp'),
};
type PictureId = keyof typeof PICTURES;
// The same scenes with the other character, for a user who chose a gender (no choice keeps the originals).
const GENDERED: Record<'pria' | 'wanita', Partial<Record<PictureId, { full: number; thumb: number }>>> = {
  pria: {
    madinah: { full: require('../../assets/images/backdrops/madinah_m.webp'), thumb: require('../../assets/images/backdrops/thumb/madinah_m.webp') },
  },
  wanita: {
    langit: { full: require('../../assets/images/backdrops/langit_f.webp'), thumb: require('../../assets/images/backdrops/thumb/langit_f.webp') },
    fajar: { full: require('../../assets/images/backdrops/fajar_f.webp'), thumb: require('../../assets/images/backdrops/thumb/fajar_f.webp') },
    gurun: { full: require('../../assets/images/backdrops/gurun_f.webp'), thumb: require('../../assets/images/backdrops/thumb/gurun_f.webp') },
    senja: { full: require('../../assets/images/backdrops/senja_f.webp'), thumb: require('../../assets/images/backdrops/thumb/senja_f.webp') },
  },
};
const pictureSource = (picture: PictureId, gender: BackdropGender) => (gender && GENDERED[gender][picture]?.full) || PICTURES[picture];
const thumbSource = (picture: PictureId, gender: BackdropGender) => (gender && GENDERED[gender][picture]?.thumb) || THUMBS[picture];
// Colours sampled from each picture (top strip, middle, bottom strip), so the shell around it matches.
const TONES: Record<PictureId, [string, string, string]> = {
  langit: ['#B5DBEE', '#CDE7F2', '#F0F8FB'], fajar: ['#E9CECC', '#F8EADA', '#F5D8CB'], madinah: ['#BBD8CF', '#CFDDCA', '#F8ECD9'],
  gurun: ['#E3DDD4', '#E9D1B0', '#F8EFDE'], senja: ['#B9A2B3', '#CEAAA5', '#AF9EB0'],
};
/** How much a personal photo is softened: a little blur and a veil, so it never fights the text. */
const PHOTO_LOOK = { soft: { blur: 3, veil: 0.3 }, medium: { blur: 8, veil: 0.45 }, strong: { blur: 18, veil: 0.6 } } as const;
const NIGHT = '#08223B';
const DAY_VEIL = '#F2F7FD';
// Dark mode has its own picture: a calm night hill (dim navy sky, thin moon, faint mosque light, no
// person), drawn dark from the start instead of a heavy veil over the pastel day art, which turned
// muddy. Only a light veil lower down, where cards and text sit. No character, so no gender variants.
const NIGHT_PICTURE = require('../../assets/images/backdrops/malam.webp');
const NIGHT_VEIL = 0.2;
/** '#RRGGBB' + opacity → 'rgba(…)', for gradient stops. */
const fade = (hex: string, alpha: number) => `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${alpha})`;

/** "Ikuti waktu": the picture of the hour (approximate prayer periods, no prayer data needed). */
function pictureForHour(hour: number): PictureId {
  if (hour >= 4 && hour < 6) return 'fajar';
  if (hour >= 6 && hour < 15) return 'langit';
  if (hour >= 15 && hour < 17) return 'gurun';
  return 'senja';
}
const isNight = (hour: number) => hour >= 19 || hour < 4;
const pictureOf = (id: BackdropId, hour: number): PictureId | null => id === 'waktu' ? pictureForHour(hour) : id in PICTURES ? id as PictureId : null;

export function backdropLook(id: BackdropId, scheme: ColorScheme, hour = new Date().getHours()): BackdropLook {
  const picture = pictureOf(id, hour);
  const pair = id === 'waktu' ? (isNight(hour) ? LOOKS.malam : LOOKS[pictureForHour(hour)]) : (LOOKS as Record<string, Pair>)[id] || LOOKS.langit;
  if (!picture || scheme === 'dark') return pair[scheme];
  const [top, mid, bottom] = TONES[picture];
  return { ...pair.light, top, mid, bottom };
}

/** veilTop: when set, the veil fades from this opacity at the top to veilOpacity lower down. */
export type BackdropScene = { source: any; blur: number; veil: string; veilOpacity: number; veilTop?: number };
/** The picture behind every screen, or null for the drawn gradient (a chosen photo that is missing). */
export function backdropScene(id: BackdropId, scheme: ColorScheme, photo: BackdropPhoto | null, hour = new Date().getHours(), gender: BackdropGender = ''): BackdropScene | null {
  if (id === 'foto') {
    if (!photo) return null;
    const look = PHOTO_LOOK[photo.level];
    return { source: { uri: photo.uri }, blur: look.blur, veil: scheme === 'dark' ? NIGHT : DAY_VEIL, veilOpacity: scheme === 'dark' ? Math.max(0.82, look.veil + 0.3) : look.veil };
  }
  const picture = pictureOf(id, hour);
  if (!picture) return null;
  // Dark mode shows the night picture whatever the day theme; "by time" in light mode dusks the evening art a little.
  if (scheme === 'dark') return { source: NIGHT_PICTURE, blur: 0, veil: NIGHT, veilOpacity: NIGHT_VEIL, veilTop: 0 };
  const source = pictureSource(picture, gender);
  return { source, blur: 0, veil: NIGHT, veilOpacity: id === 'waktu' && isNight(hour) ? 0.18 : 0 };
}
export function useBackdropLook() {
  const { scheme } = useTheme(); const id = useBackdrop();
  return backdropLook(id, scheme);
}
export function useBackdropScene() {
  const { scheme } = useTheme(); const id = useBackdrop(); const photo = useBackdropPhoto(); const gender = useBackdropGender();
  return backdropScene(id, scheme, photo, undefined, gender);
}

/** Drawn once behind the whole app (not per screen): one bitmap is far cheaper than an SVG per page. */
export function AppBackdrop() {
  const scene = useBackdropScene();
  // The launch curtain waits for the picture (or for none at all) before it opens.
  useEffect(() => { if (!scene) markLaunchPart('backdrop'); }, [scene]);
  if (!scene) return null;
  const decoded = () => markLaunchPart('backdrop');
  return <View pointerEvents="none" style={StyleSheet.absoluteFill}>
    <Image source={scene.source} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="top" blurRadius={scene.blur || undefined} transition={200} cachePolicy={imageCache(scene.source)} onLoad={decoded} onError={decoded} accessibilityIgnoresInvertColors />
    {scene.veilTop !== undefined
      ? <LinearGradient colors={[fade(scene.veil, scene.veilTop), fade(scene.veil, scene.veilOpacity), fade(scene.veil, scene.veilOpacity)]} locations={[0, 0.4, 1]} style={StyleSheet.absoluteFill} />
      : scene.veilOpacity > 0 && <View style={[StyleSheet.absoluteFill, { backgroundColor: scene.veil, opacity: scene.veilOpacity }]} />}
  </View>;
}

// Eight-point star (two crossed squares), drawn as a hairline lattice that fades out below the header.
const STAR = 'M19 19H37V37H19Z M28 15.3L40.7 28L28 40.7L15.3 28Z';

const Art = memo(function Art({ look }: { look: BackdropLook }) {
  return <View pointerEvents="none" style={StyleSheet.absoluteFill}>
    <LinearGradient colors={[look.top, look.mid, look.bottom]} locations={[0, 0.42, 1]} style={StyleSheet.absoluteFill} />
    <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
      <Defs>
        <RadialGradient id="bdA" cx="92%" cy="2%" rx="70%" ry="34%" fx="92%" fy="2%">
          <Stop offset="0" stopColor={look.glowA} stopOpacity={0.55} />
          <Stop offset="1" stopColor={look.glowA} stopOpacity={0} />
        </RadialGradient>
        <RadialGradient id="bdB" cx="0%" cy="82%" rx="80%" ry="38%" fx="0%" fy="82%">
          <Stop offset="0" stopColor={look.glowB} stopOpacity={0.38} />
          <Stop offset="1" stopColor={look.glowB} stopOpacity={0} />
        </RadialGradient>
        {!LOW_END && <>
          <Pattern id="bdP" width={56} height={56} patternUnits="userSpaceOnUse">
            <Path d={STAR} fill="none" stroke={look.line} strokeWidth={1} strokeOpacity={0.09} />
          </Pattern>
          <SvgLinear id="bdF" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#FFFFFF" stopOpacity={1} />
            <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
          </SvgLinear>
          <Mask id="bdM"><Rect width="100%" height="34%" fill="url(#bdF)" /></Mask>
        </>}
      </Defs>
      <Rect width="100%" height="100%" fill="url(#bdA)" />
      <Rect width="100%" height="100%" fill="url(#bdB)" />
      {!LOW_END && <Rect width="100%" height="34%" fill="url(#bdP)" mask="url(#bdM)" />}
    </Svg>
  </View>;
});

/** The page background every screen sits on: the chosen theme in the current light/dark scheme. */
export function Backdrop({ children, style }: { children?: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const look = useBackdropLook(); const scene = useBackdropScene();
  // A picture theme is drawn once by AppBackdrop at the root; pages stay see-through over it.
  if (scene) return <View style={[{ flex: 1 }, style]}>{children}</View>;
  return <View style={[{ flex: 1, backgroundColor: look.mid }, style]}><Art look={look} />{children}</View>;
}

/** Small preview tile for the theme picker. */
export function BackdropSwatch({ id, scheme, size = 56, photo }: { id: BackdropId; scheme: ColorScheme; size?: number; photo?: BackdropPhoto | null }) {
  const look = backdropLook(id, scheme); const gender = useBackdropGender();
  const picture = pictureOf(id, new Date().getHours());
  const source = id === 'foto' ? (photo ? { uri: photo.uri } : null) : picture ? thumbSource(picture, gender) : null;
  if (source) return <View style={{ width: size, height: size * 1.3, borderRadius: 14, overflow: 'hidden', backgroundColor: look.mid }}>
    <Image source={source} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="top" blurRadius={id === 'foto' ? 2 : undefined} cachePolicy={imageCache(source)} accessibilityIgnoresInvertColors />
    {/* Night mode: only a light dim, so the choice stays visible (an 80% veil made every swatch look the same dark box). */}
    {scheme === 'dark' && <View style={[StyleSheet.absoluteFill, { backgroundColor: NIGHT, opacity: 0.15 }]} />}
  </View>;
  return <View style={{ width: size, height: size * 1.3, borderRadius: 14, overflow: 'hidden', backgroundColor: look.mid }}>
    <LinearGradient colors={[look.top, look.mid, look.bottom]} locations={[0, 0.5, 1]} style={StyleSheet.absoluteFill} />
    <View style={{ position: 'absolute', top: -size * 0.25, right: -size * 0.25, width: size * 0.7, height: size * 0.7, borderRadius: size, backgroundColor: look.glowA, opacity: 0.45 }} />
    <View style={{ position: 'absolute', bottom: -size * 0.3, left: -size * 0.3, width: size * 0.8, height: size * 0.8, borderRadius: size, backgroundColor: look.glowB, opacity: 0.35 }} />
  </View>;
}
