import React, { memo } from 'react';
import { StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { useReducedMotion } from 'react-native-reanimated';
import { IMG } from '@/src/assets';
import { imageCache } from '@/src/image-cache';

const BACKGROUNDS: Record<string, number> = {
  Subuh: require('../../assets/images/prayer-hero/subuh.webp'),
  Zuhur: require('../../assets/images/prayer-hero/zuhur.webp'),
  Asar: require('../../assets/images/prayer-hero/asar.webp'),
  Magrib: IMG.heroBirds,
  Isya: IMG.heroBirds,
};

/** The scene follows the prayer displayed on the card, including tomorrow's Subuh. */
export const PrayerHeroBackground = memo(function PrayerHeroBackground({ prayerName }: { prayerName?: string }) {
  const reduceMotion = useReducedMotion();
  const source = BACKGROUNDS[prayerName || 'Isya'] || IMG.heroBirds;
  return <Image
    testID={`hero-sky-${prayerName || 'night'}`}
    source={source}
    placeholder={IMG.heroBirds}
    contentFit="cover"
    placeholderContentFit="cover"
    transition={reduceMotion ? 0 : 700}
    cachePolicy={imageCache(source)}
    style={StyleSheet.absoluteFill}
    pointerEvents="none"
    accessible={false}
  />;
});
