import React, { useEffect, useLayoutEffect, useSyncExternalStore } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';

/**
 * One layer over the whole app, inside the app's own window (Telegram-style): a screen can lift something above
 * every screen and sheet without opening an Android Dialog, which cost a new window (~0.15 s) each time.
 * Used by the guide spotlight. Only one thing shows at a time; the last one shown wins.
 */
let current: { id: number; node: React.ReactNode } | null = null;
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(listener => listener());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const read = () => current;

/** Shows `node` over the app while the calling component is mounted (and visible); Back runs `onBack`. */
export function useOverlayPortal(node: React.ReactNode, onBack: () => void) {
  const [id] = React.useState(() => nextId++);
  useLayoutEffect(() => {
    current = { id, node };
    emit();
  });
  useLayoutEffect(() => () => {
    if (current?.id === id) { current = null; emit(); }
  }, [id]);
  const back = React.useRef(onBack);
  useEffect(() => { back.current = onBack; });
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { back.current(); return true; });
    return () => subscription.remove();
  }, []);
}

export function OverlayPortalHost() {
  const shown = useSyncExternalStore(subscribe, read, read);
  if (!shown) return null;
  return <View style={StyleSheet.absoluteFill} pointerEvents="box-none">{shown.node}</View>;
}
