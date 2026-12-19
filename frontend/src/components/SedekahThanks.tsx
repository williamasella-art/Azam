import React from 'react';
import { Image, View } from 'react-native';
import Animated, { Easing, FadeInDown } from 'react-native-reanimated';
import { useApp, useModal } from '@/src/AppContext';
import { useI18n } from '@/src/i18n';
import { STORY_ART } from '@/src/assets';
import { makeStyles, useTheme } from '@/src/theme';
import { Button, T } from './ui';

// The prayer said for whoever gives sedekah or zakat, shown in Arabic in every language with its meaning below.
// One phrase per line, no Arabic commas: in Amiri the comma sat on the last letter and read like a mim (أعطيتم).
const GIVER_DUA = 'آجَرَكَ اللّٰهُ فِيمَا أَعْطَيْتَ\nوَبَارَكَ لَكَ فِيمَا أَبْقَيْتَ\nوَجَعَلَهُ لَكَ طَهُورًا';
// Calm entrance like the check-in sheet: a short rise and fade, one after another, no overshoot.
const ENTER = (index: number) => FadeInDown.delay(90 + index * 70).duration(320).easing(Easing.out(Easing.cubic));

/** After a gift: a prayer for the giver and the Friday it is given out, until "Aamiin" closes it. */
export function SedekahThanksSheet() {
  const { setModal } = useApp(); const modal = useModal(); const s = useStyles(); const { colors } = useTheme(); const { t, lang } = useI18n();
  return <View style={s.body} testID="sedekah-thanks">
    <Animated.View entering={ENTER(0)} style={s.art}><Image source={STORY_ART.sedekahDua} style={s.artImage} resizeMode="contain" accessibilityIgnoresInvertColors /></Animated.View>
    <Animated.View entering={ENTER(1)} style={s.dua}>
      <T arabic size={22} style={s.center}>{GIVER_DUA}</T>
      {lang !== 'ar' && <T size={13} muted style={s.center}>{t('sedekah.thanksDua')}</T>}
    </Animated.View>
    <Animated.View entering={ENTER(2)} style={s.note}>
      <T size={14} weight="600" style={s.center} testID="sedekah-thanks-body">{t('sedekah.thanksBody', { amount: modal.amount, date: modal.date })}</T>
      {!!modal.test && <T size={11} weight="700" color={colors.warning} style={s.center}>{t('sedekah.thanksTest')}</T>}
    </Animated.View>
    <Button testID="sedekah-thanks-close" title={t('sedekah.amin')} icon="heart" onPress={() => setModal(null)} />
  </View>;
}

const useStyles = makeStyles(c => ({
  body: { gap: 16, paddingTop: 4 },
  center: { textAlign: 'center' },
  // The two story characters in dua, standing up from the tile's bottom edge (as on the Sedekah screen).
  art: { height: 140, borderRadius: 20, alignItems: 'center', justifyContent: 'flex-end', overflow: 'hidden', backgroundColor: c.tile, borderWidth: 1, borderColor: c.tileBorder },
  artImage: { width: '100%', height: 130 },
  dua: { gap: 8, padding: 16, borderRadius: 20, backgroundColor: c.paper, borderWidth: 1, borderColor: c.paperBorder },
  note: { gap: 6, paddingHorizontal: 6 },
}));
