import React from 'react';
import { View } from 'react-native';
import { makeStyles, useTheme } from '@/src/theme';
import { Art, Card, Icon, T, Tap } from '@/src/components/ui';
import { useI18n } from '@/src/i18n';
import { PRAYER_NAMES } from '@/src/checkin-offline';
import { REASON_ICON } from '@/src/prayer-status';
import { statusTone } from '@/src/components/PrayerStatusSheets';

type Insights = { days: number; counts: Record<'ontime' | 'late' | 'qadha' | 'missed', number>; missed_by_prayer: Record<string, number>; reasons: Record<string, number> };
const SEGMENTS = ['ontime', 'late', 'qadha', 'missed'] as const;

// The card shows its numbers and bars at once. It used to roll the headline number (a JS frame loop re-rendering the card
// ~90 times) and grow 4–9 bars by animating `width` (a new layout every frame) while the Progres tab was opening, which
// made the switch lag on the phone.
function Bar({ percent, color, height = 12, testID }: { percent: number; color: string; height?: number; testID?: string }) {
  return <View testID={testID} style={{ height, width: `${percent}%`, backgroundColor: color }} />;
}

export function InsightCard({ insights, onShare }: { insights?: Insights | null; onShare?: () => void }) {
  const s = useStyles(); const { colors } = useTheme(); const { t, prayer } = useI18n();
  const counts = insights?.counts || { ontime: 0, late: 0, qadha: 0, missed: 0 };
  const total = SEGMENTS.reduce((sum, key) => sum + (counts[key] || 0), 0);
  const rate = total ? Math.round((counts.ontime / total) * 100) : 0;
  if (!insights) return null;
  const missed = PRAYER_NAMES.map(name => ({ name, value: insights.missed_by_prayer?.[name] || 0 }));
  const maxMissed = Math.max(1, ...missed.map(item => item.value));
  const worst = missed.reduce((top, item) => item.value > top.value ? item : top, missed[0]);
  const reasons = Object.entries(insights.reasons || {}).slice(0, 4);
  return <Card testID="progress-insight-card" style={s.card}>
      <View style={s.rowBetween}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Art name="analytics" size={25} /><T weight="800" size={15}>{t('insight.title')}</T></View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><T size={11} muted>{t('insight.days', { n: insights.days })}</T>
          {onShare && total > 0 && <Tap testID="insight-share-open" onPress={onShare} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32 }}><Icon name="share-social" size={14} color={colors.brandDeep} /><T size={11} weight="800" color={colors.brandDeep}>{t('insight.share')}</T></Tap>}</View>
      </View>
      {total === 0 ? <T size={12} muted>{t('insight.empty')}</T> : <>
        <View style={s.headline}><T testID="insight-ontime-rate" size={40} weight="800" style={s.big}>{rate}%</T><T size={12} muted style={{ flex: 1 }}>{t('insight.ontimeRate', { n: rate })}</T></View>
        <View style={s.stack} accessibilityLabel={SEGMENTS.map(key => `${t(`status.${key}` as any)} ${counts[key]}`).join(', ')}>
          {SEGMENTS.map(key => counts[key] ? <Bar key={key} testID={`insight-bar-${key}`} percent={(counts[key] / total) * 100} color={statusTone(key, colors).bar} /> : null)}
        </View>
        <View style={s.legend}>{SEGMENTS.map(key => <View key={key} style={s.legendItem}><View style={[s.dot, { backgroundColor: statusTone(key, colors).bar }]} /><T size={11} muted>{t(`status.${key}` as any)} · <T size={11} weight="800">{counts[key]}</T></T></View>)}</View>
        <View style={s.divider} />
        <T size={13} weight="700">{t('insight.missedMost')}</T>
        {worst.value === 0 ? <T size={12} color={colors.success} weight="700">{t('insight.allGood')}</T> : <>
          <View style={{ gap: 8 }}>{missed.map(item => <View key={item.name} style={s.missRow}>
            <T size={12} weight={item.name === worst.name ? '800' : '500'} style={s.missLabel}>{prayer(item.name)}</T>
            <View style={s.missTrack}><Bar percent={(item.value / maxMissed) * 100} height={10} color={item.name === worst.name ? colors.error : colors.brandTertiary} /></View>
            <T size={12} weight="800" style={s.missValue}>{item.value}</T>
          </View>)}</View>
          <View style={s.focus}><Icon name="flag" size={14} color={colors.goldText} /><T size={12} weight="700" color={colors.goldText}>{t('insight.focus', { prayer: prayer(worst.name) })}</T></View>
        </>}
        {reasons.length > 0 && <>
          <View style={s.divider} />
          <T size={13} weight="700">{t('insight.reasons')}</T>
          <View style={s.reasons}>{reasons.map(([key, value]) => <View key={key} style={s.reason}><Icon name={REASON_ICON[key] || 'ellipse-outline'} size={14} color={colors.brandDeep} /><T size={12} weight="700">{t(`reason.${key}` as any)}</T><T size={12} muted>×{value}</T></View>)}</View>
        </>}
      </>}
  </Card>;
}

const useStyles = makeStyles(c => ({
  card: { gap: 12 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  headline: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  big: { letterSpacing: -1.5, lineHeight: 44, fontVariant: ['tabular-nums'] },
  stack: { flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', backgroundColor: c.surfaceTertiary },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  divider: { height: 1, backgroundColor: c.divider },
  missRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  missLabel: { width: 58 },
  missTrack: { flex: 1, height: 10, borderRadius: 5, overflow: 'hidden', backgroundColor: c.surfaceTertiary },
  missValue: { width: 22, textAlign: 'right', fontVariant: ['tabular-nums'] },
  focus: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, backgroundColor: c.goldSoft },
  reasons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  reason: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, minHeight: 32, borderRadius: 12, backgroundColor: c.brandSecondary },
}));
