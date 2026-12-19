import React from 'react';
import { FlexWidget, TextWidget } from 'react-native-android-widget';
import { themes } from '@/src/theme';
import { translate } from '@/src/i18n';
import { WidgetData, widgetCheckinState } from './widgetData';

// Widgets render natively outside React; they use the app's static "Langit" tokens.
// Text goes through translate() (no hooks); a widget is redrawn when the app syncs, so a language change shows up then.
const c =themes.light as unknown as Record<keyof typeof themes.light, `#${string}`>;
const FONT = 'PlusJakartaSans-Bold';

/** Home/lock-screen widget: today's verse. */
export function AyatWidget({ data }: { data: WidgetData | null }) {
  const verse = data?.verse;
  return <FlexWidget clickAction="OPEN_APP" style={{ height: 'match_parent', width: 'match_parent', backgroundColor: c.pageTop, borderRadius: 24, padding: 16, flexDirection: 'column', justifyContent: 'space-between' }}>
    <FlexWidget style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', width: 'match_parent' }}>
      <TextWidget text={translate('ui3.widget.verseTitle')} style={{ fontSize: 10, color: c.brandTertiary, fontFamily: FONT, letterSpacing: 0.6 }} />
      <TextWidget text={verse ? translate('ui3.common.quranRef', { s: verse.surah, n: verse.nomorAyat }) : ''} style={{ fontSize: 10, color: c.goldText, fontFamily: FONT }} />
    </FlexWidget>
    <TextWidget text={verse?.teksArab || translate('ui3.widget.openToLoadVerse')} maxLines={2} style={{ fontSize: 20, color: c.onSurface, textAlign: 'right', width: 'match_parent', fontFamily: 'Amiri' }} />
    <TextWidget text={verse ? `“${verse.teksIndonesia}”` : translate('ui3.widget.verseAfterOpen')} maxLines={3} style={{ fontSize: 11, color: c.onSurfaceSecondary, width: 'match_parent', fontFamily: 'PlusJakartaSans-Medium' }} />
  </FlexWidget>;
}

// The next-prayer widgets (AzamAzan 4×2, AzamAzanMini 2×2) live in PrayerWidget.tsx.

/** Quick check-in widget: five chips, one tap logs a prayer whose time has started. */
export function CheckinWidget({ data }: { data: WidgetData | null }) {
  const labels = data?.labels;
  if (!data || !data.userId || !labels) {
    return <FlexWidget clickAction="OPEN_APP" style={{ height: 'match_parent', width: 'match_parent', backgroundColor: c.pageTop, borderRadius: 24, padding: 16, justifyContent: 'center', alignItems: 'center' }}>
      <TextWidget text={labels?.openApp || translate('ui3.widget.openToEnable')} style={{ fontSize: 12, color: c.onSurface, fontFamily: FONT, textAlign: 'center' }} />
    </FlexWidget>;
  }
  const chips = widgetCheckinState(data);
  const count = chips.filter(chip => chip.done).length;
  return <FlexWidget style={{ height: 'match_parent', width: 'match_parent', backgroundColor: c.pageTop, borderRadius: 24, padding: 14, flexDirection: 'column', justifyContent: 'space-between' }}>
    <FlexWidget clickAction="OPEN_APP" style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', width: 'match_parent' }}>
      <TextWidget text={labels.heading} style={{ fontSize: 10, color: c.brandTertiary, fontFamily: FONT, letterSpacing: 0.6 }} />
      <TextWidget text={count === 5 ? labels.allDone : `${count}/5`} style={{ fontSize: 11, color: count === 5 ? c.success : c.goldText, fontFamily: FONT }} />
    </FlexWidget>
    <FlexWidget style={{ flexDirection: 'row', justifyContent: 'space-between', width: 'match_parent' }}>
      {chips.map(chip => <FlexWidget key={chip.name}
        clickAction={chip.done ? 'OPEN_APP' : chip.open ? 'CHECKIN' : 'OPEN_APP'} clickActionData={{ prayer: chip.name, status: chip.status }}
        style={{ width: 52, height: 62, borderRadius: 16, alignItems: 'center', justifyContent: 'center', flexDirection: 'column',
          backgroundColor: chip.done ? c.success : chip.open ? c.brandDeep : c.surface }}>
        <TextWidget text={chip.done ? '✓' : chip.time.replace(':', '.')} style={{ fontSize: chip.done ? 18 : 11, color: chip.done || chip.open ? c.white : c.onSurfaceSecondary, fontFamily: FONT }} />
        <TextWidget text={labels.prayers[chip.name] || chip.name} maxLines={1} style={{ fontSize: 10, color: chip.done || chip.open ? c.white : c.onSurfaceSecondary, fontFamily: 'PlusJakartaSans-Medium' }} />
      </FlexWidget>)}
    </FlexWidget>
  </FlexWidget>;
}
