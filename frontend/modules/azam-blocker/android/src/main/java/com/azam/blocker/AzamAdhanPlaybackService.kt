package com.azam.blocker

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.IBinder

internal data class AdhanNowPlaying(val prayer: String, val time: String?, val preview: Boolean)

class AzamAdhanPlaybackService : Service() {
  private var mediaPlayer: MediaPlayer? = null
  private var volumeKeys: MediaSession? = null
  private var audioManager: AudioManager? = null
  private var audioFocusRequest: AudioFocusRequest? = null
  private var playingEntryId: String? = null
  private var playingPrayer: String? = null
  private var playingTime: String? = null
  private var previewPrayer: String? = null
  private var previewing = false
  private var finishing = false

  override fun onCreate() {
    super.onCreate()
    instance = this
    createNotificationChannel()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      stopPlayback()
      return START_NOT_STICKY
    }
    if (intent?.action == ACTION_PREVIEW) {
      startPreview(intent.getStringExtra(AzamAdhanScheduler.EXTRA_PRAYER))
      return START_NOT_STICKY
    }
    if (intent?.action != ACTION_PLAY) return START_NOT_STICKY

    val entryId = intent.getStringExtra(AzamAdhanScheduler.EXTRA_ENTRY_ID) ?: run {
      runCatching { startForeground(NOTIFICATION_ID, notification("")) }
      stopForeground(STOP_FOREGROUND_REMOVE)
      stopSelf()
      return START_NOT_STICKY
    }
    if (playingEntryId == entryId) return START_NOT_STICKY
    if (playingEntryId != null) stopPlayback()

    val config = BlockerStore.parse(this)
    val entry = BlockerStore.findScheduleEntry(this, entryId)
    if (!config.adhanSound || entry == null ||
      !config.adhanPrayers.contains(entry.prayer) || config.completedCheckins.contains(entry.id) ||
      BlockerStore.hasAdhanPlayed(this, entry.id)
    ) {
      // Started via startForegroundService(): Android kills the app unless startForeground()
      // is called, even when we decide not to play. Promote briefly, then leave.
      runCatching { startForeground(NOTIFICATION_ID, notification(entry?.prayer.orEmpty())) }
      stopForeground(STOP_FOREGROUND_REMOVE)
      stopSelf()
      return START_NOT_STICKY
    }

    startForeground(NOTIFICATION_ID, notification(entry.prayer))
    playingEntryId = entry.id
    playingPrayer = entry.prayer
    playingTime = entry.time
    BlockerStore.markAdhanStarted(this, entry.id)
    AzamAccessibilityService.instance?.onNativeAdhanStarted(entry.id)
    AzamAccessibilityService.instance?.onAdhanSoundChanged()
    if (!requestAudioFocus()) {
      finishPlayback(entry.id)
      return START_NOT_STICKY
    }

    try {
      val player = MediaPlayer().apply {
        setAudioAttributes(audioAttributes())
        setOnCompletionListener { finishPlayback(entry.id) }
        setOnErrorListener { _, _, _ -> finishPlayback(entry.id); true }
        resources.openRawResourceFd(adhanAudio(entry.prayer)).use { descriptor ->
          setDataSource(descriptor.fileDescriptor, descriptor.startOffset, descriptor.length)
        }
        prepare()
        gain().let { setVolume(it, it) }
        start()
      }
      mediaPlayer = player
      startVolumeKeys()
    } catch (_: Exception) {
      finishPlayback(entry.id)
    }
    return START_NOT_STICKY
  }

  /** Subuh has its own adhan (with "ash-shalatu khairum minan naum"); the other prayers share the Nabawi adhan. */
  private fun adhanAudio(prayer: String?): Int = if (prayer == "Subuh") R.raw.adhan_subuh else R.raw.adhan

  private fun startPreview(prayer: String?) {
    if (playingEntryId != null || previewing) stopPlayback()
    startForeground(NOTIFICATION_ID, previewNotification())
    previewing = true
    previewPrayer = prayer
    AzamAccessibilityService.instance?.onAdhanSoundChanged()
    if (!requestAudioFocus()) {
      finishPreview()
      return
    }
    try {
      val player = MediaPlayer().apply {
        setAudioAttributes(audioAttributes())
        setOnCompletionListener { finishPreview() }
        setOnErrorListener { _, _, _ -> finishPreview(); true }
        resources.openRawResourceFd(adhanAudio(prayer)).use { descriptor ->
          setDataSource(descriptor.fileDescriptor, descriptor.startOffset, descriptor.length)
        }
        prepare()
        gain().let { setVolume(it, it) }
        start()
      }
      mediaPlayer = player
      startVolumeKeys()
    } catch (_: Exception) {
      finishPreview()
    }
  }

  private fun requestAudioFocus(): Boolean {
    val manager = getSystemService(AUDIO_SERVICE) as AudioManager
    audioManager = manager
    val attributes = audioAttributes()
    val result = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      // Other audio pauses for the adhan instead of playing on underneath it.
      val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
        .setAudioAttributes(attributes)
        .setOnAudioFocusChangeListener { }
        .build()
      audioFocusRequest = request
      manager.requestAudioFocus(request)
    } else {
      @Suppress("DEPRECATION")
      manager.requestAudioFocus(null, AudioManager.STREAM_ALARM, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
    }
    return result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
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

  private fun finishPlayback(entryId: String) {
    if (finishing) return
    finishing = true
    mediaPlayer?.let { player ->
      runCatching { player.stop() }
      player.release()
    }
    mediaPlayer = null
    stopVolumeKeys()
    abandonAudioFocus()
    BlockerStore.markAdhanFinished(this, entryId)
    AzamAccessibilityService.instance?.onNativeAdhanFinished(entryId)
    playingEntryId = null
    playingPrayer = null
    playingTime = null
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
    finishing = false
    AzamAccessibilityService.instance?.onAdhanSoundChanged()
  }

  private fun finishPreview() {
    if (finishing) return
    finishing = true
    mediaPlayer?.let { player ->
      runCatching { player.stop() }
      player.release()
    }
    mediaPlayer = null
    stopVolumeKeys()
    abandonAudioFocus()
    previewing = false
    previewPrayer = null
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
    finishing = false
    AzamAccessibilityService.instance?.onAdhanSoundChanged()
  }

  private fun stopPlayback() {
    val entryId = playingEntryId
    when {
      entryId != null -> finishPlayback(entryId)
      previewing -> finishPreview()
      else -> stopSelf()
    }
  }

  private fun pausePreviewPlayback() {
    if (previewing) runCatching { mediaPlayer?.pause() }
  }

  private fun resumePreviewPlayback() {
    if (previewing) runCatching { mediaPlayer?.start() }
  }

  /** The user's level on a squared curve: half-way on the slider sounds about half as loud, not barely quieter. */
  private fun gain(): Float = BlockerStore.adhanVolume(this).let { it * it }

  private fun applyGain() {
    val gain = gain()
    runCatching { mediaPlayer?.setVolume(gain, gain) }
  }

  /**
   * While the adhan sounds, the phone's volume buttons turn it down or up. Without an active session Android gives
   * them to the ringer, never to the alarm volume the adhan plays at, so it could not be turned down at all. A local
   * session with the adhan's own (alarm) attributes that says "playing" gets them; it is let go when the adhan ends.
   */
  private fun startVolumeKeys() {
    if (volumeKeys != null) return
    volumeKeys = runCatching {
      MediaSession(this, "AzamAdhan").apply {
        setPlaybackToLocal(audioAttributes())
        setPlaybackState(PlaybackState.Builder().setState(PlaybackState.STATE_PLAYING, 0L, 1f).build())
        isActive = true
      }
    }.getOrNull()
  }

  private fun stopVolumeKeys() {
    volumeKeys?.let { session -> runCatching { session.isActive = false; session.release() } }
    volumeKeys = null
  }

  /**
   * Played as an alarm, like a clock app. Media volume was wrong for it: people turn that down at
   * night (after taking earbuds out the phone falls back to its speaker), and then Subuh played at
   * 1/15 and nobody heard it. The alarm volume is its own, and Android sounds an alarm through the
   * speaker even while earbuds are connected (on both when they are), so it is heard either way.
   * The Settings test uses the same attributes, so it sounds exactly like the real adhan.
   */
  private fun audioAttributes() = AudioAttributes.Builder()
    .setUsage(AudioAttributes.USAGE_ALARM)
    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
    .build()

  /**
   * High importance so the notification pops up over whatever is on screen (a heads-up), still silent: the adhan
   * itself is the sound. Channel importance cannot be raised after creation, hence the new id; the old silent
   * channel is removed.
   */
  private fun createNotificationChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = getSystemService(NotificationManager::class.java) ?: return
    manager.deleteNotificationChannel(OLD_CHANNEL_ID)
    val channel = NotificationChannel(
      CHANNEL_ID,
      "Azan sedang berkumandang",
      NotificationManager.IMPORTANCE_HIGH,
    ).apply {
      setSound(null, null); enableVibration(false); lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      description = "Muncul saat azan, dengan tombol untuk mematikan suaranya"
    }
    manager.createNotificationChannel(channel)
  }

  private fun notification(prayer: String): Notification {
    val prayerName = OverlayText.get(this, "prayer.$prayer", prayer)
    return buildNotification(
      OverlayText.get(this, "adhanNotifTitle", "Azan {p} berkumandang", mapOf("p" to prayerName)),
      OverlayText.get(this, "adhanNotifText", "Jeda sejenak dan dekatkan hati."),
    )
  }

  private fun previewNotification(): Notification = buildNotification(
    OverlayText.get(this, "adhanPreviewTitle", "Tes suara azan"),
    "Preview adzan Azam sedang diputar.",
  )

  /** Ongoing while the adhan plays, with a "Matikan suara azan" button; tapping the notification opens Azam. */
  private fun buildNotification(title: String, text: String): Notification {
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    val stop = PendingIntent.getService(this, STOP_REQUEST, Intent(this, AzamAdhanPlaybackService::class.java).setAction(ACTION_STOP), flags)
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let { PendingIntent.getActivity(this, OPEN_REQUEST, it, flags) }
    val muteLabel = OverlayText.get(this, "adhanMute", "Matikan suara azan")
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(this, CHANNEL_ID) else {
      @Suppress("DEPRECATION")
      Notification.Builder(this).setPriority(Notification.PRIORITY_HIGH)
    }
    builder
      .setContentTitle(title)
      .setContentText(text)
      .setOngoing(true)
      .setCategory(Notification.CATEGORY_ALARM)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .addAction(Notification.Action.Builder(Icon.createWithResource(this, android.R.drawable.ic_lock_silent_mode), muteLabel, stop).build())
    open?.let { builder.setContentIntent(it) }
    return NotificationBranding.apply(this, builder).build()
  }

  override fun onDestroy() {
    if (!finishing) {
      mediaPlayer?.let { player ->
        runCatching { player.stop() }
        player.release()
      }
      mediaPlayer = null
      stopVolumeKeys()
      abandonAudioFocus()
      playingEntryId?.let { entryId ->
        BlockerStore.markAdhanFinished(this, entryId)
        AzamAccessibilityService.instance?.onNativeAdhanFinished(entryId)
      }
      playingEntryId = null
      playingPrayer = null
      playingTime = null
      previewing = false
      previewPrayer = null
    }
    if (instance === this) instance = null
    super.onDestroy()
    AzamAccessibilityService.instance?.onAdhanSoundChanged()
  }

  override fun onBind(intent: Intent?): IBinder? = null

  companion object {
    const val ACTION_PLAY = "com.azam.blocker.PLAY"
    const val ACTION_STOP = "com.azam.blocker.STOP"
    const val ACTION_PREVIEW = "com.azam.blocker.PREVIEW"
    private const val CHANNEL_ID = "azam-adhan-now"
    private const val NOTIFICATION_ID = 9041

    private const val OLD_CHANNEL_ID = "azam-adhan-playback"
    private const val STOP_REQUEST = 9042
    private const val OPEN_REQUEST = 9043

    @Volatile private var instance: AzamAdhanPlaybackService? = null

    /** The real (scheduled) adhan, not the Settings test: lets the app show its own "mute" sheet while it plays. */
    /** What sounds now (the adhan or its Settings test), for the card with the mute button. */
    internal fun nowPlaying(): AdhanNowPlaying? {
      val service = instance ?: return null
      return when {
        service.playingEntryId != null -> AdhanNowPlaying(service.playingPrayer.orEmpty(), service.playingTime, preview = false)
        service.previewing -> AdhanNowPlaying(service.previewPrayer.orEmpty(), null, preview = true)
        else -> null
      }
    }

    fun playbackStatus(context: Context): Map<String, Any?> {
      val service = instance
      val entryId = service?.playingEntryId
      return mapOf("active" to (entryId != null), "entryId" to entryId, "prayer" to service?.playingPrayer)
    }

    fun preview(context: Context, prayer: String? = null) {
      val intent = Intent(context, AzamAdhanPlaybackService::class.java).apply {
        action = ACTION_PREVIEW
        prayer?.let { putExtra(AzamAdhanScheduler.EXTRA_PRAYER, it) }
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
    }

    fun stop(context: Context) {
      instance?.stopPlayback()
      if (instance == null) context.stopService(Intent(context, AzamAdhanPlaybackService::class.java))
    }

    /** A new level from the slider, heard at once on the adhan (or its test) already sounding. */
    fun applyVolume() {
      instance?.applyGain()
    }

    fun pausePreview(context: Context) {
      instance?.pausePreviewPlayback()
    }

    fun resumePreview(context: Context) {
      instance?.resumePreviewPlayback()
    }

    fun previewStatus(context: Context): Map<String, Boolean> {
      val service = instance
      val active = service?.previewing == true
      val playing = active && runCatching { service?.mediaPlayer?.isPlaying == true }.getOrDefault(false)
      return mapOf("active" to active, "playing" to playing, "paused" to (active && !playing))
    }
  }
}
