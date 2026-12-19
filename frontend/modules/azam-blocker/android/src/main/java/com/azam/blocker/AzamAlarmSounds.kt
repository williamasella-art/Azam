package com.azam.blocker

import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.Settings

/**
 * The alarm rings with the phone's own alarm sounds. A tone is "" for the phone's current alarm sound,
 * or the URI of another alarm sound the user picked from the phone's sound list.
 */
object AzamAlarmSounds {
  const val PICK_REQUEST_CODE = 9051
  private val main = Handler(Looper.getMainLooper())
  private var preview: MediaPlayer? = null
  private var previewVolume = 1f
  private var previewToken = 0

  fun isPicked(tone: String?) = tone != null && tone.contains("://")

  /** Sounds to try in order: the picked one, the phone's alarm sound, Azam's own tone, then any ringtone. */
  fun sources(context: Context, tone: String?): List<Uri> {
    val app = context.applicationContext
    val picked = if (isPicked(tone)) Uri.parse(tone) else null
    val phone = runCatching { RingtoneManager.getActualDefaultRingtoneUri(app, RingtoneManager.TYPE_ALARM) }.getOrNull()
    val bundled = app.resources.getIdentifier("dzikir_alarm", "raw", app.packageName)
      .takeIf { it != 0 }?.let { Uri.parse("android.resource://${app.packageName}/$it") }
    return listOfNotNull(picked, phone, Settings.System.DEFAULT_ALARM_ALERT_URI, bundled,
      RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)).distinct()
  }

  /** The sound's name as the phone shows it ("" if the phone cannot tell). */
  fun title(context: Context, tone: String?): String {
    val app = context.applicationContext
    val uri = if (isPicked(tone)) Uri.parse(tone)
      else runCatching { RingtoneManager.getActualDefaultRingtoneUri(app, RingtoneManager.TYPE_ALARM) }.getOrNull()
        ?: return ""
    val raw = runCatching { RingtoneManager.getRingtone(app, uri)?.getTitle(app) }.getOrNull().orEmpty()
    // Some phones name sounds by file ("Fireflies.ogg", "morning_light.mp3"): show "Fireflies", "Morning light".
    return raw.replace(Regex("\\.(ogg|mp3|wav|m4a|aac|flac|opus|mid|midi)$", RegexOption.IGNORE_CASE), "")
      .replace('_', ' ').trim().replaceFirstChar { it.uppercase() }
  }

  /** The phone's own sound list, filtered to alarm sounds. */
  fun pickerIntent(context: Context, current: String?, title: String): Intent =
    Intent(RingtoneManager.ACTION_RINGTONE_PICKER).apply {
      putExtra(RingtoneManager.EXTRA_RINGTONE_TYPE, RingtoneManager.TYPE_ALARM)
      putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_DEFAULT, true)
      putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_SILENT, false)
      putExtra(RingtoneManager.EXTRA_RINGTONE_DEFAULT_URI, Settings.System.DEFAULT_ALARM_ALERT_URI)
      putExtra(RingtoneManager.EXTRA_RINGTONE_EXISTING_URI, if (isPicked(current)) Uri.parse(current) else Settings.System.DEFAULT_ALARM_ALERT_URI)
      if (title.isNotBlank()) putExtra(RingtoneManager.EXTRA_RINGTONE_TITLE, title)
    }

  /** The tone to store for what the picker returned: "" means the phone's alarm sound. */
  @Suppress("DEPRECATION")
  fun pickedTone(data: Intent?): String {
    val uri: Uri? = data?.getParcelableExtra(RingtoneManager.EXTRA_RINGTONE_PICKED_URI)
    if (uri == null || uri == Settings.System.DEFAULT_ALARM_ALERT_URI) return ""
    return uri.toString()
  }

  /** Plays a sound on the alarm stream inside the app (form "Listen", the "Try" screen). */
  fun startPreview(context: Context, tone: String, volume: Float, loop: Boolean, maxMillis: Long) {
    stopPreview()
    val token = ++previewToken
    previewVolume = volume.coerceIn(0f, 1f)
    play(context.applicationContext, sources(context, tone), loop, token)
    if (maxMillis > 0) main.postDelayed({ if (previewToken == token) stopPreview() }, maxMillis)
  }

  private fun play(context: Context, sources: List<Uri>, loop: Boolean, token: Int) {
    val source = sources.firstOrNull() ?: return
    val next = sources.drop(1)
    val player = MediaPlayer()
    try {
      preview = player
      player.setAudioAttributes(AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ALARM)
        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
        .build())
      player.setDataSource(context, source)
      player.isLooping = loop
      player.setOnPreparedListener { prepared ->
        if (previewToken == token && preview === prepared) {
          prepared.setVolume(previewVolume, previewVolume)
          prepared.start()
        } else prepared.release()
      }
      player.setOnErrorListener { failed, _, _ ->
        runCatching { failed.release() }
        if (preview === failed) { preview = null; if (previewToken == token) play(context, next, loop, token) }
        true
      }
      player.setOnCompletionListener { done -> if (preview === done) { preview = null; runCatching { done.release() } } }
      player.prepareAsync()
    } catch (_: Exception) {
      runCatching { player.release() }
      if (preview === player) preview = null
      if (previewToken == token) play(context, next, loop, token)
    }
  }

  fun setPreviewVolume(volume: Float) {
    previewVolume = volume.coerceIn(0f, 1f)
    runCatching { preview?.setVolume(previewVolume, previewVolume) }
  }

  fun stopPreview() {
    previewToken++
    val player = preview
    preview = null
    if (player != null) runCatching { player.stop() }.also { runCatching { player.release() } }
  }
}
