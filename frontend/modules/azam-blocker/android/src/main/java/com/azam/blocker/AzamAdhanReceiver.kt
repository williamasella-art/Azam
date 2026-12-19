package com.azam.blocker

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class AzamAdhanReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    if (intent?.action != AzamAdhanScheduler.ACTION_PLAY_ADHAN) return
    val appContext = context.applicationContext
    val entryId = intent.getStringExtra(AzamAdhanScheduler.EXTRA_ENTRY_ID) ?: return
    val config = BlockerStore.parse(appContext)
    val entry = BlockerStore.findScheduleEntry(appContext, entryId) ?: return
    // The adhan is the prayer call itself: it needs neither the blocker nor the accessibility service.
    if (!config.adhanSound || !config.adhanPrayers.contains(entry.prayer)) return
    if (config.completedCheckins.contains(entry.id) || BlockerStore.hasAdhanPlayed(appContext, entry.id)) return

    val serviceIntent = Intent(appContext, AzamAdhanPlaybackService::class.java).apply {
      action = AzamAdhanPlaybackService.ACTION_PLAY
      putExtra(AzamAdhanScheduler.EXTRA_ENTRY_ID, entry.id)
      putExtra(AzamAdhanScheduler.EXTRA_PRAYER, entry.prayer)
      putExtra(AzamAdhanScheduler.EXTRA_DATE, entry.date)
      putExtra(AzamAdhanScheduler.EXTRA_TIME, entry.time)
    }
    // A background-start restriction (or a killed process) must not crash the receiver.
    runCatching {
      if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
        appContext.startForegroundService(serviceIntent)
      } else {
        @Suppress("DEPRECATION")
        appContext.startService(serviceIntent)
      }
    }.onFailure { android.util.Log.w("Azam", "Service start refused", it) }
  }
}
