import React, { useEffect } from 'react';
import { View } from 'react-native';
import { useApp, useModal } from '@/src/AppContext';
import { useI18n } from '@/src/i18n';
import { makeStyles, useTheme } from '@/src/theme';
import { storage } from '@/src/utils/storage';
import { Art, Button, Icon, T } from './ui';

const PERKS = [['sunnah', 'pro.f.sunnah'], ['night', 'pro.f.dark'], ['alarm', 'settings.alarm'], ['rain', 'pro.f.sound'], ['palette', 'ui8.bd.title']] as const;

/** Greets a new Pro member once (per account), the first time the entitlement is active. */
export function ProWelcomeWatcher() {
  const { user, proAccess, setModal } = useApp(); const modal = useModal();
  const active = !!proAccess?.active; const userId = user?.user_id; const idle = !modal;
  useEffect(() => {
    if (!userId || !active || !idle) return;
    let live = true;
    const key = `pro-welcomed-${userId}`;
    void storage.getItem(key, false).then(async seen => {
      if (seen || !live) return;
      await storage.setItem(key, true);
      setModal((current: any) => current || { type: 'pro-welcome', title: ' ' });
    });
    return () => { live = false; };
  }, [userId, active, idle, setModal]);
  return null;
}

export function ProWelcomeSheet() {
  const { setModal } = useApp(); const { t } = useI18n(); const { colors } = useTheme(); const s = useStyles();
  return <View style={s.body} testID="pro-welcome">
    <View style={s.crown}><Art name="crown" size={76} /></View>
    <T size={22} weight="800" style={s.center}>{t('ui9.pro.welcomeTitle')}</T>
    <T size={13} muted style={s.center}>{t('ui9.pro.welcomeBody')}</T>
    <View style={s.perks}>{PERKS.map(([icon, key]) => <View key={key} style={s.perk}>
      <View style={s.tile}><Art name={icon} size={26} /></View>
      <T size={13} weight="700" style={{ flex: 1 }} numberOfLines={1}>{t(key)}</T>
      <Icon name="checkmark-circle" size={18} color={colors.success} />
    </View>)}</View>
    <Button testID="pro-welcome-start" title={t('ui9.pro.welcomeStart')} variant="gold" icon="sparkles" onPress={() => setModal(null)} />
  </View>;
}

const useStyles = makeStyles(c => ({
  body: { gap: 14 },
  crown: { alignSelf: 'center', width: 112, height: 112, borderRadius: 56, alignItems: 'center', justifyContent: 'center', backgroundColor: c.goldSoft, borderWidth: 2, borderColor: c.gold },
  center: { textAlign: 'center' },
  perks: { gap: 0, borderRadius: 18, borderWidth: 1, borderColor: c.borderStrong, overflow: 'hidden' },
  perk: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: 1, borderTopColor: c.divider, marginTop: -1 },
  tile: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: c.tile, borderWidth: 1, borderColor: c.tileBorder },
}));
