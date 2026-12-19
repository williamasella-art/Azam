package com.azam.blocker

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.WallpaperManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import android.view.WindowManager
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import kotlin.math.max
import kotlin.math.min

/**
 * "Ayat di layar kunci". Android phones have no lock-screen widgets, so the verse is drawn into a picture and
 * set as the lock-screen wallpaper only (FLAG_LOCK: the home screen keeps its own). The app stores a week of
 * daily verses; an alarm just after midnight draws the new day's verse, so it changes without opening the app.
 * Turning it off removes Azam's lock wallpaper, so the lock screen shows the home wallpaper again.
 *
 * Some phones put their own picture on the lock screen each time it locks (Xiaomi's Carousel Wallpaper), so the
 * app can see that and say so; and the same verse can come as a quiet daily notification, which every phone
 * shows on its lock screen.
 */
object AzamLockVerse {
  private const val PREFS = "azam_lock_verse"
  private const val KEY_CONFIG = "config"
  private const val KEY_APPLIED = "applied"
  private const val KEY_WALLPAPER_ID = "wallpaper_id"
  private const val KEY_NOTIFIED = "notified"
  /** The day the user swiped the verse away: no more reposts after locking until the next day's verse. */
  private const val KEY_DISMISSED = "dismissed"
  const val ACTION_DISMISSED = "com.azam.blocker.LOCK_VERSE_DISMISSED"
  private const val ACTION = "com.azam.blocker.LOCK_VERSE_DAILY"
  private const val REQUEST = 9061
  private const val CHANNEL_ID = "azam_daily_verse"
  private const val NOTIFICATION_ID = 9062

  data class Verse(val date: String, val arab: String, val text: String, val ref: String)
  data class Config(val enabled: Boolean, val design: String, val position: String, val theme: String, val badge: String, val verses: List<Verse>, val notify: Boolean = false)
  private data class Theme(val top: Int, val bottom: Int, val glow: Int, val card: Int, val stroke: Int, val arab: Int, val text: Int, val accent: Int)

  private val THEMES = mapOf(
    "night" to Theme(Color.parseColor("#0A1B36"), Color.parseColor("#14335C"), Color.parseColor("#40D9B36B"), Color.parseColor("#0F2647"), Color.parseColor("#D9B36B"), Color.parseColor("#F6EBD0"), Color.parseColor("#E6EEF7"), Color.parseColor("#E8C67A")),
    "dawn" to Theme(Color.parseColor("#13284F"), Color.parseColor("#B76E5A"), Color.parseColor("#55F2B27A"), Color.parseColor("#1B2C55"), Color.parseColor("#F0C27B"), Color.parseColor("#FFF1DC"), Color.parseColor("#F3E9F2"), Color.parseColor("#F5C987")),
    "sand" to Theme(Color.parseColor("#F8F0DF"), Color.parseColor("#E6CF9F"), Color.parseColor("#55FFFFFF"), Color.parseColor("#FFFAF0"), Color.parseColor("#C79A3E"), Color.parseColor("#3A2A10"), Color.parseColor("#3D3426"), Color.parseColor("#8A6417")),
  )

  fun parse(json: String): Config {
    val root = JSONObject(json)
    val list = root.optJSONArray("verses")
    val verses = (0 until (list?.length() ?: 0)).mapNotNull { index ->
      val item = list?.optJSONObject(index) ?: return@mapNotNull null
      val date = item.optString("date")
      if (date.length != 10) null else Verse(date, item.optString("arab"), item.optString("text"), item.optString("ref"))
    }
    return Config(root.optBoolean("enabled"), root.optString("design", "verse"), root.optString("position", "middle"), root.optString("theme", "night"), root.optString("badge"), verses, root.optBoolean("notify"))
  }

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
  fun load(context: Context): Config? = prefs(context).getString(KEY_CONFIG, null)?.let { runCatching { parse(it) }.getOrNull() }
  fun today(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())

  /** Today's verse; when the stored week has run out, the latest one (the app refills the week when opened). */
  fun verseFor(config: Config, day: String): Verse? =
    config.verses.filter { it.date <= day }.maxByOrNull { it.date } ?: config.verses.minByOrNull { it.date }

  /**
   * Saves the settings. Wallpaper on: draws today's verse onto the lock screen. Notification on: posts today's
   * verse. Either keeps the daily refresh; whatever is off is undone.
   */
  fun configure(context: Context, json: String): Boolean {
    val config = parse(json)
    prefs(context).edit().putString(KEY_CONFIG, json).apply()
    if (config.enabled || config.notify) schedule(context) else cancel(context)
    if (!config.enabled) clearWallpaper(context)
    if (!config.notify) cancelNotification(context) else prefs(context).edit().remove(KEY_DISMISSED).apply()
    var ok = true
    if (config.notify) ok = notify(context, config)
    if (config.enabled) ok = apply(context, config) && ok
    return ok
  }

  fun apply(context: Context, given: Config? = null): Boolean {
    val config = given ?: load(context) ?: return false
    if (!config.enabled) return false
    val day = today(); val verse = verseFor(config, day) ?: return false
    val manager = WallpaperManager.getInstance(context)
    if (!manager.isWallpaperSupported || !manager.isSetWallpaperAllowed) return false
    val (width, height) = screenSize(context)
    val bitmap = render(config, verse, width, height, arabicFace(context))
    return try {
      // The id lets the app tell later whether the phone (or another app) put a different picture over it.
      val id = manager.setBitmap(bitmap, null, true, WallpaperManager.FLAG_LOCK)
      prefs(context).edit().putString(KEY_APPLIED, day).putInt(KEY_WALLPAPER_ID, id).apply()
      true
    } catch (_: Exception) {
      false
    } finally {
      bitmap.recycle()
    }
  }

  private fun lockWallpaperId(context: Context): Int =
    runCatching { WallpaperManager.getInstance(context).getWallpaperId(WallpaperManager.FLAG_LOCK) }.getOrDefault(-1)

  /** Takes Azam's picture off the lock screen (the home wallpaper shows again), but never another app's picture. */
  private fun clearWallpaper(context: Context) {
    val prefs = prefs(context)
    val applied = prefs.getString(KEY_APPLIED, null) != null
    val ours = prefs.getInt(KEY_WALLPAPER_ID, 0)
    prefs.edit().remove(KEY_APPLIED).remove(KEY_WALLPAPER_ID).apply()
    if (applied && LockVerseRules.mayClear(ours, lockWallpaperId(context))) {
      runCatching { WallpaperManager.getInstance(context).clear(WallpaperManager.FLAG_LOCK) }
    }
  }

  /** Turns everything off: no more refreshes, no wallpaper, no notification. */
  fun disable(context: Context) {
    cancel(context)
    clearWallpaper(context)
    cancelNotification(context)
  }

  /**
   * The daily verse as a quiet notification (no sound, no vibration), shown in full on the lock screen. Always
   * posted anew (never an update of the old one): HyperOS keeps notifications already seen while the phone was in
   * use off the lock screen, and shows the ones that arrive while it is locked. Tapping it opens Azam. False when
   * notifications are not allowed.
   */
  fun notify(context: Context, given: Config? = null): Boolean {
    val config = given ?: load(context) ?: return false
    if (!config.notify) return false
    val manager = context.getSystemService(NotificationManager::class.java) ?: return false
    if (!manager.areNotificationsEnabled()) return false
    val day = today(); val verse = verseFor(config, day) ?: return false
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(CHANNEL_ID, config.badge.ifBlank { "Ayat hari ini" }, NotificationManager.IMPORTANCE_DEFAULT).apply {
        setSound(null, null); enableVibration(false); setShowBadge(false); lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      }
      manager.createNotificationChannel(channel)
      Notification.Builder(context, CHANNEL_ID)
    } else {
      @Suppress("DEPRECATION") Notification.Builder(context).setSound(null).setPriority(Notification.PRIORITY_DEFAULT)
    }
    NotificationBranding.apply(context, builder)
      .setContentTitle(LockVerseRules.title(config.badge, verse.ref))
      .setContentText(LockVerseRules.shortText(verse.arab, verse.text))
      .setStyle(Notification.BigTextStyle().bigText(LockVerseRules.bigText(verse.arab, verse.text)))
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setOnlyAlertOnce(true).setShowWhen(false).setAutoCancel(true)
      .setDeleteIntent(PendingIntent.getBroadcast(context, NOTIFICATION_ID,
        Intent(context, AzamLockVerseReceiver::class.java).setAction(ACTION_DISMISSED), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
    context.packageManager.getLaunchIntentForPackage(context.packageName)?.let { launch ->
      launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
      builder.setContentIntent(PendingIntent.getActivity(context, NOTIFICATION_ID, launch, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
    }
    return runCatching {
      manager.cancel(NOTIFICATION_ID)
      manager.notify(NOTIFICATION_ID, builder.build())
      prefs(context).edit().putString(KEY_NOTIFIED, day).apply()
      true
    }.getOrDefault(false)
  }

  /**
   * A moment after the phone locks (from the always-on Azam service): today's verse again as a new notification,
   * so the lock screen shows it every time, not only the first time after midnight. Not after the user swiped it
   * away today.
   */
  fun repostForLock(context: Context): Boolean {
    val config = load(context) ?: return false
    if (!config.notify || prefs(context).getString(KEY_DISMISSED, null) == today()) return false
    return notify(context, config)
  }

  fun markDismissed(context: Context) {
    prefs(context).edit().putString(KEY_DISMISSED, today()).apply()
  }

  private fun cancelNotification(context: Context) {
    context.getSystemService(NotificationManager::class.java)?.cancel(NOTIFICATION_ID)
    prefs(context).edit().remove(KEY_NOTIFIED).apply()
  }

  fun status(context: Context): Map<String, Any?> {
    val config = load(context); val prefs = prefs(context)
    val applied = prefs.getString(KEY_APPLIED, null)
    val authority = runCatching { Settings.System.getString(context.contentResolver, LockVerseRules.PROVIDER_KEY) }.getOrNull()
    return mapOf(
      "enabled" to (config?.enabled == true),
      "notify" to (config?.notify == true),
      "appliedDay" to applied,
      "notifiedDay" to prefs.getString(KEY_NOTIFIED, null),
      "days" to (config?.verses?.size ?: 0),
      "carousel" to LockVerseRules.carouselActive(authority),
      "replaced" to (config?.enabled == true && applied != null && LockVerseRules.replaced(prefs.getInt(KEY_WALLPAPER_ID, 0), lockWallpaperId(context))),
    )
  }

  /**
   * Opens the screen where the user turns off what covers the verse: Xiaomi's Carousel Wallpaper settings when
   * that is on, else the lock screen settings, else Settings. Returns which one opened.
   */
  fun openSettings(context: Context, carousel: Boolean): String? {
    val carouselScreens = listOf(
      "carousel" to Intent("com.miui.android.fashiongallery.setting.SETTING"),
      "carousel" to Intent("com.miui.fashiongallery.setting.SETTING"),
    )
    val general = listOf(
      "lockscreen" to Intent("android.settings.LOCK_SCREEN_SETTINGS"),
      "settings" to Intent(Settings.ACTION_SETTINGS),
    )
    for ((kind, intent) in (if (carousel) carouselScreens + general else general)) {
      val opened = runCatching { context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); true }.getOrDefault(false)
      if (opened) return kind
    }
    return null
  }

  /** Draws the same picture at half size into the cache, for the preview in the app. */
  fun preview(context: Context, json: String): String? {
    val config = parse(json)
    val verse = verseFor(config, today()) ?: return null
    val (width, height) = screenSize(context)
    val previewWidth = 540; val previewHeight = (height.toFloat() / width * previewWidth).toInt()
    val bitmap = render(config, verse, previewWidth, previewHeight, arabicFace(context))
    context.cacheDir.listFiles { file -> file.name.startsWith("lock-verse-preview") }?.forEach { it.delete() }
    // A new name each time, so the image view does not show a cached older picture.
    val file = File(context.cacheDir, "lock-verse-preview-${System.currentTimeMillis()}.jpg")
    return try {
      FileOutputStream(file).use { bitmap.compress(Bitmap.CompressFormat.JPEG, 90, it) }
      Uri.fromFile(file).toString()
    } catch (_: Exception) {
      null
    } finally {
      bitmap.recycle()
    }
  }

  private fun screenSize(context: Context): Pair<Int, Int> {
    val windows = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    val (a, b) = if (Build.VERSION.SDK_INT >= 30) {
      val bounds = windows.maximumWindowMetrics.bounds; bounds.width() to bounds.height()
    } else {
      val metrics = android.util.DisplayMetrics()
      @Suppress("DEPRECATION") windows.defaultDisplay.getRealMetrics(metrics)
      metrics.widthPixels to metrics.heightPixels
    }
    return min(a, b).coerceAtLeast(360) to max(a, b).coerceAtLeast(640)
  }

  private fun layout(text: String, paint: TextPaint, width: Int, maxLines: Int): StaticLayout =
    StaticLayout.Builder.obtain(text, 0, text.length, paint, width)
      .setAlignment(Layout.Alignment.ALIGN_CENTER)
      .setLineSpacing(0f, 1.18f)
      .setIncludePad(false)
      .setMaxLines(maxLines)
      .setEllipsize(TextUtils.TruncateAt.END)
      .build()

  /**
   * The app's Amiri (assets/fonts, as in the app): it draws the Quran's ruku' mark (U+08D6), which the phone's own Arabic
   * fonts lack (it showed as an empty box). Serif if the file is missing.
   */
  private fun arabicFace(context: Context): Typeface =
    runCatching { Typeface.createFromAsset(context.assets, "fonts/Amiri.ttf") }.getOrDefault(Typeface.SERIF)

  /** The lock-screen picture: a calm gradient and one solid card holding the verse, placed top, middle or bottom. */
  fun render(config: Config, verse: Verse, width: Int, height: Int, arabicFace: Typeface = Typeface.SERIF): Bitmap {
    val theme = THEMES[config.theme] ?: THEMES.getValue("night")
    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    val w = width.toFloat(); val h = height.toFloat()
    canvas.drawRect(0f, 0f, w, h, Paint().apply { shader = LinearGradient(0f, 0f, 0f, h, theme.top, theme.bottom, Shader.TileMode.CLAMP) })
    canvas.drawRect(0f, 0f, w, h, Paint(Paint.ANTI_ALIAS_FLAG).apply { shader = RadialGradient(w * 0.5f, h * 0.2f, w * 0.95f, theme.glow, Color.TRANSPARENT, Shader.TileMode.CLAMP) })

    val margin = w * 0.08f; val pad = w * 0.07f; val gap = w * 0.035f
    val inner = (w - margin * 2 - pad * 2).toInt()
    val showArab = config.design != "translation" && verse.arab.isNotBlank()
    val showText = config.design != "arabic" && verse.text.isNotBlank()
    var scale = 1f
    var blocks: List<StaticLayout> = emptyList()
    while (true) {
      val badge = TextPaint(Paint.ANTI_ALIAS_FLAG).apply { color = theme.accent; textSize = w * 0.03f * max(scale, 0.8f); typeface = Typeface.DEFAULT_BOLD; letterSpacing = 0.14f }
      val arab = TextPaint(Paint.ANTI_ALIAS_FLAG).apply { color = theme.arab; textSize = w * (if (showText) 0.064f else 0.08f) * scale; typeface = arabicFace }
      val text = TextPaint(Paint.ANTI_ALIAS_FLAG).apply { color = theme.text; textSize = w * (if (showArab) 0.04f else 0.052f) * scale; typeface = Typeface.create(Typeface.DEFAULT, Typeface.NORMAL) }
      val ref = TextPaint(Paint.ANTI_ALIAS_FLAG).apply { color = theme.accent; textSize = w * 0.034f * max(scale, 0.8f); typeface = Typeface.DEFAULT_BOLD }
      blocks = listOfNotNull(
        config.badge.takeIf { it.isNotBlank() }?.let { layout(it.uppercase(Locale.getDefault()), badge, inner, 1) },
        if (showArab) layout(verse.arab, arab, inner, 7) else null,
        if (showText) layout(verse.text, text, inner, 8) else null,
        verse.ref.takeIf { it.isNotBlank() }?.let { layout(it, ref, inner, 1) },
      )
      val cardHeight = blocks.sumOf { it.height } + gap * (blocks.size - 1) + pad * 2
      if (cardHeight <= h * 0.46f || scale <= 0.6f) break
      scale -= 0.08f
    }
    val cardHeight = blocks.sumOf { it.height } + gap * (blocks.size - 1) + pad * 2
    // Lock screens put the clock at the top and shortcuts at the bottom: "top" starts below the clock.
    val top = when (config.position) {
      "top" -> h * 0.3f
      "bottom" -> h * 0.8f - cardHeight
      else -> (h - cardHeight) / 2f
    }.coerceIn(h * 0.12f, h * 0.88f - cardHeight)
    val card = RectF(margin, top, w - margin, top + cardHeight)
    val radius = w * 0.06f
    canvas.drawRoundRect(card, radius, radius, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = theme.card; setShadowLayer(w * 0.04f, 0f, w * 0.015f, Color.argb(70, 0, 0, 0)) })
    canvas.drawRoundRect(card, radius, radius, Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = max(2f, w * 0.0025f); color = theme.stroke })
    var y = top + pad
    blocks.forEach { block ->
      canvas.save(); canvas.translate(margin + pad, y); block.draw(canvas); canvas.restore()
      y += block.height + gap
    }
    return bitmap
  }

  private fun pending(context: Context): PendingIntent = PendingIntent.getBroadcast(
    context, REQUEST, Intent(context, AzamLockVerseReceiver::class.java).setAction(ACTION),
    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
  )

  /** Once a day, just after midnight (inexact: no exact-alarm permission is needed for this). */
  fun schedule(context: Context) {
    val alarms = context.getSystemService(AlarmManager::class.java) ?: return
    val next = Calendar.getInstance().apply {
      add(Calendar.DAY_OF_YEAR, 1); set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 1); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
    }
    alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.timeInMillis, pending(context))
  }

  fun cancel(context: Context) {
    context.getSystemService(AlarmManager::class.java)?.cancel(pending(context))
  }

  /**
   * The midnight alarm, a reboot, an update or a clock change: keep the refresh and catch up on a missed day.
   * [repost]: notifications were cleared (reboot, update), so today's verse is posted again.
   */
  fun reconcile(context: Context, repost: Boolean = false) {
    val config = load(context) ?: return
    if (!config.enabled && !config.notify) return
    schedule(context)
    val day = today()
    if (config.enabled && prefs(context).getString(KEY_APPLIED, null) != day) apply(context, config)
    if (config.notify && (repost || prefs(context).getString(KEY_NOTIFIED, null) != day)) notify(context, config)
  }
}

class AzamLockVerseReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    if (intent?.action == AzamLockVerse.ACTION_DISMISSED) { AzamLockVerse.markDismissed(context.applicationContext); return }
    val repost = intent?.action == Intent.ACTION_BOOT_COMPLETED || intent?.action == Intent.ACTION_MY_PACKAGE_REPLACED
    val result = goAsync()
    Thread {
      try { AzamLockVerse.reconcile(context.applicationContext, repost) } finally { result.finish() }
    }.start()
  }
}
