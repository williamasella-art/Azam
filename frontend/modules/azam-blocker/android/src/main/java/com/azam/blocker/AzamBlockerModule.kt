package com.azam.blocker

import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.view.WindowManager
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class AzamBlockerModule : Module() {
  private var heading: AzamHeadingSensor? = null
  private var proximity: AzamProximitySensor? = null
  private var cameraLight: AzamCameraLight? = null
  private var speech: AzamSpeechListener? = null
  private var soundPick: Promise? = null
  private var powerSaveReceiver: BroadcastReceiver? = null

  private fun powerSaveOn(): Boolean {
    val power = appContext.reactContext?.getSystemService(Context.POWER_SERVICE) as? PowerManager
    return power?.isPowerSaveMode == true
  }

  private fun stopPowerSaveWatch() {
    val receiver = powerSaveReceiver ?: return
    powerSaveReceiver = null
    try { appContext.reactContext?.unregisterReceiver(receiver) } catch (_: Exception) { /* already gone with the context */ }
  }

  private fun speechListener(): AzamSpeechListener {
    speech?.let { return it }
    val created = AzamSpeechListener(requireNotNull(appContext.reactContext)) { sendEvent("onSpeech", it) }
    speech = created
    return created
  }

  override fun definition() = ModuleDefinition {
    Name("AzamBlocker")

    Events("onHeading", "onProximity", "onCameraLight", "onSpeech", "onAppClosed", "onPowerSave")

    // Battery Saver ("Penghemat baterai"): while it is on, Azam's moving decorations stay still (src/lite.ts), the way
    // Telegram's power saving follows it. The receiver reports each change while the app runs.
    Function("isPowerSaveMode") { powerSaveOn() }
    Function("startPowerSaveWatch") {
      val context = appContext.reactContext ?: return@Function false
      if (powerSaveReceiver == null) {
        val receiver = object : BroadcastReceiver() {
          override fun onReceive(c: Context?, intent: Intent?) { sendEvent("onPowerSave", mapOf("on" to powerSaveOn())) }
        }
        val filter = IntentFilter(PowerManager.ACTION_POWER_SAVE_MODE_CHANGED)
        if (Build.VERSION.SDK_INT >= 33) context.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
        else context.registerReceiver(receiver, filter)
        powerSaveReceiver = receiver
      }
      true
    }
    Function("stopPowerSaveWatch") { stopPowerSaveWatch() }

    // Back only moves Azam's task behind (MainActivity.invokeDefaultOnBackPressed), so a finishing activity means
    // the user swiped Azam away in Recents: murottal and the calm sounds then stop for good. An activity the system
    // reclaims in the background is not finishing, and keeps them playing.
    OnActivityDestroys {
      val activity = appContext.currentActivity
      if (activity == null || (activity.isFinishing && !activity.isChangingConfigurations)) sendEvent("onAppClosed", mapOf("finishing" to true))
    }

    // Fast true-north heading for the Qibla compass (see AzamHeadingSensor).
    Function("startHeading") { latitude: Double?, longitude: Double? ->
      val context = requireNotNull(appContext.reactContext)
      val sensor = heading ?: AzamHeadingSensor(context) { value, accuracy ->
        sendEvent("onHeading", mapOf("heading" to value, "accuracy" to accuracy))
      }.also { heading = it }
      sensor.start(latitude, longitude)
    }

    Function("stopHeading") { heading?.stop() }

    // Near/far from the proximity sensor by the front camera (rak'ah counter).
    Function("startProximity") {
      val context = requireNotNull(appContext.reactContext)
      val sensor = proximity ?: AzamProximitySensor(context) { distance, max, near ->
        sendEvent("onProximity", mapOf("distance" to distance, "max" to max, "near" to near))
      }.also { proximity = it }
      sensor.start()
    }

    Function("stopProximity") { proximity?.stop() }

    // Light level from the front camera (rak'ah counter on phones whose light sensor reads 0).
    // Needs the CAMERA permission; only an average brightness per frame is read, nothing is kept.
    Function("startCameraLight") {
      val context = requireNotNull(appContext.reactContext)
      val meter = cameraLight ?: AzamCameraLight(
        context,
        { lux -> sendEvent("onCameraLight", mapOf("lux" to lux)) },
        { reason -> sendEvent("onCameraLight", mapOf("lux" to -1.0, "error" to reason)) },
      ).also { cameraLight = it }
      meter.start()
    }

    Function("stopCameraLight") { cameraLight?.stop() }

    Function("hasFrontCamera") { AzamCameraLight.hasFrontCamera(requireNotNull(appContext.reactContext)) }

    Function("hasProximity") {
      val context = requireNotNull(appContext.reactContext)
      val manager = context.getSystemService(android.content.Context.SENSOR_SERVICE) as android.hardware.SensorManager
      manager.getDefaultSensor(android.hardware.Sensor.TYPE_PROXIMITY) != null
    }

    // Hold-to-speak for the dzikir alarm: the phone's speech service turns speech into text guesses.
    Function("speechAvailable") { speechListener().available() }
    Function("startSpeech") { language: String, hint: String -> speechListener().start(language, hint) }
    Function("stopSpeech") { speech?.stop() }
    Function("cancelSpeech") { speech?.cancel() }

    // Shows the ringing alarm over the lock screen and keeps the screen on until it is turned off.
    Function("setAlarmWindow") { active: Boolean ->
      val activity = appContext.currentActivity
      activity?.runOnUiThread {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
          activity.setShowWhenLocked(active)
          activity.setTurnScreenOn(active)
        } else {
          @Suppress("DEPRECATION")
          val flags = WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
          if (active) activity.window.addFlags(flags) else activity.window.clearFlags(flags)
        }
        if (active) activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      }
      activity != null
    }

    OnDestroy {
      stopPowerSaveWatch()
      AzamAlarmSounds.stopPreview()
      soundPick?.resolve(null)
      soundPick = null
      speech?.cancel()
      speech = null
      heading?.stop()
      heading = null
      proximity?.stop()
      proximity = null
      cameraLight?.stop()
      cameraLight = null
    }

    AsyncFunction("validateProEntitlement") { proof: String, userId: String ->
      AzamProEntitlement.validate(requireNotNull(appContext.reactContext), proof, userId)
    }

    AsyncFunction("configure") { config: Map<String, Any?> ->
      val context = requireNotNull(appContext.reactContext)
      BlockerStore.save(context, config)
      AzamBlockerScheduler.reconcile(context)
      AzamAccessibilityService.instance?.onBlockerConfigChanged()
      AzamScheduleWorker.schedule(context)
      AzamAdhanScheduler.reconcile(context)
    }

    AsyncFunction("getStatus") {
      val context = requireNotNull(appContext.reactContext)
      mapOf(
        "supported" to true,
        "enabled" to BlockerStore.isEnabled(context),
        "serviceEnabled" to AzamAccessibilityService.isEnabled(context),
        // Enabled in Settings is not enough: after a crash or update the service can be unbound.
        "serviceRunning" to AzamAccessibilityService.isRunning(),
        "batteryUnrestricted" to (context.getSystemService(PowerManager::class.java)?.isIgnoringBatteryOptimizations(context.packageName) == true),
        "manufacturer" to Build.MANUFACTURER.lowercase(),
        "emergencyLeft" to EmergencyStore.remaining(context),
        "emergencyAllowance" to EmergencyStore.allowance(context),
      )
    }

    /** Opens the system list of battery-optimisation exemptions (no special permission needed). */
    Function("openBatterySettings") {
      val context = requireNotNull(appContext.reactContext)
      val intents = listOf(
        Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.parse("package:${context.packageName}")),
      )
      for (intent in intents) {
        val opened = runCatching { context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); true }.getOrDefault(false)
        if (opened) return@Function true
      }
      false
    }

    AsyncFunction("getAlarmTimingStatus") {
      val context = requireNotNull(appContext.reactContext)
      AzamDzikirAlarmScheduler.timingStatus(context)
    }

    AsyncFunction("openExactAlarmSettings") {
      val context = requireNotNull(appContext.reactContext)
      AzamDzikirAlarmScheduler.openExactAlarmSettings(context)
    }

    AsyncFunction("configureLockVerse") { json: String ->
      AzamLockVerse.configure(requireNotNull(appContext.reactContext), json)
    }

    AsyncFunction("previewLockVerse") { json: String ->
      AzamLockVerse.preview(requireNotNull(appContext.reactContext), json)
    }

    Function("lockVerseStatus") {
      AzamLockVerse.status(requireNotNull(appContext.reactContext))
    }

    Function("openLockScreenSettings") { carousel: Boolean ->
      AzamLockVerse.openSettings(requireNotNull(appContext.reactContext), carousel)
    }

    AsyncFunction("openFullScreenAlarmSettings") {
      val context = requireNotNull(appContext.reactContext)
      AzamDzikirAlarmScheduler.openFullScreenSettings(context)
    }

    AsyncFunction("openAccessibilitySettings") {
      val context = requireNotNull(appContext.reactContext)
      context.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      })
    }

    AsyncFunction("completeCheckin") { checkinId: String, completed: Boolean, returnToTarget: Boolean ->
      val context = requireNotNull(appContext.reactContext)
      BlockerStore.setCompleted(context, checkinId, completed)
      AzamBlockerScheduler.reconcile(context)
      if (completed) AzamAdhanPlaybackService.stop(context)
      AzamAdhanScheduler.reconcile(context)
      AzamAccessibilityService.instance?.onNativeCheckin(checkinId, completed, returnToTarget)
    }

    AsyncFunction("consumeCheckinToken") { checkinId: String, token: String ->
      val context = requireNotNull(appContext.reactContext)
      BlockerStore.consumeCheckinToken(context, checkinId, token)
    }

    AsyncFunction("clearConfig") {
      val context = requireNotNull(appContext.reactContext)
      BlockerStore.clear(context)
      AzamBlockerScheduler.cancel(context)
      AzamAdhanScheduler.cancel(context)
      AzamDzikirAlarmScheduler.clear(context)
      AzamScheduleWorker.cancel(context)
      AzamAccessibilityService.instance?.onBlockerConfigChanged()
    }

    AsyncFunction("previewAdhan") { prayer: String? ->
      val context = requireNotNull(appContext.reactContext)
      AzamAdhanPlaybackService.preview(context, prayer)
    }

    AsyncFunction("stopAdhanPreview") {
      val context = requireNotNull(appContext.reactContext)
      AzamAdhanPlaybackService.stop(context)
    }

    AsyncFunction("pauseAdhanPreview") {
      val context = requireNotNull(appContext.reactContext)
      AzamAdhanPlaybackService.pausePreview(context)
    }

    AsyncFunction("resumeAdhanPreview") {
      val context = requireNotNull(appContext.reactContext)
      AzamAdhanPlaybackService.resumePreview(context)
    }

    AsyncFunction("getAdhanStatus") {
      val context = requireNotNull(appContext.reactContext)
      AzamAdhanPlaybackService.playbackStatus(context)
    }

    AsyncFunction("stopAdhan") {
      val context = requireNotNull(appContext.reactContext)
      AzamAdhanPlaybackService.stop(context)
    }

    AsyncFunction("setAdhanVolume") { level: Double ->
      val context = requireNotNull(appContext.reactContext)
      BlockerStore.setAdhanVolume(context, level.toFloat())
      AzamAdhanPlaybackService.applyVolume()
    }

    AsyncFunction("getAdhanVolume") {
      val context = requireNotNull(appContext.reactContext)
      BlockerStore.adhanVolume(context).toDouble()
    }

    AsyncFunction("getAdhanPreviewStatus") {
      val context = requireNotNull(appContext.reactContext)
      AzamAdhanPlaybackService.previewStatus(context)
    }

    AsyncFunction("speakDzikir") { text: String ->
      val context = requireNotNull(appContext.reactContext)
      AzamDzikirSpeech.speak(context, text)
    }

    AsyncFunction("stopDzikir") {
      AzamDzikirSpeech.stop()
    }

    AsyncFunction("getDzikirSpeechStatus") {
      AzamDzikirSpeech.status()
    }

    AsyncFunction("configureDzikirAlarms") { payload: String ->
      val context = requireNotNull(appContext.reactContext)
      AzamDzikirAlarmScheduler.configure(context, payload)
    }

    AsyncFunction("scheduleDzikirSnooze") { alarmId: String, label: String, phrase: String, audioUri: String, seconds: Long, tone: String ->
      val context = requireNotNull(appContext.reactContext)
      AzamDzikirAlarmScheduler.scheduleSnooze(context, alarmId.substringBefore(":snooze:"), label, phrase, audioUri, seconds, tone)
    }

    // The alarm screen rings its alarm through the same service (a no-op when it is already ringing).
    AsyncFunction("ringDzikirAlarm") { alarmId: String, label: String, phrase: String, audioUri: String, tone: String, snoozeSeconds: Long ->
      val context = requireNotNull(appContext.reactContext)
      if (!AzamDzikirAlarmScheduler.isEntitlementActive(context)) return@AsyncFunction false
      val intent = Intent(context, AzamDzikirAlarmService::class.java).apply {
        action = AzamDzikirAlarmService.ACTION_PLAY
        putExtra(AzamDzikirAlarmScheduler.EXTRA_ALARM_ID, alarmId)
        putExtra(AzamDzikirAlarmScheduler.EXTRA_LABEL, label)
        putExtra(AzamDzikirAlarmScheduler.EXTRA_PHRASE, phrase)
        putExtra(AzamDzikirAlarmScheduler.EXTRA_AUDIO_URI, audioUri)
        putExtra(AzamDzikirAlarmScheduler.EXTRA_TONE, tone)
        putExtra(AzamDzikirAlarmScheduler.EXTRA_SNOOZE_SECONDS, snoozeSeconds)
      }
      runCatching {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
      }.isSuccess
    }

    Function("ringingDzikirAlarm") { AzamDzikirAlarmService.ringingAlarmId().orEmpty() }
    Function("duckDzikirAlarm") { value: Boolean -> AzamDzikirAlarmService.setDucked(value) }

    // The alarm rings with the phone's own alarm sounds: name one, pick another, listen in the app.
    Function("alarmSoundTitle") { tone: String -> AzamAlarmSounds.title(requireNotNull(appContext.reactContext), tone) }
    AsyncFunction("pickAlarmSound") { current: String, title: String, promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) { promise.resolve(null); return@AsyncFunction }
      soundPick?.resolve(null)
      soundPick = promise
      try {
        activity.startActivityForResult(AzamAlarmSounds.pickerIntent(activity, current, title), AzamAlarmSounds.PICK_REQUEST_CODE)
      } catch (_: Exception) {
        soundPick = null
        promise.resolve(null)
      }
    }
    OnActivityResult { _, payload ->
      if (payload.requestCode != AzamAlarmSounds.PICK_REQUEST_CODE) return@OnActivityResult
      val promise = soundPick ?: return@OnActivityResult
      soundPick = null
      if (payload.resultCode != Activity.RESULT_OK) { promise.resolve(null); return@OnActivityResult }
      val context = appContext.reactContext
      val tone = AzamAlarmSounds.pickedTone(payload.data)
      promise.resolve(mapOf("tone" to tone, "title" to (context?.let { AzamAlarmSounds.title(it, tone) } ?: "")))
    }
    Function("previewAlarmSound") { tone: String, volume: Double, loop: Boolean, maxMillis: Double ->
      AzamAlarmSounds.startPreview(requireNotNull(appContext.reactContext), tone, volume.toFloat(), loop, maxMillis.toLong())
    }
    Function("setAlarmPreviewVolume") { volume: Double -> AzamAlarmSounds.setPreviewVolume(volume.toFloat()) }
    Function("stopAlarmPreview") { AzamAlarmSounds.stopPreview() }

    AsyncFunction("stopDzikirAlarm") {
      val context = requireNotNull(appContext.reactContext)
      AzamDzikirAlarmService.stop(context)
    }

    AsyncFunction("configureReels") { payload: String ->
      val context = requireNotNull(appContext.reactContext)
      ReelsStore.configure(context, payload)
      AzamAccessibilityService.instance?.onReelsConfigChanged()
    }

    // Launcher apps with cached icon files, for the blocker and time-limit pickers (runs off the main thread).
    AsyncFunction("getInstalledApps") {
      InstalledApps.list(requireNotNull(appContext.reactContext))
    }

    AsyncFunction("getReelsStatus") {
      ReelsStore.statusMap(requireNotNull(appContext.reactContext))
    }

    AsyncFunction("clearDzikirAlarms") {
      val context = requireNotNull(appContext.reactContext)
      AzamDzikirAlarmScheduler.clear(context)
    }
  }
}
