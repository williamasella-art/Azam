import { useMemo, useSyncExternalStore } from 'react';
import { Appearance, StyleSheet } from 'react-native';

// "Langit" (default): bright sky-blue UI — white-blue backgrounds, dark ink text, deep navy only as an
// accent inside hero images (heroShade) and the Pro/gold moments. "Malam" (dark) is the launch screen's
// deep navy with solid cards (see the dark block below).
const light = {
  pageTop: '#F3F8FD', pageBottom: '#DCEBF8',
  surface: '#FFFFFF', onSurface: '#0F2A44', surfaceSecondary: '#F6FAFE', onSurfaceSecondary: '#2C4A66',
  surfaceTertiary: '#E4EFF8', onSurfaceTertiary: '#4E6E8C', surfaceInverse: '#0F2A44', onSurfaceInverse: '#FFFFFF',
  solid: '#E2EEF8', solidStrong: '#CFE3F4',
  brand: '#0EA5E9', onBrand: '#FFFFFF', brandPrimary: '#0B7FC4', onBrandPrimary: '#FFFFFF', brandDeep: '#0A5D95',
  brandSecondary: 'rgba(11,127,196,0.12)', onBrandSecondary: '#0A6AA6', brandTertiary: '#1B93D6', onBrandTertiary: '#FFFFFF',
  success: '#15803D', onSuccess: '#FFFFFF', warning: '#B45309', onWarning: '#FFFFFF',
  error: '#DC2626', onError: '#FFFFFF', info: '#0B7FC4', onInfo: '#FFFFFF',
  // A delete/leave button: solid soft red with dark red ink (red text on a gold button reads badly).
  errorSoft: '#FDE3E3', onErrorSoft: '#B42318',
  border: 'rgba(15,42,68,0.10)', borderStrong: 'rgba(15,42,68,0.24)', divider: 'rgba(15,42,68,0.08)', muted: '#6B89A6',
  // One frame for every 3D icon: the same soft tile and hairline border on all screens.
  tile: '#EEF5FC', tileBorder: 'rgba(15,42,68,0.07)',
  paper: '#FFFFFF', onPaper: '#0F2A44', paperMuted: '#5B7A94', paperTint: '#EAF6FE', paperBorder: '#D9EAF6',
  gold: '#F2B93B', goldInk: '#3A2A08', goldSoft: 'rgba(242,185,59,0.18)', goldText: '#8A5A00',
  // Buttons are gold: the main action a solid gold (action → actionDeep) with dark ink, every other
  // button a solid pale gold with brown ink. Never see-through, never blue.
  action: '#F2B93B', actionDeep: '#E0A526', onAction: '#3A2A08', actionSoft: '#F8E3AE', onActionSoft: '#6B4700',
  // Gold text on paper surfaces (white by day, a dim reading sheet at night).
  paperGold: '#8A5A00',
  // The warm gold streak card (Progress): its gradient, ink, flame accent, pill and skeleton shade.
  warmTop: '#F8E6AD', warmMid: '#E8B85D', warmBottom: '#C98227', warmInk: '#2A2015', warmMuted: '#4A321B', warmAccent: '#B36A18',
  warmBorder: '#E3B65C', warmChip: 'rgba(255,250,235,0.76)', warmChipBorder: 'rgba(255,255,255,0.62)', warmShade: 'rgba(90,55,17,0.2)',
  heroInk: '#FFFFFF', heroMuted: '#D8EAF7', heroShade: '#08223B',
  transparent: 'transparent', overlay: 'rgba(8,34,59,0.72)', glass: 'rgba(11,127,196,0.07)', glassStrong: 'rgba(11,127,196,0.15)',
  shadow: '#0B7FC4', black: '#000000',
  instagram: '#E1306C', tiktok: '#111111', youtube: '#FF0000', x: '#000000', chrome: '#4285F4', facebook: '#1877F2', game: '#7C3AED', white: '#FFFFFF',
};
export type ThemeColors = typeof light;
// "Malam": the deep navy of the launch screen (#08223B), so night mode feels like opening Azam. Every
// card, tile and sheet is solid navy one small step lighter than the page (never see-through over the
// night picture), ink is off-white (never pure white) and buttons stay clearly gold: the main one solid
// gold, the others a pale gold with dark ink, so no button can sink into the dark.
const dark: ThemeColors = {
  ...light,
  pageTop: '#0A2642', pageBottom: '#08223B',
  surface: '#11304F', onSurface: '#EEF4FA', surfaceSecondary: '#0E2A47', onSurfaceSecondary: '#D6E1EC',
  surfaceTertiary: '#173B60', onSurfaceTertiary: '#C5D3E1', surfaceInverse: '#D8E4EF', onSurfaceInverse: '#0B2440',
  solid: '#16395D', solidStrong: '#1E4670',
  // Sky accents are bright and saturated so they never fade into the navy (light blue on dark blue).
  brand: '#7FCBFF', onBrand: '#06192C', brandPrimary: '#7CC4F7', onBrandPrimary: '#06192C', brandDeep: '#A3D8FF',
  brandSecondary: '#15395E', onBrandSecondary: '#9DD9FF', brandTertiary: '#8ACFFF', onBrandTertiary: '#06192C',
  success: '#74D3A8', onSuccess: '#0B2419', warning: '#F0C06C', onWarning: '#2A1B00', error: '#FF9DA6', onError: '#2C0F14', info: '#7CC4F7', onInfo: '#06192C',
  errorSoft: '#4E2236', onErrorSoft: '#FFC7CC',
  border: 'rgba(160,200,240,0.16)', borderStrong: 'rgba(160,200,240,0.32)', divider: 'rgba(160,200,240,0.12)', muted: '#BCCBDB',
  tile: '#163A5E', tileBorder: 'rgba(160,200,240,0.16)',
  // Paper is a navy reading sheet (Quran verses, calendar, du'a), a touch lighter than cards.
  paper: '#143659', onPaper: '#EBF2F8', paperMuted: '#C0CEDC', paperTint: '#1B4269', paperBorder: '#27507A', paperGold: '#E8C77F',
  gold: '#E2B65A', goldInk: '#2A1C04', goldSoft: '#2E3E45', goldText: '#EBCB86',
  action: '#E8BE5E', actionDeep: '#D2A243', onAction: '#2A1C04', actionSoft: '#DCC48C', onActionSoft: '#3A2905',
  warmTop: '#5B4828', warmMid: '#4C3B21', warmBottom: '#3B2D19', warmInk: '#F0DFB6', warmMuted: '#D3C098', warmAccent: '#E0A75A',
  warmBorder: 'rgba(226,182,90,0.34)', warmChip: 'rgba(16,11,4,0.32)', warmChipBorder: 'rgba(240,223,182,0.18)', warmShade: 'rgba(240,223,182,0.14)',
  heroInk: '#EEF3F8', heroMuted: '#C5D3E1',
  overlay: 'rgba(4,14,26,0.82)', glass: 'rgba(150,195,240,0.10)', glassStrong: 'rgba(150,195,240,0.18)', shadow: '#020A14', white: '#E8EEF4',
};
export type ColorScheme = 'light' | 'dark';
export const defaultScheme: ColorScheme = 'light';
export const themes: Record<ColorScheme, ThemeColors> = { light, dark };
let active: ColorScheme = 'light';
const listeners = new Set<() => void>();
export function setColorScheme(scheme: ColorScheme | null) {
  active = scheme || 'light';
  if (typeof Appearance.setColorScheme === 'function') Appearance.setColorScheme(active);
  listeners.forEach(fn => fn());
}
function subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
export function useTheme() {
  const scheme = useSyncExternalStore(subscribe, () => active, () => 'light' as ColorScheme);
  return { scheme, colors: themes[scheme] };
}
/** Page backdrop look (Settings → Tema latar). 'langit' is free; the others are Pro. */
export const BACKDROPS = ['langit', 'fajar', 'madinah', 'gurun', 'senja', 'waktu', 'foto'] as const;
export type BackdropId = typeof BACKDROPS[number];
let backdrop: BackdropId = 'langit';
export function setBackdrop(id: BackdropId) {
  if (id === backdrop) return;
  backdrop = id;
  listeners.forEach(fn => fn());
}
export function useBackdrop() {
  return useSyncExternalStore(subscribe, () => backdrop, () => 'langit' as BackdropId);
}
export function makeStyles<T extends StyleSheet.NamedStyles<T> | StyleSheet.NamedStyles<any>>(factory: (colors: ThemeColors) => T): () => T {
  return function useStyles() { const { colors } = useTheme(); return useMemo(() => StyleSheet.create(factory(colors)), [colors]); };
}
export const fontFor = (weight: string | number = '400') => {
  const w = Number(weight) || (weight === 'bold' ? 700 : 400);
  return w >= 800 ? 'PlusJakartaSans-ExtraBold' : w >= 700 ? 'PlusJakartaSans-Bold' : w >= 600 ? 'PlusJakartaSans-SemiBold' : w >= 500 ? 'PlusJakartaSans-Medium' : 'PlusJakartaSans-Regular';
};
