import React, { useEffect, useRef } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { ICON3D } from '@/src/assets';
import { useI18n } from '@/src/i18n';
import { Icon, T, Tap } from './ui';

const ART_ASPECT_RATIO = 448 / 600;

// One sky, five moments: the window colour follows the time of day — a bright morning for Subuh,
// clear noon, warm afternoon, dusk at Magrib and deep night at Isya. Every card shares the same arch
// frame, navy name plate and 3D icon set, so the row reads as one theme rather than five colours.
const SKY: Record<string, [string, string]> = {
  Subuh: ['#86ADDE', '#F5CBA9'],
  Zuhur: ['#3E98E0', '#A9D8FA'],
  Asar: ['#6CA4D6', '#F1D39C'],
  Magrib: ['#4A4A8E', '#E8906F'],
  Isya: ['#0E1D44', '#2B4079'],
};

/**
 * The card's sky and 3D icon as a small square tile (the Blocker's prayer chips). It replaced five vector sky
 * scenes: react-native-svg paints on the CPU, and those five 30 px icons cost 41 ms to draw the first time.
 */
export function PrayerSkyTile({ name, size, radius }: { name: string; size: number; radius: number }) {
  return <View style={[styles.skyTile, { width: size, height: size, borderRadius: radius }]}>
    <LinearGradient colors={SKY[name] || SKY.Zuhur} style={StyleSheet.absoluteFill} />
    <Image source={(ICON3D as Record<string, number>)[name] || ICON3D.Zuhur} style={{ width: size * 0.76, height: size * 0.76 }} accessible={false} />
  </View>;
}

// Badge colour tells the status at a glance: green on time, amber late, blue qadha.
const STATUS_BADGE: Record<string, { colors: [string, string, string]; icon: string; border: string }> = {
  ontime: { colors: ['#B3F495', '#4BB866', '#207B49'], icon: 'checkmark', border: '#DBFFCE' },
  late: { colors: ['#FFE7A8', '#F2B93B', '#B47A0B'], icon: 'time', border: '#FFF1C9' },
  qadha: { colors: ['#C7EBFF', '#1B93D6', '#0A5D95'], icon: 'refresh', border: '#DDF3FF' },
};

export function PrayerCheckinCard({ name, label, time, done, active, busy, size, onPress, testID, accessibilityHint, status = 'ontime', dimmed = false }: {
  name: string; label: string; time: string; done: boolean; active: boolean;
  busy: boolean; size: number; onPress: () => void; testID?: string; accessibilityHint?: string;
  status?: 'ontime' | 'late' | 'qadha'; dimmed?: boolean;
}) {
  const { t } = useI18n();
  const badgeStyle = STATUS_BADGE[status] || STATUS_BADGE.ontime;
  const previousDone = useRef(done);
  const scale = useSharedValue(done ? 1 : 0);
  useEffect(() => {
    if (done && !previousDone.current) {
      // The check mark settles in without overshooting.
      scale.value = withTiming(1, { duration: 160, reduceMotion: ReduceMotion.System });
    } else if (!done) {
      scale.value = withTiming(0, { duration: 100, reduceMotion: ReduceMotion.System });
    }
    previousDone.current = done;
  }, [done, scale]);
  const badgeAnimation = useAnimatedStyle(() => ({
    opacity: Math.min(1, scale.value), transform: [{ scale: scale.value }],
  }));
  const sky = SKY[name] || SKY.Zuhur;
  const icon = (ICON3D as Record<string, number>)[name] || ICON3D.Zuhur;
  // Typography and badge scale with the five-column layout, including narrow phones.
  const timeSize = Math.min(16, size * 0.2);
  const labelSize = Math.min(12, size * 0.16);
  const badgeSize = Math.min(22, size * 0.3);
  const height = size / ART_ASPECT_RATIO;
  return <Tap testID={testID || `prayer-checkin-${name.toLowerCase()}`} onPress={onPress} disabled={busy}
    accessibilityRole="checkbox" accessibilityState={{ checked: done, disabled: busy }}
    accessibilityLabel={`${label}, ${time}, ${done ? t('ui2.checkin.done') : t('ui2.checkin.notDone')}`}
    accessibilityHint={accessibilityHint}
    style={[styles.card, { width: size, height }]}>
      {/* Tap animates its own opacity, so dimming lives on the frame, not the pressable. */}
      <View style={[styles.frame, { borderTopLeftRadius: size / 2, borderTopRightRadius: size / 2, borderBottomLeftRadius: size * 0.24, borderBottomRightRadius: size * 0.24 },
        active && styles.frameActive, dimmed && !done && styles.dimmed]}>
        <LinearGradient colors={sky} start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 0.7 }} style={StyleSheet.absoluteFill} />
        <LinearGradient colors={['rgba(6,24,46,0)', 'rgba(6,24,46,0.82)']} locations={[0.42, 0.78]} style={StyleSheet.absoluteFill} />
        <Image source={icon} style={{ width: size * 0.54, height: size * 0.54, marginTop: size * 0.13 }} accessible={false} />
        <View style={styles.copy} pointerEvents="none">
          <T size={timeSize} weight="700" color="#FFFFFF" numberOfLines={1}
            adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.1}
            style={[styles.text, styles.time, { lineHeight: timeSize * 1.15 }]}>{time.replace(':', '.')}</T>
          <T size={labelSize} weight="600" color="rgba(255,255,255,0.86)" numberOfLines={1}
            adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.1}
            style={[styles.text, { lineHeight: labelSize * 1.15 }]}>{label}</T>
        </View>
      </View>
      {active && <View testID={`prayer-current-${name.toLowerCase()}`} pointerEvents="none" style={[styles.current, { width: size * 0.22 }]} />}
      <Animated.View testID={`prayer-checkmark-${name.toLowerCase()}`} pointerEvents="none"
        accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={[styles.badge, { width: badgeSize, height: badgeSize, borderRadius: badgeSize / 2, borderColor: badgeStyle.border }, badgeAnimation]}>
        <LinearGradient colors={badgeStyle.colors} style={styles.badgeSurface}>
          <Icon name={badgeStyle.icon} size={badgeSize * 0.66} color="#FFFFFF" />
        </LinearGradient>
      </Animated.View>
  </Tap>;
}

const styles = StyleSheet.create({
  card: { position: 'relative', flexShrink: 1, minWidth: 0 },
  skyTile: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  frame: { flex: 1, overflow: 'hidden', alignItems: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.55)' },
  frameActive: { borderWidth: 2, borderColor: '#F2B93B' },
  dimmed: { opacity: 0.5 },
  copy: { position: 'absolute', bottom: '7%', left: '8%', right: '8%', alignItems: 'center' },
  text: { width: '100%', textAlign: 'center', flexShrink: 1, textShadowColor: 'rgba(6,24,46,0.45)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 },
  time: { fontVariant: ['tabular-nums'] },
  current: { position: 'absolute', bottom: -6, alignSelf: 'center', height: 3, borderRadius: 2, backgroundColor: '#F2B93B' },
  badge: { position: 'absolute', top: -4, right: -4, overflow: 'hidden', borderColor: '#DBFFCE', borderWidth: 1.5 },
  badgeSurface: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
