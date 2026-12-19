import React from 'react';
import type { WidgetTaskHandlerProps } from 'react-native-android-widget';
import { storage } from '@/src/utils/storage';
import { enqueueCheckin, type PrayerName } from '@/src/checkin-offline';
import { AyatWidget, CheckinWidget } from './AzamWidgets';
import { PrayerWidget } from './PrayerWidget';
import { ANDROID_WIDGETS, WIDGET_DATA_KEY, WidgetData, widgetCheckinState } from './widgetData';

function render(props: WidgetTaskHandlerProps, data: WidgetData | null) {
  const { widgetName: name, width, height } = props.widgetInfo;
  props.renderWidget(name === ANDROID_WIDGETS.ayat ? <AyatWidget data={data} />
    : name === ANDROID_WIDGETS.checkin ? <CheckinWidget data={data} />
      : <PrayerWidget data={data} size={name === ANDROID_WIDGETS.azanMini ? 'square' : 'wide'} width={width} height={height} />);
}

/** Headless task Android calls when a widget is added, resized, tapped or due for a periodic update (every 30 min). */
export async function widgetTaskHandler(props: WidgetTaskHandlerProps) {
  const data = (await storage.getItem<any>(WIDGET_DATA_KEY, null)) as WidgetData | null;
  switch (props.widgetAction) {
    case 'WIDGET_ADDED': case 'WIDGET_UPDATE': case 'WIDGET_RESIZED':
      render(props, data);
      break;
    case 'WIDGET_CLICK': {
      if (props.clickAction !== 'CHECKIN' || !data?.userId || !data.date) break;
      const prayer = String((props.clickActionData as any)?.prayer || '');
      // Re-check on tap: the widget may have been drawn before the prayer time started.
      const chip = widgetCheckinState(data).find(item => item.name === prayer);
      if (!chip || !chip.open || chip.done) { render(props, data); break; }
      // Queued like an offline check-in; the app syncs it with the server the next time it runs.
      await enqueueCheckin(data.userId, { date: data.date, prayer: prayer as PrayerName, completed: true, status: chip.status });
      const next: WidgetData = { ...data, done: [...new Set([...(data.done || []), prayer])] };
      await storage.setItem(WIDGET_DATA_KEY, next as any);
      render(props, next);
      break;
    }
    default: break;
  }
}
