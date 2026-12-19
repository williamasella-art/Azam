package com.azam.blocker

import android.app.KeyguardManager
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.text.TextUtils
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.content.res.ResourcesCompat
import kotlin.math.ceil
import kotlin.math.min

/**
 * Small cards in the middle of the screen, over whatever app is open, drawn by the accessibility service:
 * "5 menit lagi azan Isya" before the adhan, and while the adhan sounds a card with "Matikan suara azan".
 * They show only on an unlocked screen. Otherwise (and without the accessibility service) the notifications do it.
 */
internal class PrayerPopups(private val service: AzamAccessibilityService) {
  private data class Slot(val entry: BlockerScheduleEntry, val soonAt: Long, val adhanAt: Long)

  private val handler = Handler(Looper.getMainLooper())
  private var view: View? = null
  private var kind: String? = null
  private var slots: List<Slot> = emptyList()
  /** The user closed the adhan card: it stays away for this adhan (the notification keeps its mute button). */
  private var adhanClosed = false
  private val tick = Runnable { refresh() }

  /** The prayers chosen for reminders, with their reminder and adhan times. */
  fun onConfigChanged(config: BlockerConfig) {
    val zone = BlockerStore.timeZone(config.timezone)
    val minutes = config.soonMinutes
    slots = if (minutes <= 0L) emptyList() else config.schedule.asSequence()
      .filter { config.soonPrayers.contains(it.prayer) && !config.completedCheckins.contains(it.id) }
      .mapNotNull { entry -> BlockerStore.parseStartMillis(entry, zone, 0L)?.let { Slot(entry, it - minutes * 60_000L, it) } }
      .sortedBy { it.adhanAt }
      .toList()
    refresh()
  }

  /** Re-run on everything that matters: config, unlock, app switch, adhan start and end, its own timer. */
  fun refresh() {
    if (Looper.myLooper() != Looper.getMainLooper()) {
      handler.post { refresh() }
      return
    }
    handler.removeCallbacks(tick)
    val now = System.currentTimeMillis()
    val usable = screenUsable()
    val playing = AzamAdhanPlaybackService.nowPlaying()
    if (playing == null) adhanClosed = false
    if (playing != null) {
      // Inside Azam the prayer-time sheet has the same button.
      val show = usable && !adhanClosed && service.foregroundPackage() != service.packageName
      if (!show) clear() else if (kind != KIND_ADHAN) { clear(); showAdhan(playing) }
      return
    }
    if (kind == KIND_ADHAN) clear()
    val due = slots.firstOrNull { now >= it.soonAt && now < it.adhanAt }
    if (kind != null && kind != KIND_SOON + due?.entry?.id) clear()
    if (due != null && view == null && usable && shownId() != due.entry.id) {
      markShown(due.entry.id)
      // The pause screen of a blocked app already says the same.
      if (!service.pauseScreenShowing()) showSoon(due, now)
    }
    slots.asSequence().flatMap { sequenceOf(it.soonAt, it.adhanAt) }.filter { it > now }.minOrNull()?.let { next ->
      handler.postDelayed(tick, min(next - now, 6 * 3_600_000L) + 250L)
    }
  }

  fun clear() {
    val current = view ?: return
    runCatching { windowManager().removeView(current) }
    view = null
    kind = null
  }

  fun destroy() {
    handler.removeCallbacksAndMessages(null)
    clear()
  }

  private fun showSoon(slot: Slot, now: Long) {
    val entry = slot.entry
    val prayerName = OverlayText.get(service, "prayer.${entry.prayer}", entry.prayer)
    val minutes = ceil((slot.adhanAt - now) / 60_000.0).toLong().coerceAtLeast(1L)
    val card = card()
    card.addView(icon(entry.prayer), lp(dp(64), dp(64), bottom = 12))
    card.addView(eyebrow(OverlayText.get(service, "soonEyebrow", "MENJELANG AZAN")), lp(-1, -2, bottom = 6))
    card.addView(text(OverlayText.get(service, "beforeTitle", "{minutes} menit lagi azan {prayer}",
      mapOf("minutes" to minutes.toString(), "prayer" to prayerName)), 22f, INK, R.font.plus_jakarta_sans_extrabold), lp(-1, -2, bottom = 4))
    card.addView(text(entry.time.replace(':', '.'), 30f, BRAND, R.font.plus_jakarta_sans_extrabold), lp(-1, -2, bottom = 14))
    AyatCards.pick(service, entry.id)?.let { ayat ->
      val verse = ayat.translation.ifBlank { ayat.arabic }
      card.addView(text("“$verse”", 14f, MUTED, R.font.plus_jakarta_sans_regular).apply {
        setLineSpacing(dp(3).toFloat(), 1f)
        maxLines = 4
        ellipsize = TextUtils.TruncateAt.END
      }, lp(-1, -2, bottom = 4))
      card.addView(text(ayat.reference, 11f, GOLD, R.font.plus_jakarta_sans_semibold), lp(-1, -2, bottom = 18))
    } ?: card.addView(View(service), lp(-1, dp(6)))
    card.addView(button(OverlayText.get(service, "soonReady", "Siap, ingatkan saat azan"), primary = true) { clear() }, lp(-1, dp(52), bottom = 10))
    card.addView(button(OverlayText.get(service, "popupOpen", "Buka Azam"), primary = false) { clear(); openReminder(entry) }, lp(-1, dp(48)))
    attach(card, KIND_SOON + entry.id) { clear() }
    cancelSoonNotification(entry)
  }

  private fun showAdhan(playing: AdhanNowPlaying) {
    val prayerName = OverlayText.get(service, "prayer.${playing.prayer}", playing.prayer)
    val card = card()
    card.addView(icon(playing.prayer), lp(dp(64), dp(64), bottom = 12))
    card.addView(eyebrow(OverlayText.get(service, "adhanPlaying", "Azan berkumandang")), lp(-1, -2, bottom = 6))
    val title = if (playing.preview || prayerName.isBlank()) OverlayText.get(service, "adhanPreviewTitle", "Tes suara azan") else prayerName
    card.addView(text(title, 26f, INK, R.font.plus_jakarta_sans_extrabold), lp(-1, -2, bottom = 4))
    playing.time?.let { card.addView(text(it.replace(':', '.'), 22f, BRAND, R.font.plus_jakarta_sans_extrabold), lp(-1, -2, bottom = 6)) }
    card.addView(text(OverlayText.get(service, "adhanNotifText", "Jeda sejenak dan dekatkan hati."), 14f, MUTED, R.font.plus_jakarta_sans_regular),
      lp(-1, -2, bottom = 20))
    card.addView(button(OverlayText.get(service, "adhanMute", "Matikan suara azan"), primary = true, icon = android.R.drawable.ic_lock_silent_mode) {
      clear()
      AzamAdhanPlaybackService.stop(service)
    }, lp(-1, dp(52), bottom = 10))
    card.addView(button(OverlayText.get(service, "popupClose", "Tutup"), primary = false) { adhanClosed = true; clear() }, lp(-1, dp(48)))
    attach(card, KIND_ADHAN) { adhanClosed = true; clear() }
  }

  /** The dimmed screen closes the card; the card itself never passes a tap through. Scrolls on small screens. */
  private fun attach(card: View, newKind: String, onOutside: () -> Unit) {
    val root = FrameLayout(service).apply {
      setBackgroundColor(SCRIM)
      isClickable = true
      setOnClickListener { onOutside() }
      alpha = 0f
    }
    val holder = FrameLayout(service).apply {
      isClickable = true
      setOnClickListener { onOutside() }
    }
    card.isClickable = true
    val width = min(service.resources.displayMetrics.widthPixels - dp(40), dp(360))
    holder.addView(card, FrameLayout.LayoutParams(width, -2, Gravity.CENTER).apply { topMargin = dp(24); bottomMargin = dp(24) })
    val scroll = ScrollView(service).apply { isFillViewport = true; isVerticalScrollBarEnabled = false }
    scroll.addView(holder, FrameLayout.LayoutParams(-1, -2))
    root.addView(scroll, FrameLayout.LayoutParams(-1, -1))
    val params = WindowManager.LayoutParams(
      -1, -1, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
      WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
      PixelFormat.TRANSLUCENT,
    ).apply { gravity = Gravity.FILL }
    runCatching { windowManager().addView(root, params) }
      .onSuccess {
        view = root
        kind = newKind
        root.animate().alpha(1f).setDuration(160L).start()
        Log.i("AzamPopup", "Shown: $newKind")
      }
      .onFailure { Log.e("AzamPopup", "Popup could not be shown", it) }
  }

  /** The popup replaces the pre-adhan notification. Both fire in the same minute, so it is removed a few times. */
  private fun cancelSoonNotification(entry: BlockerScheduleEntry) {
    val manager = service.getSystemService(NotificationManager::class.java) ?: return
    val tag = "prayer-before:${entry.date}:${entry.prayer}"
    for (delay in longArrayOf(0L, 2_000L, 6_000L, 20_000L, 60_000L)) handler.postDelayed({ runCatching { manager.cancel(tag, 0) } }, delay)
  }

  private fun openReminder(entry: BlockerScheduleEntry) {
    val uri = Uri.Builder().scheme("azam").authority("reminder").path("/")
      .appendQueryParameter("date", entry.date)
      .appendQueryParameter("prayer", entry.prayer)
      .build()
    val intent = Intent(Intent.ACTION_VIEW, uri).apply {
      setPackage(service.packageName)
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    }
    runCatching { service.startActivity(intent) }.onFailure { Log.e("AzamPopup", "Could not open Azam", it) }
  }

  private fun screenUsable(): Boolean {
    val interactive = service.getSystemService(PowerManager::class.java)?.isInteractive == true
    val locked = service.getSystemService(KeyguardManager::class.java)?.isKeyguardLocked == true
    return interactive && !locked
  }

  private fun shownId(): String? = prefs().getString(SOON_SHOWN, null)
  private fun markShown(id: String) = prefs().edit().putString(SOON_SHOWN, id).apply()
  private fun prefs() = service.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
  private fun windowManager() = service.getSystemService(Context.WINDOW_SERVICE) as WindowManager

  private fun card() = LinearLayout(service).apply {
    orientation = LinearLayout.VERTICAL
    gravity = Gravity.CENTER_HORIZONTAL
    setPadding(dp(24), dp(26), dp(24), dp(22))
    background = rounded(Color.WHITE, 28)
    elevation = dp(12).toFloat()
  }

  private fun icon(prayer: String): ImageView = service.prayerIcon(prayer.ifBlank { "Zuhur" })

  private fun eyebrow(value: String) = text(value.uppercase(), 11f, GOLD, R.font.plus_jakarta_sans_extrabold).apply { letterSpacing = 0.12f }

  private fun text(value: String, size: Float, color: Int, font: Int) = TextView(service).apply {
    text = value
    setTextSize(TypedValue.COMPLEX_UNIT_SP, size)
    setTextColor(color)
    typeface = ResourcesCompat.getFont(service, font) ?: typeface
    gravity = Gravity.CENTER
    includeFontPadding = false
  }

  /** Main action: solid gold with dark ink. Secondary: solid pale gold with brown ink (the app's buttons are never blue).
   *  Pressing dims it, nothing more. */
  private fun button(label: String, primary: Boolean, icon: Int? = null, onClick: () -> Unit) = LinearLayout(service).apply {
    orientation = LinearLayout.HORIZONTAL
    gravity = Gravity.CENTER
    background = rounded(if (primary) ACTION else ACTION_SOFT, 16)
    val color = if (primary) ON_ACTION else ON_ACTION_SOFT
    icon?.let { res ->
      addView(ImageView(service).apply { setImageResource(res); setColorFilter(color) }, LinearLayout.LayoutParams(dp(20), dp(20)).apply { marginEnd = dp(8) })
    }
    addView(text(label, 15f, color, R.font.plus_jakarta_sans_extrabold), LinearLayout.LayoutParams(-2, -2))
    isClickable = true
    contentDescription = label
    setOnClickListener { onClick() }
    @Suppress("ClickableViewAccessibility")
    setOnTouchListener { v, event ->
      when (event.actionMasked) {
        MotionEvent.ACTION_DOWN -> v.alpha = 0.72f
        MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> v.alpha = 1f
      }
      false
    }
  }

  private fun rounded(color: Int, radiusDp: Int) = GradientDrawable().apply {
    setColor(color)
    cornerRadius = dp(radiusDp).toFloat()
  }

  private fun lp(width: Int, height: Int, bottom: Int = 0) = LinearLayout.LayoutParams(width, height).apply { bottomMargin = dp(bottom) }

  private fun dp(value: Int) = (value * service.resources.displayMetrics.density).toInt()

  companion object {
    private const val KIND_ADHAN = "adhan"
    private const val KIND_SOON = "soon:"
    private const val PREFS = "azam_popups"
    private const val SOON_SHOWN = "soonShown"
    private val INK = Color.parseColor("#0F2A44")
    private val MUTED = Color.parseColor("#5B7A94")
    private val BRAND = Color.parseColor("#0B7FC4")
    // Button colours from src/theme.ts (action / onAction / actionSoft / onActionSoft).
    private val ACTION = Color.parseColor("#F2B93B")
    private val ON_ACTION = Color.parseColor("#3A2A08")
    private val ACTION_SOFT = Color.parseColor("#F8E3AE")
    private val ON_ACTION_SOFT = Color.parseColor("#6B4700")
    private val GOLD = Color.parseColor("#8A5A00")
    private val SCRIM = Color.parseColor("#99061626")
  }
}
