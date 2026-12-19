package com.azam.blocker

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.AccessibilityServiceInfo
import android.content.ComponentName
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.app.KeyguardManager
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.util.TypedValue
import android.util.Log
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.content.res.ResourcesCompat
import java.util.Locale
import kotlin.math.ceil
import kotlin.math.min

class AzamAccessibilityService : AccessibilityService() {
  private var overlay: FrameLayout? = null
  private var reels: ReelsWatcher? = null
  /** Pre-adhan and adhan cards in the middle of the screen (with or without the blocker). */
  private var popups: PrayerPopups? = null
  private var overlayStatusText: TextView? = null
  private var overlayEntryId: String? = null
  private var previousPackage: String? = null
  private var activeTargetPackage: String? = null
  private val mainHandler = Handler(Looper.getMainLooper())
  private var cancelHold: (() -> Unit)? = null
  private var openingAzamUntil = 0L
  private var lastForegroundPackage: String? = null
  private var screenReceiverRegistered = false
  private val reminderTick = Runnable {
    AzamBlockerScheduler.reconcile(this)
    onBlockerConfigChanged()
  }
  /** "Notifikasi ayat hari ini": posted again once the lock screen is up, so it is shown there (see [LockVerseRules]). */
  private var screenOffAt = 0L
  private var lastVerseRepostAt = 0L
  private var verseRepostWakes = 0
  private var verseRepostPausedUntil = 0L
  /** Waits for the lock screen (a few polls after the screen goes off), then posts the verse once. */
  private val verseRepost = object : Runnable {
    override fun run() {
      val now = SystemClock.elapsedRealtime()
      if (getSystemService(KeyguardManager::class.java)?.isKeyguardLocked != true) {
        if (LockVerseRules.keepWaitingForLock(now, screenOffAt)) mainHandler.postDelayed(this, LockVerseRules.REPOST_POLL_MS)
        return
      }
      lastVerseRepostAt = now
      val app = applicationContext
      Thread { runCatching { AzamLockVerse.repostForLock(app) } }.start()
    }
  }
  private val screenReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
      if (intent?.action == Intent.ACTION_SCREEN_OFF) {
        clearOverlay(); reels?.hideBadge(); reels?.trackTime(null)
        screenOffAt = SystemClock.elapsedRealtime()
        mainHandler.removeCallbacks(verseRepost)
        if (LockVerseRules.mayRepost(screenOffAt, verseRepostPausedUntil)) mainHandler.post(verseRepost)
      }
      else {
        if (intent?.action == Intent.ACTION_USER_PRESENT) mainHandler.removeCallbacks(verseRepost)
        // A phone that lights up for new notifications would turn each lock into a wake: stop reposting for a while.
        if (intent?.action == Intent.ACTION_SCREEN_ON) {
          val now = SystemClock.elapsedRealtime()
          verseRepostWakes = LockVerseRules.nextWakeCount(LockVerseRules.wokeByRepost(now, lastVerseRepostAt), verseRepostWakes)
          if (LockVerseRules.shouldPause(verseRepostWakes)) { verseRepostPausedUntil = now + LockVerseRules.WAKE_PAUSE_MS; verseRepostWakes = 0 }
        }
        onBlockerConfigChanged()
        if (getSystemService(KeyguardManager::class.java)?.isKeyguardLocked != true) reels?.onScreenOn()
      }
    }
  }
  private val finishHandoff = Runnable {
    openingAzamUntil = 0L
    onBlockerConfigChanged()
  }
  /** "Ready, remind me at adhan": the pre-adhan card stays away until the adhan itself. */
  private var reminderDismissedId: String? = null
  private var reminderDismissedUntil = 0L
  /** Rebuilds the overlay when the pre-adhan card must turn into the adhan screen. */
  private val phaseSwitch = Runnable {
    clearOverlay()
    lastForegroundPackage?.let { reconcileForeground(it) }
  }

  override fun onServiceConnected() {
    instance = this
    reels = ReelsWatcher(this)
    popups = PrayerPopups(this)
    serviceInfo = serviceInfo.apply {
      // Scrolls feed the reels counter (short-video apps only; everything else is ignored at once).
      eventTypes = AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED or AccessibilityEvent.TYPE_VIEW_SCROLLED
      feedbackType = AccessibilityServiceInfo.FEEDBACK_GENERIC
      // 0: every event arrives. With a delay Android keeps only the last scroll event per window of time, and YouTube
      // sends three at once with the Shorts list first, so the reels counter would miss the feed's own events.
      notificationTimeout = 0
      // View ids let the reels counter recognise Instagram's story viewer (stories advance by taps, not scrolls).
      flags = flags or AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS
    }
    val filter = IntentFilter().apply {
      addAction(Intent.ACTION_SCREEN_ON)
      addAction(Intent.ACTION_SCREEN_OFF)
      addAction(Intent.ACTION_USER_PRESENT)
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      registerReceiver(screenReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
    } else {
      @Suppress("DEPRECATION")
      registerReceiver(screenReceiver, filter)
    }
    screenReceiverRegistered = true
    AzamBlockerScheduler.reconcile(this)
    onBlockerConfigChanged()
    Log.i("AzamBlocker", "Accessibility connected; persisted reminder restored")
  }

  /** Runs for an alarm, settings update, unlock, or cached schedule refresh. */
  fun onBlockerConfigChanged() {
    if (Looper.myLooper() != Looper.getMainLooper()) {
      mainHandler.post { onBlockerConfigChanged() }
      return
    }
    mainHandler.removeCallbacks(reminderTick)
    val config = BlockerStore.parse(this)
    popups?.onConfigChanged(config)
    val now = System.currentTimeMillis()
    BlockerScheduleResolver.nextBoundaryMillis(config, now)?.let { boundary ->
      // No polling loop: one main-thread callback at the next prayer boundary
      // also keeps a foreground target responsive if Android delays an alarm.
      mainHandler.postDelayed(reminderTick, (boundary - now).coerceAtLeast(1L))
    }
    if (!config.enabled) {
      clearOverlay()
      return
    }
    if (SystemClock.uptimeMillis() < openingAzamUntil) return
    lastForegroundPackage?.let { reconcileForeground(it) }
  }

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {
    if (event?.eventType == AccessibilityEvent.TYPE_VIEW_SCROLLED) { reels?.onScrolled(event); return }
    // Window-list changes include our own add/removeView operations, not app navigation.
    if (event?.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
    val foregroundPackage = event?.packageName?.toString() ?: return
    // A View in the overlay also reports Azam's package. Only an actual Azam
    // Activity is a navigation event; never dismiss the overlay for its own UI.
    if (foregroundPackage == packageName() && !isAzamActivity(event.className?.toString())) return
    // Keyboards, notification shade, volume panel and dialogs also fire window-state events.
    // They are not app navigation: the app underneath is still the foreground app.
    if (foregroundPackage != packageName() && !isActivityWindow(foregroundPackage, event.className?.toString())) return
    // A reels app locked until tomorrow (Pro) goes straight back home.
    if (reels?.onForeground(foregroundPackage) == true) return
    lastForegroundPackage = foregroundPackage
    popups?.refresh()
    if (foregroundPackage == packageName()) {
      openingAzamUntil = 0L
      mainHandler.removeCallbacks(finishHandoff)
    }
    if (SystemClock.uptimeMillis() < openingAzamUntil) return
    reconcileForeground(foregroundPackage)
  }

  private fun reconcileForeground(foregroundPackage: String) {
    val interactive = getSystemService(PowerManager::class.java)?.isInteractive == true
    val locked = getSystemService(KeyguardManager::class.java)?.isKeyguardLocked == true
    if (!interactive || locked) {
      clearOverlay()
      return
    }
    if (foregroundPackage == packageName() || safePackages().contains(foregroundPackage)) {
      clearOverlay()
      return
    }
    val config = BlockerStore.parse(this)
    if (!config.enabled || !config.blockedPackages.contains(foregroundPackage)) {
      clearOverlay()
      return
    }
    val entry = BlockerStore.activeEntry(this)
    if (entry == null) {
      clearOverlay()
      return
    }
    // A phone or video call (WhatsApp, Meet, Zoom...) is never cut off: a quiet reminder instead, and another look soon.
    if (CallState.inCall(this)) {
      clearOverlay()
      remindDuringCall(entry)
      mainHandler.removeCallbacks(skipEnded)
      mainHandler.postDelayed(skipEnded, 30_000L)
      return
    }
    EmergencyStore.skippingUntil(this, entry.id)?.let { until ->
      clearOverlay()
      scheduleSkipEnd(until)
      return
    }
    if (entry.id == reminderDismissedId && System.currentTimeMillis() < reminderDismissedUntil) {
      clearOverlay()
      scheduleSkipEnd(reminderDismissedUntil)
      return
    }
    if (overlay != null && (overlayEntryId != entry.id || activeTargetPackage != foregroundPackage)) {
      clearOverlay()
    }
    previousPackage = foregroundPackage
    activeTargetPackage = foregroundPackage
    if (overlay == null) showOverlay(entry, foregroundPackage)
  }

  private val skipEnded = Runnable { lastForegroundPackage?.let { reconcileForeground(it) } }

  /** One small banner per prayer window while a call keeps the app open. */
  private var callNoteEntryId: String? = null

  private fun remindDuringCall(entry: BlockerScheduleEntry) {
    if (callNoteEntryId == entry.id) return
    callNoteEntryId = entry.id
    val prayerName = OverlayText.get(this, "prayer.${entry.prayer}", entry.prayer)
    val note = textView(OverlayText.get(this, "inCall", "Sedang dalam panggilan · jangan lupa salat {prayer} setelahnya", mapOf("prayer" to prayerName)),
      13f, Color.WHITE, R.font.plus_jakarta_sans_semibold).apply {
      setPadding(dp(18), dp(12), dp(18), dp(12))
      background = rounded(Color.parseColor("#F20A2A47"), 22)
    }
    val params = WindowManager.LayoutParams(-2, -2, overlayType(),
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE, PixelFormat.TRANSLUCENT)
      .apply { gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL; y = dp(56) }
    val manager = getSystemService(WINDOW_SERVICE) as WindowManager
    runCatching { manager.addView(note, params) }.onSuccess {
      mainHandler.postDelayed({ runCatching { manager.removeView(note) } }, 6_000L)
    }
  }

  private fun scheduleSkipEnd(until: Long) {
    mainHandler.removeCallbacks(skipEnded)
    mainHandler.postDelayed(skipEnded, (until - System.currentTimeMillis()).coerceAtLeast(0L) + 500L)
  }

  override fun onInterrupt() {
    lastForegroundPackage = null
    clearOverlay()
  }

  override fun onDestroy() {
    if (screenReceiverRegistered) {
      unregisterReceiver(screenReceiver)
      screenReceiverRegistered = false
    }
    mainHandler.removeCallbacksAndMessages(null)
    clearOverlay()
    reels?.clear()
    reels = null
    popups?.destroy()
    popups = null
    if (instance === this) instance = null
    super.onDestroy()
  }

  fun onNativeCheckin(checkinId: String, completed: Boolean, returnToTarget: Boolean) {
    if (Looper.myLooper() != Looper.getMainLooper()) {
      mainHandler.post { onNativeCheckin(checkinId, completed, returnToTarget) }
      return
    }
    if (!completed) {
      onBlockerConfigChanged()
      return
    }
    clearOverlay()
    val target = if (returnToTarget) previousPackage else null
    previousPackage = null
    activeTargetPackage = null
    if (target != null && target != packageName()) {
      runCatching {
        packageManager.getLaunchIntentForPackage(target)?.let {
          startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
      }
    }
  }

  fun onReelsConfigChanged() {
    mainHandler.post { reels?.onConfigChanged() }
  }

  fun clearOverlay() {
    if (Looper.myLooper() != Looper.getMainLooper()) {
      mainHandler.post { clearOverlay() }
      return
    }
    cancelHold?.invoke()
    cancelHold = null
    overlay?.let { view ->
      runCatching { (getSystemService(WINDOW_SERVICE) as WindowManager).removeView(view) }
    }
    overlay = null
    overlayStatusText = null
    overlayEntryId = null
    activeTargetPackage = null
  }

  private val activityCache = HashMap<String, Boolean>()

  private fun isActivityWindow(pkg: String, className: String?): Boolean {
    if (className.isNullOrBlank()) return false
    val key = "$pkg/$className"
    activityCache[key]?.let { return it }
    val result = runCatching { packageManager.getActivityInfo(ComponentName(pkg, className), 0); true }.getOrDefault(false)
    if (activityCache.size > 400) activityCache.clear()
    activityCache[key] = result
    return result
  }

  private fun isAzamActivity(className: String?): Boolean {
    if (className == null) return false
    return runCatching {
      packageManager.getActivityInfo(ComponentName(packageName(), className), 0)
      true
    }.getOrDefault(false)
  }

  // Called from the playback service and media callbacks: views may only be touched on the main thread.
  fun onNativeAdhanStarted(entryId: String) {
    mainHandler.post { if (overlayEntryId == entryId) overlayStatusText?.text = OverlayText.get(this, "adhanPlaying", "Azan berkumandang") }
  }

  /** The adhan (or its Settings test) started or stopped: show or remove the card with the mute button. */
  fun onAdhanSoundChanged() {
    popups?.refresh()
  }

  internal fun foregroundPackage(): String? = lastForegroundPackage
  internal fun pauseScreenShowing(): Boolean = overlay != null

  fun onNativeAdhanFinished(entryId: String) {
    mainHandler.post { if (overlayEntryId == entryId) overlayStatusText?.text = OverlayText.get(this, "adhanDone", "Azan selesai · silakan check-in") }
  }

  private fun showOverlay(entry: BlockerScheduleEntry, targetPackage: String) {
    val zone = BlockerStore.timeZone(BlockerStore.parse(this).timezone)
    val adhanAt = BlockerStore.parseStartMillis(entry, zone, 0L)
    val now = System.currentTimeMillis()
    if (adhanAt != null && now < adhanAt) {
      showReminderOverlay(entry, targetPackage, adhanAt)
      return
    }
    val manager = getSystemService(WINDOW_SERVICE) as WindowManager
    val root = FrameLayout(this).apply {
      setBackgroundColor(Color.parseColor("#091F32"))
      // Consume touches outside the card too; the target app must not receive them.
      isClickable = true
      setPadding(dp(20), 0, dp(20), 0)
    }
    val card = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER_HORIZONTAL
      setPadding(dp(24), dp(28), dp(24), dp(24))
      background = cardBackground()
    }
    val prayerName = OverlayText.get(this, "prayer.${entry.prayer}", entry.prayer)
    val eyebrow = textView(OverlayText.get(this, "eyebrow", "WAKTU UNTUK BERJEDA"), 11f, COLOR_GOLD, R.font.plus_jakarta_sans_semibold)
    val title = textView(OverlayText.get(this, "title", "Saatnya {prayer}", mapOf("prayer" to prayerName)), 28f, Color.WHITE, R.font.plus_jakarta_sans_extrabold)
    val time = textView(entry.time.replace(':', '.'), 32f, COLOR_GOLD, R.font.plus_jakarta_sans_extrabold)
    val description = textView(
      OverlayText.get(this, "desc", "{app} dijeda sampai kamu selesai dan mencatat salat.", mapOf("app" to applicationLabel(targetPackage))),
      14f,
      COLOR_TEXT_SOFT,
      R.font.plus_jakarta_sans_regular,
    ).apply { gravity = Gravity.CENTER }
    val adhanStatus = when {
      BlockerStore.activeAdhanEntryId(this) == entry.id -> OverlayText.get(this, "adhanPlaying", "Azan berkumandang")
      BlockerStore.lastAdhanEntryId(this) == entry.id -> OverlayText.get(this, "adhanDone", "Azan selesai · silakan check-in")
      else -> OverlayText.get(this, "waiting", "Menunggu waktu salat")
    }
    val status = textView(
      adhanStatus,
      12f,
      COLOR_TEXT_SOFT,
      R.font.plus_jakarta_sans_semibold,
    ).apply {
      background = rounded(Color.parseColor("#255D82"), 20)
      setPadding(dp(16), 0, dp(16), 0)
      includeFontPadding = false
    }
    val helper = textView(
      OverlayText.get(this, "helper", "Tekan dan tahan 5 detik untuk memvalidasi salat."),
      11f,
      COLOR_TEXT_MUTED,
      R.font.plus_jakarta_sans_regular,
    ).apply { gravity = Gravity.CENTER }
    val note = textView(
      OverlayText.get(this, "note", "Peringatan: aplikasi target akan kembali dijeda sebelum check-in selesai."),
      11f,
      COLOR_GOLD_SOFT,
      R.font.plus_jakarta_sans_semibold,
    ).apply { gravity = Gravity.CENTER }
    val button = FrameLayout(this).apply {
      background = rounded(COLOR_PRIMARY, 18)
      clipToOutline = true
      isClickable = true
    }
    val progressFill = View(this).apply { background = rounded(COLOR_PROGRESS, 18) }
    button.addView(progressFill, FrameLayout.LayoutParams(0, -1, Gravity.START))
    val ring = HoldProgressView(this)
    val buttonLabel = textView(OverlayText.get(this, "hold", "Tahan 5 Detik untuk Konfirmasi"), 15f, COLOR_ON_ACTION, R.font.plus_jakarta_sans_semibold)
    val buttonContent = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER
      setPadding(dp(12), 0, dp(12), 0)
    }
    buttonContent.addView(ring, LinearLayout.LayoutParams(dp(25), dp(25)).apply { rightMargin = dp(10) })
    buttonContent.addView(buttonLabel, LinearLayout.LayoutParams(-2, -1))
    button.addView(buttonContent, FrameLayout.LayoutParams(-1, -1, Gravity.CENTER))
    val holdHandler = Handler(Looper.getMainLooper())
    val holdDuration = 5_000L
    var holdStartedAt = 0L
    var holdTriggered = false
    lateinit var updateProgress: Runnable
    fun resetHold() {
      holdHandler.removeCallbacks(updateProgress)
      holdStartedAt = 0L
      progressFill.layoutParams = FrameLayout.LayoutParams(0, -1, Gravity.START)
      progressFill.requestLayout()
      ring.progress = 0f
      buttonLabel.text = OverlayText.get(this, "hold", "Tahan 5 Detik untuk Konfirmasi")
      helper.text = "Tekan dan tahan 5 detik untuk memvalidasi salat."
      helper.setTextColor(COLOR_TEXT_MUTED)
    }
    updateProgress = object : Runnable {
      override fun run() {
        if (holdStartedAt == 0L || overlay !== root) {
          holdStartedAt = 0L
          return
        }
        val ratio = ((SystemClock.uptimeMillis() - holdStartedAt).toFloat() / holdDuration).coerceIn(0f, 1f)
        progressFill.layoutParams = FrameLayout.LayoutParams((button.width * ratio).toInt(), -1, Gravity.START)
        progressFill.requestLayout()
        ring.progress = ratio
        val secondsLeft = ceil((holdDuration - ratio * holdDuration) / 1_000.0).toInt().coerceAtLeast(1)
        buttonLabel.text = "Tahan ${secondsLeft} Detik... Tetap Khusyuk"
        if (ratio >= 1f) {
          holdTriggered = true
          holdStartedAt = 0L
          openAzam(entry, targetPackage)
        } else {
          holdHandler.postDelayed(this, 30L)
        }
      }
    }
    cancelHold = { holdHandler.removeCallbacks(updateProgress); holdStartedAt = 0L }
    button.setOnTouchListener { view, event ->
      when (event.actionMasked) {
        MotionEvent.ACTION_DOWN -> {
          // Inside a ScrollView: a tiny finger drift must not cancel the 5-second hold.
          view.parent?.requestDisallowInterceptTouchEvent(true)
          holdStartedAt = SystemClock.uptimeMillis()
          holdTriggered = false
          view.alpha = 0.9f
          buttonLabel.text = "Menahan... Terus Tahan"
          helper.text = "Memvalidasi kehadiran dan kesadaran salat..."
          helper.setTextColor(COLOR_GOLD_SOFT)
          holdHandler.post(updateProgress)
          true
        }
        MotionEvent.ACTION_MOVE -> {
          if (event.x < 0 || event.x > button.width || event.y < 0 || event.y > button.height) resetHold()
          true
        }
        MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
          if (!holdTriggered) resetHold()
          view.alpha = 1f
          true
        }
        else -> true
      }
    }

    val rakaat = textView(OverlayText.get(this, "rakaat", "Mulai hitung rakaat  ·  PRO"), 14f, COLOR_GOLD, R.font.plus_jakarta_sans_semibold).apply {
      background = GradientDrawable().apply {
        cornerRadius = dp(18).toFloat()
        setStroke(dp(1), COLOR_GOLD)
      }
      isClickable = true
      setOnClickListener { openRakaat(entry) }
    }

    card.addView(prayerIcon(entry.prayer), marginLp(dp(64), dp(64), bottomDp = 14))
    card.addView(eyebrow, marginLp(-1, dp(24), bottomDp = 4))
    card.addView(title, marginLp(-1, dp(42), bottomDp = 2))
    card.addView(time, marginLp(-1, dp(50), bottomDp = 8))
    card.addView(description, marginLp(-1, -2, bottomDp = 12))
    card.addView(status, marginLp(-1, dp(34), bottomDp = 18))
    card.addView(button, marginLp(-1, dp(56), bottomDp = 10))
    card.addView(rakaat, marginLp(-1, dp(52), bottomDp = 12))
    card.addView(helper, marginLp(-1, -2, bottomDp = 10))
    card.addView(note, marginLp(-1, -2))
    emergencyView(entry)?.let { card.addView(it, marginLp(-1, dp(44), topDp = 6)) }

    attachOverlay(manager, root, card, entry, targetPackage, status)
  }

  /**
   * Shown from the reminder start until the adhan: a calm verse card. It can be dismissed until
   * the adhan, when the full pause screen (with the rak'ah counter) comes back.
   */
  private fun showReminderOverlay(entry: BlockerScheduleEntry, targetPackage: String, adhanAt: Long) {
    val manager = getSystemService(WINDOW_SERVICE) as WindowManager
    val root = FrameLayout(this).apply {
      setBackgroundColor(Color.parseColor("#091F32"))
      isClickable = true
      setPadding(dp(20), 0, dp(20), 0)
    }
    val card = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER_HORIZONTAL
      setPadding(dp(24), dp(28), dp(24), dp(24))
      background = cardBackground()
    }
    val prayerName = OverlayText.get(this, "prayer.${entry.prayer}", entry.prayer)
    val eyebrow = textView(OverlayText.get(this, "soonEyebrow", "MENJELANG AZAN"), 11f, COLOR_GOLD, R.font.plus_jakarta_sans_semibold)
    val title = textView(OverlayText.get(this, "soonTitle", "Bersiap {prayer}", mapOf("prayer" to prayerName)), 26f, Color.WHITE, R.font.plus_jakarta_sans_extrabold)
    val time = textView(entry.time.replace(':', '.'), 30f, COLOR_GOLD, R.font.plus_jakarta_sans_extrabold)
    card.addView(prayerIcon(entry.prayer), marginLp(dp(56), dp(56), bottomDp = 14))
    card.addView(eyebrow, marginLp(-1, dp(22), bottomDp = 4))
    card.addView(title, marginLp(-1, dp(38), bottomDp = 2))
    card.addView(time, marginLp(-1, dp(44), bottomDp = 16))
    AyatCards.pick(this, entry.id)?.let { ayat ->
      val box = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        background = rounded(Color.parseColor("#14466E"), 20)
        setPadding(dp(18), dp(18), dp(18), dp(16))
      }
      box.addView(TextView(this).apply {
        text = ayat.arabic
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f)
        setTextColor(Color.WHITE)
        gravity = Gravity.CENTER
        textDirection = View.TEXT_DIRECTION_RTL
        setLineSpacing(dp(6).toFloat(), 1f)
      }, marginLp(-1, -2, bottomDp = 12))
      if (ayat.translation.isNotBlank()) {
        box.addView(textView(ayat.translation, 14f, COLOR_TEXT_SOFT, R.font.plus_jakarta_sans_regular).apply {
          setLineSpacing(dp(3).toFloat(), 1f)
        }, marginLp(-1, -2, bottomDp = 10))
      }
      box.addView(textView(ayat.reference, 11f, COLOR_GOLD_SOFT, R.font.plus_jakarta_sans_semibold), marginLp(-1, -2))
      card.addView(box, marginLp(-1, -2, bottomDp = 18))
    }
    val ready = textView(OverlayText.get(this, "soonReady", "Siap, ingatkan saat azan"), 15f, COLOR_ON_ACTION, R.font.plus_jakarta_sans_semibold).apply {
      background = rounded(COLOR_PRIMARY, 18)
      isClickable = true
      setOnClickListener {
        reminderDismissedId = entry.id
        reminderDismissedUntil = adhanAt
        clearOverlay()
        scheduleSkipEnd(adhanAt)
      }
    }
    card.addView(ready, marginLp(-1, dp(56)))
    mainHandler.removeCallbacks(phaseSwitch)
    mainHandler.postDelayed(phaseSwitch, (adhanAt - System.currentTimeMillis()).coerceAtLeast(0L) + 300L)
    attachOverlay(manager, root, card, entry, targetPackage, null)
  }

  private fun attachOverlay(manager: WindowManager, root: FrameLayout, card: View, entry: BlockerScheduleEntry, targetPackage: String, status: TextView?) {
    // Scrolls on small screens and large fonts instead of clipping the buttons.
    val scroll = ScrollView(this).apply {
      isFillViewport = true
      isVerticalScrollBarEnabled = false
    }
    val holder = FrameLayout(this)
    holder.addView(card, FrameLayout.LayoutParams(-1, -2, Gravity.CENTER).apply {
      leftMargin = dp(4)
      rightMargin = dp(4)
      topMargin = dp(24)
      bottomMargin = dp(24)
    })
    scroll.addView(holder, FrameLayout.LayoutParams(-1, -2))
    root.addView(scroll, FrameLayout.LayoutParams(-1, -1))
    val params = WindowManager.LayoutParams(
      -1,
      -1,
      overlayType(),
      WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
      PixelFormat.TRANSLUCENT,
    ).apply { gravity = Gravity.FILL }
    runCatching {
      manager.addView(root, params)
      overlay = root
      overlayStatusText = status
      overlayEntryId = entry.id
      activeTargetPackage = targetPackage
      Log.i("AzamBlocker", "Overlay attached; entry=${entry.id}")
    }.onFailure {
      Log.e("AzamBlocker", "Overlay attachment failed", it)
      clearOverlay()
    }
  }

  /** "Pause 5 min (3 left today)". Two taps on purpose: one accidental tap does nothing. */
  private fun emergencyView(entry: BlockerScheduleEntry): View? {
    if (EmergencyStore.allowance(this) == 0) return null
    val left = EmergencyStore.remaining(this)
    val minutes = EmergencyStore.minutes(this).toString()
    val idle = if (left > 0) OverlayText.get(this, "pause", "Jeda {minutes} menit (sisa {left} hari ini)", mapOf("minutes" to minutes, "left" to left.toString()))
    else OverlayText.get(this, "pauseNone", "Jatah jeda hari ini sudah habis")
    var armed = false
    val view = textView(idle, 12f, if (left > 0) COLOR_GOLD_SOFT else COLOR_TEXT_MUTED, R.font.plus_jakarta_sans_semibold).apply {
      gravity = Gravity.CENTER
      isClickable = left > 0
    }
    val disarm = Runnable { armed = false; view.text = idle }
    if (left > 0) view.setOnClickListener {
      if (!armed) {
        armed = true
        view.text = OverlayText.get(this, "pauseConfirm", "Ketuk sekali lagi untuk jeda {minutes} menit", mapOf("minutes" to minutes))
        mainHandler.postDelayed(disarm, 3000L)
        return@setOnClickListener
      }
      mainHandler.removeCallbacks(disarm)
      val until = EmergencyStore.use(this, entry.id) ?: return@setOnClickListener
      clearOverlay()
      scheduleSkipEnd(until)
    }
    return view
  }

  internal fun prayerIcon(prayer: String): ImageView = ImageView(this).apply {
    val resource = when (prayer.lowercase(Locale.US)) {
      "subuh" -> R.drawable.icon_subuh
      "zuhur", "dzuhur" -> R.drawable.icon_zuhur
      "asar" -> R.drawable.icon_asar
      "magrib", "isya" -> R.drawable.icon_isya
      else -> R.drawable.icon_isya
    }
    setImageResource(resource)
    scaleType = ImageView.ScaleType.FIT_CENTER
    contentDescription = "Ikon salat $prayer"
  }

  /** Opens the rak'ah counter in Azam (the Pro gate lives in the app). Not a check-in. */
  private fun openRakaat(entry: BlockerScheduleEntry) {
    val uri = Uri.Builder().scheme("azam").authority("rakaat").path("/")
      .appendQueryParameter("date", entry.date)
      .appendQueryParameter("prayer", entry.prayer)
      .build()
    val intent = Intent(Intent.ACTION_VIEW, uri).apply {
      setPackage(packageName())
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    }
    runCatching { startActivity(intent) }.onSuccess {
      openingAzamUntil = SystemClock.uptimeMillis() + 1_500L
      mainHandler.removeCallbacks(finishHandoff)
      mainHandler.postDelayed(finishHandoff, 1_500L)
      clearOverlay()
    }.onFailure { Log.e("AzamBlocker", "Could not open the rakaat counter", it) }
  }

  private fun openAzam(entry: BlockerScheduleEntry, targetPackage: String) {
    val checkinToken = BlockerStore.issueCheckinToken(this, entry.id) ?: run {
      overlayStatusText?.text = "Tidak dapat membuka check-in. Coba tahan kembali."
      return
    }
    val uri = Uri.Builder().scheme("azam").authority("blocker").path("/")
      .appendQueryParameter("date", entry.date)
      .appendQueryParameter("prayer", entry.prayer)
      .appendQueryParameter("targetPackage", targetPackage)
      .appendQueryParameter("token", checkinToken)
      .build()
    val intent = Intent(Intent.ACTION_VIEW, uri).apply {
      setPackage(packageName())
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    }
    // Removing the overlay can expose one last target event before Azam opens.
    // Keep a bounded handoff so that event cannot immediately recreate it.
    runCatching { startActivity(intent) }.onSuccess {
      openingAzamUntil = SystemClock.uptimeMillis() + 1_500L
      mainHandler.removeCallbacks(finishHandoff)
      mainHandler.postDelayed(finishHandoff, 1_500L)
      clearOverlay()
    }.onFailure {
      BlockerStore.revokeCheckinToken(this, checkinToken)
      cancelHold?.invoke()
      clearOverlay()
      showOverlay(entry, targetPackage)
    }
  }

  private fun safePackages(): Set<String> {
    val result = mutableSetOf(
      packageName(),
      "com.android.systemui",
      "com.android.permissioncontroller",
      "com.google.android.permissioncontroller",
      "com.android.packageinstaller",
    )
    runCatching {
      packageManager.resolveActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), 0)
        ?.activityInfo?.packageName?.let(result::add)
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      runCatching { getSystemService(android.telecom.TelecomManager::class.java)?.defaultDialerPackage?.let(result::add) }
    }
    result.add("com.android.settings")
    return result
  }

  private fun applicationLabel(packageName: String): String = runCatching {
    packageManager.getApplicationLabel(packageManager.getApplicationInfo(packageName, 0)).toString()
  }.getOrDefault("Aplikasi ini")

  private fun packageName() = applicationContext.packageName

  private fun overlayType() = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP_MR1) {
    WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY
  } else {
    WindowManager.LayoutParams.TYPE_SYSTEM_ALERT
  }

  private fun rounded(color: Int, radiusDp: Int) = GradientDrawable().apply {
    setColor(color)
    cornerRadius = dp(radiusDp).toFloat()
  }

  private fun cardBackground() = GradientDrawable(
    GradientDrawable.Orientation.TOP_BOTTOM,
    intArrayOf(COLOR_PRIMARY_DARK, COLOR_DEEP_BLUE),
  ).apply {
    cornerRadius = dp(28).toFloat()
    setStroke(dp(1), Color.parseColor("#3A86B7"))
  }

  private fun textView(value: String, size: Float, color: Int, font: Int) = TextView(this).apply {
    text = value
    setTextSize(TypedValue.COMPLEX_UNIT_SP, size)
    setTextColor(color)
    typeface = ResourcesCompat.getFont(this@AzamAccessibilityService, font) ?: typeface
    gravity = Gravity.CENTER
    includeFontPadding = false
  }

  private fun marginLp(width: Int, height: Int, topDp: Int = 0, bottomDp: Int = 0) = LinearLayout.LayoutParams(width, height).apply {
    topMargin = dp(topDp)
    bottomMargin = dp(bottomDp)
  }

  private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

  companion object {
    @Volatile var instance: AzamAccessibilityService? = null

    // Buttons are gold like the app's (src/theme.ts action / actionDeep / onAction), never blue.
    private val COLOR_PRIMARY = Color.parseColor("#F2B93B")
    private val COLOR_PROGRESS = Color.parseColor("#D29A1F")
    private val COLOR_ON_ACTION = Color.parseColor("#3A2A08")
    private val COLOR_PRIMARY_DARK = Color.parseColor("#1768A8")
    private val COLOR_DEEP_BLUE = Color.parseColor("#123F63")
    private val COLOR_GOLD = Color.parseColor("#F5C042")
    private val COLOR_GOLD_SOFT = Color.parseColor("#F6D98B")
    private val COLOR_TEXT_SOFT = Color.parseColor("#D7E9F5")
    private val COLOR_TEXT_MUTED = Color.parseColor("#B7D3E6")

    fun isRunning(): Boolean = instance != null

    fun isEnabled(context: Context): Boolean {
      val enabled = Settings.Secure.getString(context.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return false
      val expected = ComponentName(context, AzamAccessibilityService::class.java)
      return enabled.split(':').any { ComponentName.unflattenFromString(it)?.let { component -> component == expected } == true }
    }
  }
}

private class HoldProgressView(context: Context) : View(context) {
  var progress: Float = 0f
    set(value) {
      field = value.coerceIn(0f, 1f)
      invalidate()
    }

  private val trackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    color = Color.argb(70, 58, 42, 8)
    style = Paint.Style.STROKE
  }
  private val progressPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    color = Color.parseColor("#3A2A08")
    style = Paint.Style.STROKE
    strokeCap = Paint.Cap.ROUND
  }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    val stroke = resources.displayMetrics.density * 3f
    trackPaint.strokeWidth = stroke
    progressPaint.strokeWidth = stroke
    val half = min(width, height) / 2f
    val radius = half - stroke
    val left = width / 2f - radius
    val top = height / 2f - radius
    val right = width / 2f + radius
    val bottom = height / 2f + radius
    canvas.drawCircle(width / 2f, height / 2f, radius, trackPaint)
    canvas.drawArc(left, top, right, bottom, -90f, 360f * progress, false, progressPaint)
  }
}
