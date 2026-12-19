import React, { useState } from 'react';
import { View } from 'react-native';
import { useApp } from '@/src/AppContext';
import { api } from '@/src/api';
import { hasPro } from '@/src/pro';
import { useI18n } from '@/src/i18n';
import { useTheme } from '@/src/theme';
import { PREVIEW_REASON, showProOffer } from '@/src/pro-offer';
import { Icon, T, Tap, Toggle } from './ui';

/**
 * Test builds only (EXPO_PUBLIC_DEV_TOOLS=1). The backend route answers 404 unless the server
 * also runs with AZAM_DEV_TOOLS=1, so a store build can never grant itself Pro.
 */
export const devToolsEnabled = process.env.EXPO_PUBLIC_DEV_TOOLS === '1';

export function DevProToggle() {
  const { settings, refreshProStatus, notify } = useApp();
  const { t } = useI18n(); const { colors } = useTheme();
  const [busy, setBusy] = useState(false);
  if (!devToolsEnabled) return null;
  const pro = hasPro(settings);
  const toggle = async () => {
    setBusy(true);
    try {
      await api('/dev/pro', { enabled: !pro });
      await refreshProStatus();
      notify(t(!pro ? 'ui4.dev.proOn' : 'ui4.dev.proOff'));
    } catch (error: any) {
      // Test builds reach the test server at 127.0.0.1:8001, which only works while the phone is on USB (adb reverse).
      const offline = [t('ui3.api.disconnected'), t('ui3.api.unreachable')].includes(error?.message);
      notify(offline ? t('ui4.dev.noServer') : error?.message || 'Dev Pro failed');
    }
    finally { setBusy(false); }
  };
  return <View style={{ gap: 10 }}>
    <View testID="dev-pro-toggle" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 20, backgroundColor: colors.goldSoft }}>
      <Icon name="flask-outline" size={20} color={colors.goldText} />
      <View style={{ flex: 1 }}><T size={14} weight="700">{t('ui4.dev.title')}</T><T size={12} muted>{t('ui4.dev.sub')}</T></View>
      <Toggle value={pro} disabled={busy} tone="gold" onValueChange={() => void toggle()} />
    </View>
    {/* The Pro offer (plans → gift → trial) with sample prices, also on a Pro account; nothing can be bought. */}
    <Tap testID="dev-offer-preview" onPress={() => showProOffer('plans', PREVIEW_REASON)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 20, backgroundColor: colors.goldSoft }}>
      <Icon name="gift-outline" size={20} color={colors.goldText} />
      <View style={{ flex: 1 }}><T size={14} weight="700">{t('ui10.dev.offerTitle')}</T><T size={12} muted>{t('ui10.dev.offerSub')}</T></View>
      <Icon name="chevron-forward" size={18} color={colors.goldText} />
    </Tap>
  </View>;
}
