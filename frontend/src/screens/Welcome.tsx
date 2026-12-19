import React from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useApp } from '@/src/AppContext';
import { makeStyles, useTheme } from '@/src/theme';
import { Art, Badge, Bg, Button, Icon, Logo, T, Tap } from '@/src/components/ui';
import { AzamMark } from '@/src/components/intro/Scenes';
import { useI18n } from '@/src/i18n';
import { QUIET_SCROLL } from '@/src/scroll';

export function Welcome() {
  const { guest, google, loading, authError, setShowIntro } = useApp(); const s = useStyles(); const { colors } = useTheme(); const insets = useSafeAreaInsets(); const { t } = useI18n();
  const features = [['shield-checkmark-outline', t('ui2.welcome.feat1')], ['flame-outline', t('ui2.welcome.feat2')], ['book-outline', t('ui2.welcome.feat3')]];
  return <View style={s.root}><ScrollView scrollEventThrottle={QUIET_SCROLL} contentContainerStyle={[s.welcome, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 20 }]} showsVerticalScrollIndicator={false}>
    <Animated.View entering={FadeInDown.duration(300)} style={s.hero}>
      <AzamMark size={104} />
      <Badge text={t('ui2.welcome.appBlocker')} icon="shield-checkmark-outline" style={s.badge} />
      <T size={34} weight="800" style={s.title}>{t('ui2.welcome.headline')}</T>
      <T muted size={15} weight="500" style={s.description}>{t('ui2.welcome.desc')}</T>
      <View style={s.features}>{features.map(([icon, text]) => <View key={icon} style={s.feature}><Art name={icon} size={22} /><T size={13} weight="600">{text}</T></View>)}</View>
    </Animated.View>
    <View style={s.actions}>{authError ? <T testID="auth-error" color={colors.error} style={s.center}>{authError}</T> : null}
      <Button testID="google-login-button" title={t('ui2.welcome.google')} icon="logo-google" onPress={google} loading={loading} variant="paper" />
      <Button testID="guest-login-button" title={t('ui2.welcome.guest')} icon="arrow-forward" onPress={guest} loading={loading} />
      <Tap testID="welcome-intro-button" onPress={() => setShowIntro(true)} style={s.link}><Icon name="play-circle-outline" size={16} color={colors.onBrandSecondary} /><T size={12} weight="600" color={colors.onBrandSecondary}>{t('ui2.welcome.replay')}</T></Tap>
      <T size={11} muted style={s.center}>{t('ui2.welcome.privacy')}</T>
    </View>
  </ScrollView></View>;
}
export function Loading() {
  const s = useStyles(); const { colors } = useTheme(); return <Bg style={s.loading}><Logo size={72} /><T size={26} weight="800">Azam</T><ActivityIndicator color={colors.brandPrimary} /></Bg>;
}
const useStyles = makeStyles(c => ({
  root: { flex: 1, backgroundColor: c.pageTop },
  welcome: { flexGrow: 1, paddingHorizontal: 20, gap: 24 },
  hero: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }, badge: { alignSelf: 'center', marginTop: 8 },
  title: { textAlign: 'center', lineHeight: 40, letterSpacing: -1 }, description: { textAlign: 'center', lineHeight: 22, maxWidth: 360 },
  features: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 4 },
  feature: { flexDirection: 'row', gap: 6, alignItems: 'center', height: 36, paddingHorizontal: 14, borderRadius: 18, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  actions: { gap: 12 }, center: { textAlign: 'center' }, link: { flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', minHeight: 44 },
  loading: { justifyContent: 'center', alignItems: 'center', gap: 16 },
}));
