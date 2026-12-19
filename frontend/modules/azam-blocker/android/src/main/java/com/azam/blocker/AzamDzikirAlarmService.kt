package com.azam.blocker

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager

/**
 * Foreground service that rings a dzikir alarm: the phone's alarm sound (or one the user picked from the
 * phone, or their own recording) loops on
 * the alarm volume, getting louder over the first seconds, with vibration. It never turns itself off for
 * a tap: the notification opens Azam's alarm screen, where the user holds the microphone and says the
 * chosen dhikr. Only that screen (after a match), Snooze, or the 30-minute safety limit stop it.
 */
class AzamDzikirAlarmService : Service() {
  private var mediaPlayer: MediaPlayer? = null
  private var audioManager: AudioManager? = null
  private var audioFocusRequest: AudioFocusRequest? = null
  private var token: String? = null
  private var currentPhrase: String? = null
  private var activeAudioUri: String? = null
  private var activeTone: String = ""
  private var activeAlarmId: String? = null
  private var activeLabel: String = "Alarm dzikir"
  private var snoozeSeconds: Long = 300L
  private var finishing = false
  private var ducked = false
  private var rampVolume = START_VOLUME
  private val mainHandler = Handler(Looper.getMainLooper())

  override fun onCreate() {
    super.onCreate()
    createNotificationChannel()
    instance = this
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      finishService()
      return START_NOT_STICKY
    }
    if (intent?.action != ACTION_PLAY) return START_NOT_STICKY
    val label = intent.getStringExtra(AzamDzikirAlarmScheduler.EXTRA_LABEL).orEmpty().ifBlank { "Alarm dzikir" }
    val phrase = intent.getStringExtra(AzamDzikirAlarmScheduler.EXTRA_PHRASE)?.trim().orEmpty()
    val alarmId = intent.getStringExtra(AzamDzikirAlarmScheduler.EXTRA_ALARM_ID)
    // Promote first: every exit below must happen after startForeground() or Android crashes
    // the app for a foreground-service start that never became foreground.
    runCatching { startForeground(NOTIFICATION_ID, notification(label, phrase, alarmId)) }
    if (!AzamDzikirAlarmScheduler.isEntitlementActive(this) || phrase.isEmpty()) {
      finishService()
      return START_NOT_STICKY
    }
    // The alarm screen asks to ring the alarm it shows; an alarm already ringing keeps going untouched.
    if (token != null && alarmId != null && alarmId == activeAlarmId) return START_NOT_STICKY
    stopSound()
    activeAlarmId = alarmId
    activeLabel = label
    snoozeSeconds = intent.getLongExtra(AzamDzikirAlarmScheduler.EXTRA_SNOOZE_SECONDS, 300L)
    currentPhrase = phrase
    activeAudioUri = intent.getStringExtra(AzamDzikirAlarmScheduler.EXTRA_AUDIO_URI)?.trim()?.ifBlank { null }
    activeTone = intent.getStringExtra(AzamDzikirAlarmScheduler.EXTRA_TONE)?.trim().orEmpty()
    startForeground(NOTIFICATION_ID, notification(label, phrase, alarmId))
    requestAudioFocus()
    val nextToken = "azam-dzikir-${System.currentTimeMillis()}"
    token = nextToken
    ducked = false
    rampVolume = START_VOLUME
    scheduleEntitlementGuard(nextToken)
    scheduleRamp(nextToken)
    mainHandler.postDelayed({ if (token == nextToken) finishService() }, MAX_RING_MILLIS)
    // The user's own recording first, else the phone's alarm sound they picked (or the phone's default).
    val sources = listOfNotNull(activeAudioUri?.let { Uri.parse(it) }) + AzamAlarmSounds.sources(this, activeTone)
    playFirst(sources, nextToken)
    startVibration()
    return START_NOT_STICKY
  }

  /** Plays the first source that opens, looping on the alarm stream. */
  private fun playFirst(sources: List<Uri>, expectedToken: String) {
    val source = sources.firstOrNull() ?: return
    try {
      val player = MediaPlayer()
      mediaPlayer = player
      player.setAudioAttributes(AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ALARM)
        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
        .build())
      runCatching { player.setWakeMode(applicationContext, PowerManager.PARTIAL_WAKE_LOCK) }
      player.setDataSource(applicationContext, source)
      player.isLooping = true
      player.setOnPreparedListener { prepared ->
        if (!finishing && token == expectedToken && mediaPlayer === prepared) {
          applyVolume()
          prepared.start()
        } else prepared.release()
      }
      player.setOnErrorListener { failed, _, _ ->
        if (mediaPlayer === failed) {
          runCatching { failed.reset() }
          runCatching { failed.release() }
          mediaPlayer = null
          if (!finishing && token == expectedToken) playFirst(sources.drop(1), expectedToken)
        }
        true
      }
      player.prepareAsync()
    } catch (_: Exception) {
      mediaPlayer?.runCatching { reset(); release() }
      mediaPlayer = null
      playFirst(sources.drop(1), expectedToken)
    }
  }

  private fun applyVolume() {
    val volume = if (ducked) DUCKED_VOLUME else rampVolume
    runCatching { mediaPlayer?.setVolume(volume, volume) }
  }

  /** Quiet while the user speaks so the phone can hear them; full again when they let go. */
  private fun setDuckedNow(value: Boolean) {
    if (token == null || ducked == value) return
    ducked = value
    applyVolume()
    if (value) stopVibration() else startVibration()
  }

  private fun scheduleRamp(expectedToken: String) {
    mainHandler.postDelayed({
      if (!finishing && token == expectedToken && rampVolume < 1f) {
        rampVolume = (rampVolume + RAMP_STEP).coerceAtMost(1f)
        applyVolume()
        scheduleRamp(expectedToken)
      }
    }, 1000L)
  }

  private fun vibrator(): Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
    getSystemService(VibratorManager::class.java)?.defaultVibrator
  } else {
    @Suppress("DEPRECATION")
    getSystemService(VIBRATOR_SERVICE) as? Vibrator
  }

  private fun startVibration() {
    val pattern = longArrayOf(0L, 700L, 1300L)
    runCatching {
      val target = vibrator() ?: return
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val attributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build()
        @Suppress("DEPRECATION")
        target.vibrate(VibrationEffect.createWaveform(pattern, 0), attributes)
      } else {
        @Suppress("DEPRECATION")
        target.vibrate(pattern, 0)
      }
    }
  }

  private fun stopVibration() {
    runCatching { vibrator()?.cancel() }
  }

  private fun requestAudioFocus() {
    val manager = getSystemService(AUDIO_SERVICE) as AudioManager
    audioManager = manager
    val attributes = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_ALARM)
      .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
      .build()
    // An alarm rings even when focus is refused (a call, another alarm): focus only pauses other media.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
        .setAudioAttributes(attributes)
        .setOnAudioFocusChangeListener { }
        .build()
      audioFocusRequest = request
      runCatching { manager.requestAudioFocus(request) }
    } else {
      @Suppress("DEPRECATION")
      runCatching { manager.requestAudioFocus(null, AudioManager.STREAM_ALARM, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT) }
    }
  }

  private fun stopSound() {
    mainHandler.removeCallbacksAndMessages(null)
    mediaPlayer?.runCatching {
      setOnPreparedListener(null)
      setOnCompletionListener(null)
      setOnErrorListener(null)
      if (isPlaying) stop()
      release()
    }
    mediaPlayer = null
    stopVibration()
    token = null
    abandonAudioFocus()
  }

  private fun scheduleEntitlementGuard(expectedToken: String) {
    mainHandler.postDelayed({
      if (!finishing && token == expectedToken) {
        if (!AzamDzikirAlarmScheduler.isEntitlementActive(this)) finishService()
        else scheduleEntitlementGuard(expectedToken)
      }
    }, 1000L)
  }

  private fun finishService() {
    if (finishing) return
    finishing = true
    stopSound()
    activeAlarmId = null
    currentPhrase = null
    activeAudioUri = null
    ducked = false
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
    finishing = false
  }

  private fun abandonAudioFocus() {
    val manager = audioManager ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      audioFocusRequest?.let { manager.abandonAudioFocusRequest(it) }
    } else {
      @Suppress("DEPRECATION")
      manager.abandonAudioFocus(null)
    }
    audioFocusRequest = null
    audioManager = null
  }

  private fun createNotificationChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = getSystemService(NotificationManager::class.java) ?: return
    runCatching { manager.deleteNotificationChannel(OLD_CHANNEL_ID) }
    val channel = NotificationChannel(CHANNEL_ID, "Alarm dzikir berbunyi", NotificationManager.IMPORTANCE_HIGH).apply {
      // The service plays the sound and vibrates itself, so the channel stays silent.
      setSound(null, null)
      enableVibration(false)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      description = "Layar alarm dzikir yang sedang berbunyi"
    }
    manager.createNotificationChannel(channel)
  }

  private fun notification(label: String, phrase: String, alarmId: String?): Notification {
    val text = if (phrase.isBlank()) label else "Tahan mikrofon dan ucapkan “$phrase”"
    val open = openPendingIntent(alarmId, label, phrase)
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(this, CHANNEL_ID) else legacyBuilder()
    return builder
      .setContentTitle(label)
      .setContentText(text)
      .setContentIntent(open)
      .setFullScreenIntent(open, true)
      .also { NotificationBranding.apply(this, it) }
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setAutoCancel(false)
      .setShowWhen(true)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setCategory(Notification.CATEGORY_ALARM)
      .addAction(android.R.drawable.ic_btn_speak_now, "Matikan dengan dzikir", open)
      .addAction(android.R.drawable.ic_media_pause, "Tunda", snoozePendingIntent())
      .build()
  }

  @Suppress("DEPRECATION")
  private fun legacyBuilder() = Notification.Builder(this).setPriority(Notification.PRIORITY_MAX)

  /** Opens Azam's alarm screen for this alarm (over the lock screen when the phone is locked). */
  private fun openPendingIntent(alarmId: String?, label: String, phrase: String): PendingIntent {
    val link = Uri.Builder().scheme("azam").authority("alarm-ring")
      .appendQueryParameter("id", alarmId.orEmpty())
      .appendQueryParameter("label", label)
      .appendQueryParameter("phrase", phrase)
      .appendQueryParameter("tone", activeTone)
      .appendQueryParameter("snooze", (snoozeSeconds / 60L).coerceAtLeast(1L).toString())
      .build()
    val intent = Intent(Intent.ACTION_VIEW, link).apply {
      setPackage(packageName)
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    }
    return PendingIntent.getActivity(this, OPEN_REQUEST_CODE, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  private fun snoozePendingIntent(): PendingIntent {
    val intent = Intent(this, AzamDzikirAlarmReceiver::class.java).apply {
      action = ACTION_SNOOZE_NOTIFICATION
      putExtra(AzamDzikirAlarmScheduler.EXTRA_ALARM_ID, activeAlarmId)
      putExtra(AzamDzikirAlarmScheduler.EXTRA_LABEL, activeLabel)
      putExtra(AzamDzikirAlarmScheduler.EXTRA_PHRASE, currentPhrase)
      putExtra(AzamDzikirAlarmScheduler.EXTRA_AUDIO_URI, activeAudioUri.orEmpty())
      putExtra(AzamDzikirAlarmScheduler.EXTRA_TONE, activeTone)
      putExtra(AzamDzikirAlarmScheduler.EXTRA_SNOOZE_SECONDS, snoozeSeconds)
    }
    return PendingIntent.getBroadcast(
      this,
      SNOOZE_REQUEST_CODE,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }

  override fun onDestroy() {
    if (!finishing) stopSound()
    if (instance === this) instance = null
    super.onDestroy()
  }

  override fun onBind(intent: Intent?): IBinder? = null

  companion object {
    const val ACTION_PLAY = "com.azam.blocker.PLAY_DZIKIR"
    const val ACTION_STOP = "com.azam.blocker.STOP_DZIKIR"
    const val ACTION_STOP_NOTIFICATION = "com.azam.blocker.STOP_DZIKIR_NOTIFICATION"
    const val ACTION_SNOOZE_NOTIFICATION = "com.azam.blocker.SNOOZE_DZIKIR_NOTIFICATION"
    private const val CHANNEL_ID = "azam-dzikir-ring"
    private const val OLD_CHANNEL_ID = "azam-dzikir-tts"
    private const val NOTIFICATION_ID = 9042
    private const val OPEN_REQUEST_CODE = 9043
    private const val SNOOZE_REQUEST_CODE = 9044
    private const val START_VOLUME = 0.3f
    private const val RAMP_STEP = 0.05f
    private const val DUCKED_VOLUME = 0.05f
    private const val MAX_RING_MILLIS = 30L * 60L * 1000L
    @Volatile private var instance: AzamDzikirAlarmService? = null

    fun stop(context: Context) {
      instance?.finishService()
      if (instance == null) context.stopService(Intent(context, AzamDzikirAlarmService::class.java))
    }

    /** The alarm now ringing, or null. */
    fun ringingAlarmId(): String? = instance?.takeIf { it.token != null }?.activeAlarmId

    fun setDucked(value: Boolean) {
      val service = instance ?: return
      service.mainHandler.post { service.setDuckedNow(value) }
    }
  }
}
