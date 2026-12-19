import React, { useContext } from 'react';
import { ActivityIndicator, Image, ImageStyle, Platform, Pressable, ScrollView, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import Animated, { Easing, FadeInDown, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { fontFor, makeStyles, useTheme } from '@/src/theme';
import { MAIN_SCREENS, ScreenKey, useApp } from '@/src/AppContext';
import { isRTL, useI18n } from '@/src/i18n';
import { ICON3D, IMG, type Icon3DName } from '@/src/assets';
import { Backdrop } from './Backdrop';
import { useWarmCount } from '@/src/warm-stage';
import { QUIET_SCROLL } from '@/src/scroll';

const TAP_PRESSED = { opacity: 0.72 };
const TAP_DISABLED = { opacity: 0.45 };

export function T({ children, size = 14, weight = '400', muted, color, style, arabic, testID, paper, ...rest }: any) {
  const { colors } = useTheme(); const { lang } = useI18n();
  const base = paper ? (muted ? colors.paperMuted : colors.onPaper) : (muted ? colors.onSurfaceTertiary : colors.onSurface);
  const rtl = lang === 'ar' ? { writingDirection: 'rtl' as const, textAlign: 'right' as const } : null;
  return <Text testID={testID} {...rest} style={[{ fontFamily: arabic ? 'Amiri' : fontFor(weight), fontSize: size,
    color: color || base, lineHeight: arabic ? size * 1.95 : size * 1.45 }, rtl, style]}>{children}</Text>;
}
const MIRRORED: Record<string, string> = {
  'chevron-forward': 'chevron-back', 'chevron-back': 'chevron-forward', 'arrow-forward': 'arrow-back', 'arrow-back': 'arrow-forward',
  'chevron-forward-outline': 'chevron-back-outline', 'chevron-back-outline': 'chevron-forward-outline',
};
/** Google's own four-colour "G", as its sign-in branding guidelines require (never recoloured). */
export function GoogleG({ size = 20 }: { size?: number }) {
  return <Svg width={size} height={size} viewBox="0 0 48 48">
    <Path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <Path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <Path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <Path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </Svg>;
}
export function Icon({ name, size = 22, color }: { name: any; size?: number; color?: string }) {
  const { colors } = useTheme(); useI18n();
  if (name === 'logo-google') return <GoogleG size={size} />;
  // Direction arrows point the way the layout reads: mirrored for Arabic.
  const shown = isRTL() && MIRRORED[name] ? MIRRORED[name] : name;
  return <Ionicons name={shown as any} size={size} color={color || colors.onSurface} />;
}
// Feature icons come from the app's one 3D set; control glyphs (arrows, close, add, check marks) stay vector.
const ART_FOR: Record<string, Icon3DName> = {
  location: 'pin', navigate: 'qibla', compass: 'qibla', time: 'clock', leaf: 'lotus', flower: 'lotus', heart: 'heart',
  airplane: 'plane', medkit: 'medkit', notifications: 'bell', 'notifications-off': 'bell', options: 'sliders', moon: 'sunnah',
  contrast: 'night', map: 'map', hourglass: 'hourglass', alarm: 'alarm', accessibility: 'accessibility', 'battery-charging': 'battery',
  language: 'globe', rainy: 'rain', grid: 'widget', apps: 'widget', megaphone: 'megaphone', 'volume-high': 'megaphone',
  'play-circle': 'play', 'hand-left': 'tap', 'shield-checkmark': 'shield', 'shield-half': 'shield', shield: 'shield',
  'information-circle': 'info', sparkles: 'sparkles', 'log-out': 'logout', 'person-circle': 'profile', person: 'profile',
  people: 'people', calendar: 'calendar', 'calendar-clear': 'calendar', trophy: 'trophy', gift: 'gift', 'share-social': 'share',
  'checkmark-circle': 'check', 'checkmark-done-circle': 'check', repeat: 'mosque', flame: 'streak', book: 'quran', settings: 'settings', 'refresh-circle': 'clock', trash: 'trash',
  'phone-portrait': 'phone', mic: 'mic', analytics: 'chart', 'stats-chart': 'chart', ban: 'ban', 'lock-closed': 'lock',
  bookmark: 'bookmark', 'cloud-download': 'download', download: 'download', restaurant: 'iftar', 'game-controller': 'game',
  chatbubbles: 'chat', 'chatbubble-ellipses': 'chat', videocam: 'reels', film: 'reels', stopwatch: 'timer', timer: 'timer', school: 'study', pencil: 'study',
  sunny: 'Zuhur', star: 'sparkles', flag: 'calendar', ribbon: 'calendar', rocket: 'calendar', walk: 'calendar', water: 'calendar', 'stop-circle': 'ban', 'musical-notes': 'megaphone', home: 'mosque', 'color-palette': 'palette',
};
/** The 3D picture for an Ionicons name (or one of the set's own names), if the set has one. */
export function iconArt(name?: string): number | undefined {
  if (!name) return undefined;
  const own = (ICON3D as Record<string, number>)[name];
  if (own) return own;
  const key = ART_FOR[String(name).replace(/-(outline|sharp)$/, '')];
  return key ? ICON3D[key] : undefined;
}
/** One of the app's 3D icons. Falls back to the vector glyph when the set has no match. */
export function Art({ name, size = 24, style }: { name: string; size?: number; style?: StyleProp<ImageStyle> }) {
  const src = iconArt(name);
  return src ? <Image source={src} style={[{ width: size, height: size }, style]} accessibilityIgnoresInvertColors />
    : <Icon name={name} size={size * 0.82} />;
}
export function Tap({ children, onPress, style, testID, disabled, haptic = true, ...rest }: { children: React.ReactNode; onPress?: () => void; style?: StyleProp<ViewStyle>; testID: string; disabled?: boolean; haptic?: boolean; [key: string]: any }) {
  const press = () => { if (haptic && Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); onPress?.(); };
  // A plain dim while the finger is down: no scale, no spring, and no animation driver per button
  // (a list can hold hundreds of buttons, and each driver costs work when the screen opens).
  return <Pressable accessibilityRole="button" testID={testID} onPress={press} disabled={disabled} {...rest}
    style={({ pressed }) => [style, disabled ? TAP_DISABLED : pressed && TAP_PRESSED]}>{children}</Pressable>;
}
/** Interactive gradient button. variant: primary (sky gradient) | secondary (solid light blue, dark-blue text) | gold | paper | danger */
export function Button({ title, onPress, testID, variant = 'primary', icon, loading, style, disabled, size = 'md' }: any) {
  const s = useStyles(); const { colors } = useTheme();
  // Gold buttons: the main action (and Pro) solid gold, secondary ones solid pale gold. See theme "action".
  const main = variant === 'primary' || variant === 'gold';
  const text = main ? colors.onAction : variant === 'paper' ? colors.onPaper : variant === 'danger' ? colors.onError : colors.onActionSoft;
  const gradient = main ? [colors.action, colors.actionDeep] : variant === 'danger' ? [colors.error, colors.error] : variant === 'paper' ? [colors.paper, colors.paperTint] : [colors.actionSoft, colors.actionSoft];
  return <Tap testID={testID} onPress={onPress} disabled={disabled || loading} style={[s.buttonWrap, size === 'sm' && s.buttonSm, variant === 'primary' && s.buttonGlow, style]}>
    <LinearGradient colors={gradient as any} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[s.button, size === 'sm' && s.buttonSmInner, variant === 'secondary' && s.secondaryButton]}>
      {loading ? <ActivityIndicator color={text} /> : <>
        {icon && <Icon name={icon} size={size === 'sm' ? 16 : 20} color={text} />}
        <T weight="700" size={size === 'sm' ? 12 : 14} color={text}>{title}</T></>}
    </LinearGradient>
  </Tap>;
}
/**
 * The app's own on/off switch (replaces the platform Switch): a soft pill that fills with sky blue (or gold)
 * and a white knob that glides across. Same props as Switch: value, onValueChange, disabled, testID.
 */
export function Toggle({ value, onValueChange, disabled, testID, tone = 'brand', accessibilityLabel }: { value: boolean; onValueChange?: (value: boolean) => void;
  disabled?: boolean; testID?: string; tone?: 'brand' | 'gold'; accessibilityLabel?: string }) {
  const s = useStyles(); const { colors } = useTheme();
  const on = useSharedValue(value ? 1 : 0);
  React.useEffect(() => { on.set(withTiming(value ? 1 : 0, { duration: 180, easing: Easing.out(Easing.cubic) })); }, [value, on]);
  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: on.value * 18 }] }));
  const fill = useAnimatedStyle(() => ({ opacity: on.value }));
  const press = () => { if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {}); onValueChange?.(!value); };
  return <Pressable testID={testID} onPress={press} disabled={disabled} hitSlop={10} accessibilityRole="switch" accessibilityLabel={accessibilityLabel}
    accessibilityState={{ checked: value, disabled: !!disabled }} style={[s.toggle, disabled && s.toggleOff]}>
    <Animated.View style={[StyleSheet.absoluteFill, s.toggleFill, { backgroundColor: tone === 'gold' ? colors.gold : colors.action }, fill]} />
    <Animated.View style={[s.toggleKnob, knob]} />
  </Pressable>;
}
export function Card({ children, style, testID }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; testID?: string }) {
  const s = useStyles(); return <View testID={testID} style={[s.card, style]}>{children}</View>;
}
/** White surface, reserved for reading/calendar/forms. */
export function Paper({ children, style, testID }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; testID?: string }) {
  const s = useStyles(); return <View testID={testID} style={[s.paper, style]}>{children}</View>;
}
export function Section({ title, action, onPress, testID, light }: any) {
  const s = useStyles(); const { colors } = useTheme();
  return <View style={s.section}><T weight="700" size={17} color={light ? colors.onPaper : undefined}>{title}</T>{action && <Tap testID={testID || 'section-action'} onPress={onPress} style={s.textAction}><T size={12} weight="700" color={colors.onBrandSecondary}>{action}</T><Icon name="arrow-forward" size={15} color={colors.onBrandSecondary} /></Tap>}</View>;
}
export function Bg({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <Backdrop style={style}>{children}</Backdrop>;
}
export function Logo({ size = 40, wordmark, light, color }: { size?: number; wordmark?: boolean; light?: boolean; color?: string }) {
  const { colors } = useTheme(); const { t } = useI18n();
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
    <Image source={IMG.logo} style={{ width: size, height: size, borderRadius: size * 0.28 }} accessibilityLabel={t('ui3.ui.logo')} />
    {wordmark && <T size={size * 0.6} weight="800" color={color || (light ? colors.onPaper : colors.onSurface)} style={{ letterSpacing: -0.5 }}>Azam</T>}
  </View>;
}
/** A page's parts in order, fragments opened up, so a tab warming up ahead of time can build them a few at a time (src/warm-stage.tsx). */
function pageParts(children: React.ReactNode, prefix = ''): React.ReactNode[] {
  return React.Children.toArray(children).flatMap((child, index): React.ReactNode[] => {
    const key = `${prefix}${React.isValidElement(child) ? child.key : index}`;
    if (React.isValidElement(child) && child.type === React.Fragment) return pageParts((child.props as { children?: React.ReactNode }).children, `${key}/`);
    return [<React.Fragment key={key}>{child}</React.Fragment>];
  });
}
export function Page({ children, title, subtitle, back, right, scroll = true, testID }: any) {
  const s = useStyles(); const { go, goBack } = useApp(); const { t } = useI18n();
  // Its own screen, not the one on show: a kept tab's header then never re-renders because another tab opened.
  const own = useContext(ScreenKey);
  const showBack = !!back || (own !== null && !MAIN_SCREENS.includes(own));
  const parts = pageParts(children); const shown = useWarmCount(parts.length, 1);
  const body = shown < parts.length ? parts.slice(0, shown) : parts;
  return <Bg><View style={s.header}>
    {showBack && <Tap testID="header-back-button" onPress={() => back ? go(back) : goBack()} style={s.iconButton}><Icon name="arrow-back" /></Tap>}
    <View style={s.headerText}><T size={22} weight="800" testID="screen-title">{title}</T>{subtitle && <T muted size={12}>{subtitle}</T>}</View>{right}
    {!showBack && <Tap testID="header-settings-button" onPress={() => go('settings')} style={s.iconButton} accessibilityLabel={t('common.settings')}><Art name="settings" size={26} /></Tap>}
  </View>{scroll ? <ScrollView scrollEventThrottle={QUIET_SCROLL} testID={testID} showsVerticalScrollIndicator={false} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
    <Animated.View entering={FadeInDown.duration(300)} style={s.body}>{body}</Animated.View>
  </ScrollView> : <View style={{ flex: 1 }}>{body}</View>}</Bg>;
}
export function Status({ loading, error, retry, message }: any) {
  const s = useStyles(); const { colors } = useTheme(); const { t } = useI18n();
  return <View testID={loading ? 'loading-state' : 'error-state'} style={s.status}>{loading ? <ActivityIndicator color={colors.brandPrimary} /> : <Icon name="cloud-offline-outline" size={30} color={colors.muted} />}
    <T muted style={{ textAlign: 'center' }}>{loading ? (message ?? t('ui3.ui.loading')) : error?.message || t('ui3.ui.loadFailed')}</T>{retry && !loading && <Button title={t('common.tryAgain')} testID="retry-button" onPress={retry} variant="secondary" />}</View>;
}
/** `light`: badge sits on a dark photo/overlay — translucent dark pill with light (or gold) text. */
export function Badge({ text, icon, gold = false, light = false, style }: any) {
  const s = useStyles(); const { colors } = useTheme(); const color = light ? (gold ? colors.gold : colors.heroInk) : gold ? colors.goldText : colors.onBrandSecondary;
  return <View style={[s.badge, gold && { backgroundColor: colors.goldSoft }, light && { backgroundColor: colors.overlay }, style]}>{icon && <Icon name={icon} size={12} color={color} />}<T size={10} weight="800" color={color} style={{ letterSpacing: 0.6 }}>{text}</T></View>;
}
export function IconBox({ name, size = 44, color, bg, icon = 20, art }: any) {
  const { colors } = useTheme();
  const src = art ?? iconArt(name);
  // 3D icons share one frame: the same soft tile and hairline border everywhere (gold only for Pro).
  if (src) return <View style={{ width: size, height: size, borderRadius: size * 0.32, alignItems: 'center', justifyContent: 'center',
    backgroundColor: bg || colors.tile, borderWidth: 1, borderColor: colors.tileBorder }}>
    <Image source={src} style={{ width: size * 0.72, height: size * 0.72 }} accessibilityIgnoresInvertColors /></View>;
  return <View style={{ width: size, height: size, borderRadius: size * 0.32, alignItems: 'center', justifyContent: 'center', backgroundColor: bg || colors.brandSecondary }}><Icon name={name} size={icon} color={color || colors.onBrandSecondary} /></View>;
}
export const useStyles = makeStyles(c => ({
  header: { paddingHorizontal: 22, minHeight: 72, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  headerText: { flex: 1 }, iconButton: { height: 44, width: 44, borderRadius: 14, backgroundColor: c.tile, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: c.tileBorder },
  content: { paddingHorizontal: 22, paddingBottom: 32 }, body: { gap: 20 },
  card: { padding: 18, backgroundColor: c.surface, borderRadius: 24, borderWidth: 1, borderColor: c.border },
  paper: { padding: 18, backgroundColor: c.paper, borderRadius: 24 },
  toggle: { width: 46, height: 28, borderRadius: 14, padding: 3, backgroundColor: c.solidStrong, borderWidth: 1, borderColor: c.borderStrong, overflow: 'hidden' },
  toggleOff: { opacity: 0.45 },
  toggleFill: { borderRadius: 14 },
  toggleKnob: { width: 20, height: 20, borderRadius: 10, backgroundColor: c.white, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 2 },
  section: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  textAction: { flexDirection: 'row', gap: 6, alignItems: 'center', minHeight: 44 },
  // Secondary actions: solid light blue (never see-through), one step below the blue primary.
  secondaryButton: { borderWidth: 0 },
  buttonWrap: { borderRadius: 18, minHeight: 54 }, buttonSm: { minHeight: 40 }, buttonGlow: { shadowColor: c.actionDeep, shadowOpacity: 0.35, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  button: { minHeight: 54, paddingHorizontal: 20, paddingVertical: 14, borderRadius: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  buttonSmInner: { minHeight: 40, paddingVertical: 8, paddingHorizontal: 14, borderRadius: 14 },
  status: { padding: 24, gap: 16, justifyContent: 'center', alignItems: 'center' },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: c.brandSecondary, borderRadius: 10, alignSelf: 'flex-start' },
}));
