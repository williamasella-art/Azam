import React from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { makeStyles } from '@/src/theme';
import { T } from './ui';
import { useOverlayPortal } from './OverlayPortal';

export type SpotRect = { x: number; y: number; width: number; height: number };

/**
 * Dims the whole screen and lifts one control above the dim with a gold ring, then explains it. The control is
 * drawn again on top (the dim covers the real one): tapping it runs `onPress`. It draws in the app's own window
 * (OverlayPortal), not an Android Dialog: the Dialog's new window made the guide appear ~0.15 s late.
 */
export function GuideSpotlight({ rect, step, text, okLabel, children, onPress, onClose }: {
  rect: SpotRect; step: string; text: string; okLabel: string; children: React.ReactNode; onPress: () => void; onClose: () => void;
}) {
  const s = useStyles(); const { width } = useWindowDimensions();
  const pad = 6;
  const hole = { left: rect.x - pad, top: rect.y - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 };
  const bottom = hole.top + hole.height; const right = hole.left + hole.width;
  const tipWidth = Math.min(300, width - 32);
  const tipLeft = Math.max(16, Math.min(right - tipWidth, width - tipWidth - 16));
  useOverlayPortal(<View style={StyleSheet.absoluteFill} pointerEvents="box-none">
    <Pressable testID="guide-spotlight-dim" style={[s.dim, { right: 0, bottom: 0 }]} onPress={onClose} accessibilityLabel={okLabel} />
    <View pointerEvents="none" style={[s.ring, hole]} />
    <Pressable testID="guide-spotlight-target" onPress={onPress} style={{ position: 'absolute', left: rect.x, top: rect.y, width: rect.width, height: rect.height }}>{children}</Pressable>
    <View style={[s.tip, { top: bottom + 14, left: tipLeft, width: tipWidth }]}>
      <View style={[s.arrow, { left: Math.max(16, Math.min(rect.x + rect.width / 2 - tipLeft - 8, tipWidth - 32)) }]} />
      <T size={10} weight="800" color="#7A5A12">{step}</T>
      <T size={14} weight="700" color="#1F2A37">{text}</T>
      <Pressable testID="guide-spotlight-ok" onPress={onClose} style={s.ok}><T size={12} weight="800" color="#2A1C04">{okLabel}</T></Pressable>
    </View>
  </View>, onClose);
  return null;
}

const useStyles = makeStyles(c => ({
  dim: { position: 'absolute', top: 0, left: 0, backgroundColor: 'rgba(4,14,28,0.74)' },
  ring: { position: 'absolute', borderRadius: 18, borderWidth: 3, borderColor: c.gold, backgroundColor: c.surface },
  tip: { position: 'absolute', gap: 6, padding: 14, borderRadius: 18, backgroundColor: '#FFF8E6', borderWidth: 1, borderColor: '#E8C66E' },
  arrow: { position: 'absolute', top: -8, width: 16, height: 16, backgroundColor: '#FFF8E6', borderLeftWidth: 1, borderTopWidth: 1, borderColor: '#E8C66E', transform: [{ rotate: '45deg' }] },
  ok: { alignSelf: 'flex-end', paddingHorizontal: 16, minHeight: 36, justifyContent: 'center', borderRadius: 12, backgroundColor: '#E8BE5E' },
}));
