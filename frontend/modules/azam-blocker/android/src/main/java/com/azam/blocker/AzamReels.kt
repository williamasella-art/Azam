package com.azam.blocker

import android.accessibilityservice.AccessibilityService
import android.content.Context
import android.content.Intent
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.content.res.ResourcesCompat
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import kotlin.math.abs

/**
 * Reels counter: counts full-screen vertical videos swiped in short-video apps, shows the
 * running count at the top centre, and at the daily limit stops the app with a "today's bill"
 * card. "Remind me later" adds another round; locking the app until tomorrow needs Pro.
 */
object ReelsStore {
  private const val PREFS = "azam_reels"
  val WATCHED = setOf(
    "com.instagram.android",
    "com.zhiliaoapp.musically", "com.ss.android.ugc.trill", "com.ss.android.ugc.aweme",
    "com.google.android.youtube",
    "com.facebook.katana",
    "com.snapchat.android",
  )
  /** Stories count as reels too; this app's story viewer is recognised by its header. */
  const val STORY_APP = "com.instagram.android"
  /** In these apps every full-screen vertical pager is the short-video feed. */
  val ALL_SHORT = setOf("com.zhiliaoapp.musically", "com.ss.android.ugc.trill", "com.ss.android.ugc.aweme")

  /** [timePackages]: apps that close once [timeMinutes] of combined use are spent today (Pro). [timeMode] "steps": short
   * breaks that grow longer ([TimeBreaks]); "day": locked until tomorrow. */
  data class Config(val enabled: Boolean, val limit: Int, val proProof: String, val userId: String, val texts: JSONObject,
                    val timeEnabled: Boolean = false, val timeMinutes: Int = 30, val timePackages: Set<String> = emptySet(),
                    val timeMode: String = STEPS)
  const val STEPS = "steps"
  const val DAY = "day"
  data class Stats(val day: String, val count: Int, val millis: Long, val nextAt: Int, val lastAt: Long, val usedMs: Long = 0L)

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
  fun today(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
  fun nextMidnight(): Long = Calendar.getInstance().apply {
    add(Calendar.DAY_OF_YEAR, 1); set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
  }.timeInMillis

  fun configure(context: Context, payload: String) {
    val json = runCatching { JSONObject(payload) }.getOrDefault(JSONObject())
    val oldLimit = config(context).limit
    val stats = stats(context)
    prefs(context).edit().putString("config", json.toString()).apply()
    // A changed limit applies to today's current round; "remind me later" rounds stay as they are otherwise.
    val limit = limitOf(json)
    if (limit != oldLimit && stats.count < stats.nextAt) save(context, stats.copy(nextAt = maxOf(limit, stats.count + 1)))
  }

  private fun limitOf(json: JSONObject) = json.optInt("limit", 15).coerceIn(10, 500)

  fun config(context: Context): Config {
    val json = runCatching { JSONObject(prefs(context).getString("config", "{}") ?: "{}") }.getOrDefault(JSONObject())
    val time = json.optJSONObject("time")
    val apps = time?.optJSONArray("packages")
    val packages = if (apps == null) emptySet() else (0 until apps.length()).mapNotNull { i -> apps.optString(i).takeIf { it.isNotBlank() } }.toSet()
    return Config(json.optBoolean("enabled", false), limitOf(json), json.optString("proProof"), json.optString("userId"), json.optJSONObject("texts") ?: JSONObject(),
      time?.optBoolean("enabled", false) == true && packages.isNotEmpty(), (time?.optInt("minutes", 30) ?: 30).coerceIn(5, 600), packages,
      if (time?.optString("mode") == DAY) DAY else STEPS)
  }

  fun stats(context: Context): Stats {
    val p = prefs(context)
    val day = today()
    if (p.getString("day", "") != day) {
      val fresh = Stats(day, 0, 0L, config(context).limit, 0L)
      save(context, fresh)
      p.edit().putLong("usedMs", 0L).putInt("timeStep", 0).putLong("timeLockUntil", 0L).putLong("timeAllowMs", 0L).apply()
      return fresh
    }
    return Stats(day, p.getInt("count", 0), p.getLong("millis", 0L), p.getInt("nextAt", config(context).limit), p.getLong("lastAt", 0L), p.getLong("usedMs", 0L))
  }

  /** Adds time spent in the chosen apps today. Kept apart from [save] so a reel count never overwrites it. */
  fun addUsed(context: Context, ms: Long) {
    val s = stats(context)
    prefs(context).edit().putLong("usedMs", s.usedMs + ms).apply()
  }

  /** The break in force now, starting the next one when today's allowance is spent; null while the apps are free.
   * A free account never locks. In "day" mode the break lasts until midnight. */
  fun timeLock(context: Context, c: Config = config(context), now: Long = System.currentTimeMillis()): TimeBreaks.State? {
    if (!c.timeEnabled || !isPro(context)) return null
    val used = stats(context).usedMs
    val budget = c.timeMinutes * 60_000L
    if (c.timeMode == DAY) return if (used >= budget) TimeBreaks.State(0, nextMidnight(), 0L) else null
    val p = prefs(context)
    val state = TimeBreaks.State(p.getInt("timeStep", 0), p.getLong("timeLockUntil", 0L), p.getLong("timeAllowMs", 0L))
    val next = TimeBreaks.check(state, used, budget, now) ?: return null
    if (next != state) p.edit().putInt("timeStep", next.step).putLong("timeLockUntil", next.lockUntil).putLong("timeAllowMs", next.allowMs).apply()
    return next
  }

  /** Use left before the next break. */
  fun timeLeftMs(context: Context, c: Config = config(context)): Long {
    val budget = c.timeMinutes * 60_000L
    val allow = if (c.timeMode == DAY) budget else prefs(context).getLong("timeAllowMs", 0L).takeIf { it > 0L } ?: budget
    return allow - stats(context).usedMs
  }

  fun save(context: Context, stats: Stats) {
    prefs(context).edit().putString("day", stats.day).putInt("count", stats.count).putLong("millis", stats.millis)
      .putInt("nextAt", stats.nextAt).putLong("lastAt", stats.lastAt).apply()
  }

  fun lockedUntil(context: Context, pkg: String): Long = prefs(context).getLong("lock:$pkg", 0L)
  /** The prayer a lock lasts until ("Asar"), blank for older locks. */
  fun lockPrayer(context: Context, pkg: String): String = prefs(context).getString("lockPrayer:$pkg", "") ?: ""
  fun lock(context: Context, pkg: String, until: Long, prayer: String = "") {
    prefs(context).edit().putLong("lock:$pkg", until).putString("lockPrayer:$pkg", prayer).apply()
  }

  val PRAYERS = setOf("Subuh", "Zuhur", "Asar", "Magrib", "Isya")

  /** The next of the five prayers after [now] and its time, from the prayer schedule Azam keeps natively (14 days). */
  fun nextPrayer(context: Context, now: Long = System.currentTimeMillis()): Pair<String, Long>? {
    val blocker = BlockerStore.parse(context)
    val zone = BlockerStore.timeZone(blocker.timezone)
    return blocker.schedule.asSequence()
      .filter { it.prayer in PRAYERS }
      .mapNotNull { entry -> BlockerStore.parseStartMillis(entry, zone, 0L)?.let { entry.prayer to it } }
      .filter { it.second > now }
      .minByOrNull { it.second }
  }

  fun isPro(context: Context): Boolean {
    val c = config(context)
    return c.proProof.isNotBlank() && AzamProEntitlement.expiresAt(context, c.proProof, c.userId) > System.currentTimeMillis()
  }

  fun statusMap(context: Context): Map<String, Any> {
    val s = stats(context); val c = config(context)
    return mapOf("enabled" to c.enabled, "limit" to c.limit, "day" to s.day, "count" to s.count, "minutes" to (s.millis / 60000L).toInt(), "nextAt" to s.nextAt,
      "timeEnabled" to c.timeEnabled, "timeMinutes" to c.timeMinutes, "usedMinutes" to (s.usedMs / 60000L).toInt(), "timeMode" to c.timeMode)
      .plus(timeLock(context, c)?.let { lock ->
        mapOf("timeUp" to true, "timeLockUntil" to lock.lockUntil.toDouble(), "timeStep" to lock.step, "timeNextBreak" to TimeBreaks.minutes(lock.step))
      } ?: mapOf("timeUp" to false))
  }
}

/** Breaks after the daily minutes are spent (Pro): each one longer than the last, with a short round of use between
 * them. Pure: no Android state. */
object TimeBreaks {
  val STEPS = intArrayOf(5, 10, 15, 30, 45, 60)
  /** Use allowed after a break before the next one starts. */
  const val ROUND_MS = 5 * 60_000L

  /** Length in minutes of break number [index] (0-based); after the last step it stays the longest. */
  fun minutes(index: Int) = STEPS[index.coerceIn(0, STEPS.size - 1)]

  /** [step]: breaks taken today; [lockUntil]: end of the current one; [allowMs]: use at which the next starts (0: the daily budget). */
  data class State(val step: Int, val lockUntil: Long, val allowMs: Long)

  /** The break in force at [now], a new one when the allowance is spent, or null while the apps are free. */
  fun check(state: State, usedMs: Long, budgetMs: Long, now: Long): State? {
    if (state.lockUntil > now) return state
    val allow = if (state.allowMs > 0L) state.allowMs else budgetMs
    if (usedMs < allow) return null
    return State(state.step + 1, now + minutes(state.step) * 60_000L, usedMs + ROUND_MS)
  }
}

/** Decides when a swipe has brought a new reel on screen. Pure: no Android state. */
internal class ReelTracker {
  private var maxIndex = -1
  private var acc = 0
  private var settledPage = 0
  private var incomingPage = 0
  /** The pager reports scroll offsets, so its children are not compared as well (no double counts). */
  var deltaSeen = false
    private set

  fun reset() { maxIndex = -1; acc = 0; settledPage = 0; incomingPage = 0; deltaSeen = false }

  /** Adapter positions of the first/last visible item. Only a settled single page counts, and only moving forward. */
  fun onIndex(from: Int, to: Int): Boolean {
    if (from < 0) return false
    // The first event after opening a feed is the starting point, even mid-swipe, so the first swipe counts too.
    if (maxIndex < 0) { maxIndex = from; return false }
    if (from != to) return false
    if (from > maxIndex) { maxIndex = from; return true }
    // The feed was refreshed from the top: start counting from here again.
    if (from < maxIndex - 5) maxIndex = from
    return false
  }

  /** Scroll offset deltas (Android 9+) for pagers that report no positions. */
  fun onDelta(deltaY: Int, pageHeight: Int): Boolean {
    if (pageHeight <= 0 || deltaY == 0) return false
    deltaSeen = true
    acc += deltaY
    if (acc >= pageHeight * 6 / 10) { acc -= pageHeight; return true }
    if (acc <= -pageHeight * 6 / 10) acc += pageHeight
    return false
  }

  /**
   * One visible child of a pager that reports neither positions nor offsets (YouTube Shorts).
   * [id] identifies the child view; its bounds are the visible part, clipped to the pager.
   * A page that slid in from below and then filled the pager counts; one from above (going back) does not.
   */
  fun onPage(id: Int, top: Int, bottom: Int, pagerTop: Int, pagerBottom: Int): Boolean {
    val height = pagerBottom - pagerTop
    if (height <= 0) return false
    val slack = height / 40
    val atTop = abs(top - pagerTop) <= slack
    val atBottom = abs(bottom - pagerBottom) <= slack
    if (atTop && atBottom) {
      if (id == settledPage) return false
      val counted = id == incomingPage
      settledPage = id; incomingPage = 0
      return counted
    }
    if (id != settledPage && atBottom && top > pagerTop + slack) incomingPage = id
    return false
  }
}

class ReelsWatcher(private val service: AccessibilityService) {
  private val handler = Handler(Looper.getMainLooper())
  private val tracker = ReelTracker()
  private var trackedPackage: String? = null
  /** The feed being counted: another list of the same app (Instagram home vs Reels) starts afresh. */
  private var surfaceKey: String? = null
  private var badge: View? = null
  private var badgeText: TextView? = null
  private var bill: View? = null
  private var billShowing = false
  private var toast: View? = null
  private var shield: View? = null
  private var shieldShowing = false
  private var shieldTick: Runnable? = null
  private val screen = Rect()
  private val bounds = Rect()
  private var debugLogs = 0
  private var debugPackage: String? = null
  private val debuggable = (service.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0
  private var timedPackage: String? = null
  private var timedSince = 0L
  private val timeTick = Runnable { tickTime() }

  private val wm get() = service.getSystemService(Context.WINDOW_SERVICE) as WindowManager

  /** Window-state change to an app screen. Returns true when the app is locked and was sent home. */
  fun onForeground(pkg: String): Boolean {
    val switched = pkg != trackedPackage
    if (switched) {
      tracker.reset(); surfaceKey = null
      trackedPackage = if (pkg in ReelsStore.WATCHED) pkg else null
      if (trackedPackage == null) hideBadge()
    }
    // The break screen sits over the home screen; any other app brought forward (from recents, say) closes it.
    if (shieldShowing && pkg != homePackage && pkg != "com.android.systemui") hideShield()
    val config = ReelsStore.config(service)
    // Daily social-media time (Pro): an app the user chose closes once today's minutes are spent.
    // A phone or video call is never cut off.
    if (config.timeEnabled && pkg in config.timePackages && !CallState.inCall(service)) {
      ReelsStore.timeLock(service, config)?.let { lock -> closeForTime(pkg, config, lock); return true }
    }
    trackTime(pkg)
    if (switched) watchStories(if (config.enabled) trackedPackage else null)
    if (!config.enabled || pkg !in ReelsStore.WATCHED) return false
    val until = ReelsStore.lockedUntil(service, pkg)
    if (until > System.currentTimeMillis() && ReelsStore.isPro(service)) {
      hideBadge()
      service.performGlobalAction(AccessibilityService.GLOBAL_ACTION_HOME)
      val app = label(pkg)
      val prayer = ReelsStore.lockPrayer(service, pkg).takeIf { it.isNotBlank() }?.let { prayerName(it) }
      val title = if (prayer != null) text(config, "lockedPrayer", "{app} dikunci sampai {prayer}").replace("{prayer}", prayer)
        else text(config, "lockedLater", "{app} dikunci sebentar")
      showShield(pkg, config, until, 0, title.replace("{app}", app),
        text(config, "shieldReels", "Kamu memilih mengunci {app} setelah batas reels.").replace("{app}", app),
        untilLabel = prayer?.let { text(config, "shieldUntilPrayer", "sampai {prayer}").replace("{prayer}", it) } ?: text(config, "shieldLeft", "lagi"))
      return true
    }
    return false
  }

  private fun prayerName(prayer: String) = OverlayText.get(service, "prayer.$prayer", prayer)

  // ---- Instagram stories ----

  /** Instagram stories advance by taps, which send no scroll event. While Instagram is in front, a light look at the
   * story header (author and age) every ~0.7 s counts each story opened, the first one included. */
  private var storyKey: String? = null
  private val storyTick = Runnable { checkStory() }

  private fun watchStories(pkg: String?) {
    handler.removeCallbacks(storyTick)
    storyKey = null
    if (pkg == ReelsStore.STORY_APP) handler.postDelayed(storyTick, 800L)
  }

  private fun checkStory() {
    if (service.getSystemService(PowerManager::class.java)?.isInteractive != true) return // onScreenOn starts it again
    val config = ReelsStore.config(service)
    if (!config.enabled || trackedPackage != ReelsStore.STORY_APP) return
    if (billShowing || shieldShowing) { handler.postDelayed(storyTick, 1_500L); return }
    val root = service.rootInActiveWindow
    val key = try {
      if (root?.packageName?.toString() == ReelsStore.STORY_APP) storyKeyOf(root) else null
    } catch (e: RuntimeException) { null } finally { root?.let(::recycle) }
    if (key != null && key != storyKey) {
      if (debuggable) Log.d("AzamReels", "story $key")
      showBadge(ReelsStore.STORY_APP)
      onReel(ReelsStore.STORY_APP, config)
    }
    storyKey = key
    handler.postDelayed(storyTick, if (key != null) 700L else 1_500L)
  }

  private fun storyKeyOf(root: AccessibilityNodeInfo): String? {
    val author = firstText(root, "com.instagram.android:id/reel_viewer_title") ?: return null
    return "$author|${firstText(root, "com.instagram.android:id/reel_viewer_timestamp").orEmpty()}"
  }

  private fun firstText(root: AccessibilityNodeInfo, id: String): String? {
    val nodes = root.findAccessibilityNodeInfosByViewId(id)
    val value = nodes.firstOrNull()?.let { it.text?.toString() ?: it.contentDescription?.toString() }
    nodes.forEach(::recycle)
    return value?.takeIf { it.isNotBlank() }
  }

  fun onScrolled(event: AccessibilityEvent) {
    val pkg = event.packageName?.toString() ?: return
    if (pkg !in ReelsStore.WATCHED || billShowing || shieldShowing) return
    val config = ReelsStore.config(service)
    if (!config.enabled) return
    if (pkg != trackedPackage) { tracker.reset(); surfaceKey = null; trackedPackage = pkg }
    val source = event.source ?: return
    try {
      val from = event.fromIndex; val to = event.toIndex
      if (!isReelSurface(pkg, source)) {
        // Scrolling an ordinary feed of the same app (Instagram home, say): the reels count is not shown there.
        if (bounds.height() >= screen.height() / 2) hideBadge()
        log(pkg, event, source, "skip")
        return
      }
      if (from >= 0 && to - from >= 2) { hideBadge(); log(pkg, event, source, "feed"); return }
      val delta = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) event.scrollDeltaY else 0
      // Only the feed itself counts: YouTube also reports scrolls from views inside each page, at the same moment.
      val pager = isPager(event)
      if (pager) {
        val key = "${event.className}|${bounds.top}|${bounds.bottom}"
        if (key != surfaceKey) { tracker.reset(); surfaceKey = key }
      }
      val counted = when {
        pager && from >= 0 -> tracker.onIndex(from, to)
        // A RecyclerView pager without positions (YouTube Shorts): compare its pages, which survives skipped events.
        pager && event.className?.toString()?.endsWith("RecyclerView") == true -> pages(source)
        delta != 0 && (pager || pkg in ReelsStore.ALL_SHORT) -> tracker.onDelta(delta, bounds.height())
        else -> false
      }
      log(pkg, event, source, "counted=$counted")
      if (from < 0 || from == to) showBadge(pkg)
      if (counted) onReel(pkg, config)
    } finally {
      recycle(source)
    }
  }

  private fun isPager(event: AccessibilityEvent): Boolean {
    val name = event.className?.toString() ?: return false
    return name.endsWith("RecyclerView") || name.endsWith("ViewPager") || name.endsWith("ViewPager2")
  }

  /** Feeds the pager's visible children to the tracker (pagers without positions or offsets). */
  private fun pages(node: AccessibilityNodeInfo): Boolean {
    var counted = false
    val r = Rect()
    for (i in 0 until minOf(node.childCount, 4)) {
      val child = node.getChild(i) ?: continue
      child.getBoundsInScreen(r)
      val id = child.hashCode()
      recycle(child)
      if (r.width() < bounds.width() * 9 / 10) continue
      if (tracker.onPage(id, r.top, r.bottom, bounds.top, bounds.bottom)) counted = true
    }
    return counted
  }

  /** Debug builds only: what the counter saw, a few lines per app visit, for tuning detection on a device. */
  private fun log(pkg: String, event: AccessibilityEvent, source: AccessibilityNodeInfo, result: String) {
    if (!debuggable) return
    if (pkg != debugPackage) { debugPackage = pkg; debugLogs = 0 }
    if (debugLogs >= 40) return
    debugLogs++
    val delta = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) event.scrollDeltaY else 0
    Log.d("AzamReels", "$pkg ${event.className} b=${bounds.toShortString()} from=${event.fromIndex} to=${event.toIndex} dy=$delta kids=${source.childCount} $result")
  }

  /** A pager that fills (nearly) the whole screen and scrolls vertically. */
  private fun isReelSurface(pkg: String, node: AccessibilityNodeInfo): Boolean {
    node.getBoundsInScreen(bounds)
    screenBounds()
    // Reels feeds fill the width and most of the height (the app's own tab bar may stay below them).
    if (bounds.width() < screen.width() * 9 / 10 || bounds.height() < screen.height() * 3 / 4) return false
    val info = node.collectionInfo
    if (info != null && info.rowCount == 1 && info.columnCount > 1) return false // horizontal (stories)
    if (pkg in ReelsStore.ALL_SHORT) return true
    // Elsewhere the feed must be one item per screen: a page fills the pager, or (mid-swipe) two clipped pages do together.
    // An ordinary feed shows an item touching neither edge, or three items at once.
    val r = Rect()
    val slack = bounds.height() / 40
    var covered = 0
    for (i in 0 until minOf(node.childCount, 4)) {
      val child = node.getChild(i) ?: continue
      child.getBoundsInScreen(r)
      recycle(child)
      if (r.width() < bounds.width() * 9 / 10 || r.height() <= 0) continue
      if (r.height() >= bounds.height() * 9 / 10) return true
      if (abs(r.top - bounds.top) > slack && abs(r.bottom - bounds.bottom) > slack) return false
      covered += r.height()
    }
    return covered >= bounds.height() * 9 / 10
  }

  @Suppress("DEPRECATION")
  private fun recycle(node: AccessibilityNodeInfo) { if (Build.VERSION.SDK_INT < 33) node.recycle() }

  private fun screenBounds() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) screen.set(wm.currentWindowMetrics.bounds)
    else { val m = service.resources.displayMetrics; screen.set(0, 0, m.widthPixels, m.heightPixels) }
  }

  private fun onReel(pkg: String, config: ReelsStore.Config) {
    val now = System.currentTimeMillis()
    val s = ReelsStore.stats(service)
    // Time spent: the gap since the last reel, capped so a paused phone does not count.
    val gap = if (s.lastAt > 0) (now - s.lastAt).coerceIn(0L, 60_000L) else 15_000L
    val next = s.copy(count = s.count + 1, millis = s.millis + gap, lastAt = now)
    ReelsStore.save(service, next)
    badgeText?.text = "${next.count}"
    if (next.count >= next.nextAt) showBill(pkg, config, next)
  }

  // ---- views ----

  private fun showBadge(pkg: String) {
    if (badge != null) return
    val count = ReelsStore.stats(service).count
    val row = LinearLayout(service).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      setPadding(dp(6), dp(4), dp(12), dp(4))
      background = rounded(Color.parseColor("#E6071B31"), 18).apply { setStroke(dp(1), Color.parseColor("#66F5C86A")) }
      elevation = dp(4).toFloat()
    }
    row.addView(ImageView(service).apply { setImageDrawable(runCatching { service.packageManager.getApplicationIcon(service.packageName) }.getOrNull()) },
      LinearLayout.LayoutParams(dp(24), dp(24)).apply { rightMargin = dp(6) })
    val text = textView("$count", 14f, Color.parseColor("#FFE3A3"), R.font.plus_jakarta_sans_extrabold)
    row.addView(text)
    row.addView(textView(" reels", 11f, Color.parseColor("#D7E9F5"), R.font.plus_jakarta_sans_semibold))
    val params = WindowManager.LayoutParams(-2, -2, overlayType(),
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
      PixelFormat.TRANSLUCENT).apply { gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL; y = statusBar() + dp(6) }
    runCatching { wm.addView(row, params); badge = row; badgeText = text }
      .onFailure { Log.w("AzamReels", "badge", it) }
  }

  fun hideBadge() {
    badge?.let { v -> runCatching { wm.removeView(v) } }
    badge = null; badgeText = null
  }

  private fun showBill(pkg: String, config: ReelsStore.Config, s: ReelsStore.Stats) {
    if (billShowing) return
    billShowing = true
    hideBadge()
    // Stop the feed (and its sound) first; the card then sits over the home screen.
    service.performGlobalAction(AccessibilityService.GLOBAL_ACTION_HOME)
    val minutes = (s.millis / 60000L).coerceAtLeast(1L)
    val pages = (minutes / 2).coerceAtLeast(1L)
    val app = label(pkg)
    val pro = ReelsStore.isPro(service)
    val root = FrameLayout(service).apply { setBackgroundColor(Color.parseColor("#CC020A14")) }
    val card = LinearLayout(service).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER_HORIZONTAL
      setPadding(dp(22), dp(24), dp(22), dp(18))
      background = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(Color.parseColor("#0A2A47"), Color.parseColor("#04101F"))).apply {
        cornerRadius = dp(28).toFloat(); setStroke(dp(1), Color.parseColor("#3A86B7"))
      }
    }
    card.addView(ImageView(service).apply { setImageDrawable(runCatching { service.packageManager.getApplicationIcon(service.packageName) }.getOrNull()) }, lp(dp(56), dp(56), bottom = 12))
    card.addView(textView(text(config, "billTag", "TAGIHAN SCROLL HARI INI"), 11f, Color.parseColor("#F5C86A"), R.font.plus_jakarta_sans_extrabold).apply { letterSpacing = 0.12f }, lp(-1, -2, bottom = 6))
    card.addView(textView(text(config, "billTitle", "Kamu sudah menonton {n} reels").replace("{n}", "${s.count}"), 21f, Color.WHITE, R.font.plus_jakarta_sans_extrabold), lp(-1, -2, bottom = 14))

    // The receipt.
    val receipt = LinearLayout(service).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(dp(16), dp(14), dp(16), dp(14))
      background = rounded(Color.parseColor("#FFF8EC"), 16)
    }
    val ink = Color.parseColor("#3A2A08"); val soft = Color.parseColor("#7A6440")
    receipt.addView(receiptRow(text(config, "rowReels", "Reels ditonton"), "${s.count}", soft, ink))
    receipt.addView(receiptRow(text(config, "rowTime", "Waktu terpakai"), text(config, "minutes", "{n} mnt").replace("{n}", "$minutes"), soft, ink))
    receipt.addView(receiptRow(text(config, "rowQuran", "Cukup untuk membaca"), text(config, "pages", "±{n} hlm Al-Qur'an").replace("{n}", "$pages"), soft, ink))
    receipt.addView(View(service).apply { background = rounded(Color.parseColor("#33A07B3B"), 1) }, lp(-1, dp(2), top = 8, bottom = 8))
    receipt.addView(receiptRow(text(config, "rowTotal", "TOTAL"), text(config, "minutes", "{n} mnt").replace("{n}", "$minutes"), ink, ink, bold = true))
    val holder = FrameLayout(service)
    holder.addView(receipt, FrameLayout.LayoutParams(-1, -2))
    holder.addView(textView(text(config, "stamp", "WAKTU TAK BISA KEMBALI"), 10f, Color.parseColor("#D9485F"), R.font.plus_jakarta_sans_extrabold).apply {
      setPadding(dp(8), dp(3), dp(8), dp(3))
      background = GradientDrawable().apply { cornerRadius = dp(6).toFloat(); setStroke(dp(2), Color.parseColor("#D9485F")) }
      rotation = -9f; alpha = 0.85f
    }, FrameLayout.LayoutParams(-2, -2, Gravity.END or Gravity.BOTTOM).apply { rightMargin = dp(10); bottomMargin = dp(34) })
    card.addView(holder, lp(-1, -2, bottom = 12))
    card.addView(textView(text(config, "billNote", "Waktumu berharga. Istirahat sebentar, lalu lanjutkan yang lebih penting."), 13f, Color.parseColor("#B7D3E6"), R.font.plus_jakarta_sans_regular).apply { setLineSpacing(0f, 1.2f) }, lp(-1, -2, bottom = 16))

    // Locked until the next prayer, not all day: the break ends with a reason to stand up and pray.
    val next = ReelsStore.nextPrayer(service)
    val prayer = next?.let { prayerName(it.first) }
    val lockLabel = (if (prayer != null) text(config, "lockPrayer", "Kunci {app} sampai {prayer}").replace("{prayer}", prayer)
      else text(config, "lockLater", "Kunci {app} 3 jam")).replace("{app}", app) + if (pro) "" else "  · PRO"
    card.addView(button(lockLabel, gold = true) {
      if (ReelsStore.isPro(service)) {
        val target = ReelsStore.nextPrayer(service)
        ReelsStore.lock(service, pkg, target?.second ?: (System.currentTimeMillis() + 3 * 3_600_000L), target?.first.orEmpty())
        ReelsStore.save(service, ReelsStore.stats(service).let { it.copy(nextAt = it.count + config.limit) })
        hideBill()
        val name = target?.let { prayerName(it.first) }
        showToast((if (name != null) text(config, "lockedPrayer", "{app} dikunci sampai {prayer}").replace("{prayer}", name)
          else text(config, "lockedLater", "{app} dikunci sebentar")).replace("{app}", app))
      } else {
        ReelsStore.save(service, ReelsStore.stats(service).let { it.copy(nextAt = it.count + config.limit) })
        hideBill()
        openProOffer()
      }
    }, lp(-1, dp(54), bottom = 10))
    card.addView(button(text(config, "later", "Ingatkan nanti (+{n} reels)").replace("{n}", "${config.limit}"), gold = false) {
      ReelsStore.save(service, ReelsStore.stats(service).let { it.copy(nextAt = it.count + config.limit) })
      hideBill()
      runCatching { service.packageManager.getLaunchIntentForPackage(pkg)?.let { service.startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } }
    }, lp(-1, dp(50)))

    root.addView(card, FrameLayout.LayoutParams(-1, -2, Gravity.CENTER).apply { leftMargin = dp(20); rightMargin = dp(20) })
    val params = WindowManager.LayoutParams(-1, -1, overlayType(),
      WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE, PixelFormat.TRANSLUCENT)
    // Give the home action a moment so the card lands on the launcher, not the closing feed.
    handler.postDelayed({
      if (!billShowing) return@postDelayed
      runCatching { wm.addView(root, params); bill = root }.onFailure { billShowing = false; Log.w("AzamReels", "bill", it) }
    }, 250L)
  }

  fun hideBill() {
    bill?.let { v -> runCatching { wm.removeView(v) } }
    bill = null
    billShowing = false
  }

  private fun showToast(message: String) {
    toast?.let { v -> runCatching { wm.removeView(v) } }
    val view = textView("🔒  $message", 13f, Color.WHITE, R.font.plus_jakarta_sans_semibold).apply {
      setPadding(dp(16), dp(10), dp(16), dp(10)); background = rounded(Color.parseColor("#EE071B31"), 20)
    }
    val params = WindowManager.LayoutParams(-2, -2, overlayType(),
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE, PixelFormat.TRANSLUCENT)
      .apply { gravity = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL; y = dp(96) }
    runCatching { wm.addView(view, params); toast = view }
    handler.postDelayed({ if (toast === view) { runCatching { wm.removeView(view) }; toast = null } }, 3200L)
  }

  private fun openProOffer() {
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse("azam://pro-offer?reason=reels")).apply {
      setPackage(service.packageName)
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    }
    runCatching { service.startActivity(intent) }.onFailure { Log.w("AzamReels", "pro offer", it) }
  }

  // ---- daily social-media time (Pro) ----

  /** A real app window came to the front ([pkg] null: the screen went off). Time in the chosen apps adds up. */
  fun trackTime(pkg: String?) {
    flushTime()
    handler.removeCallbacks(timeTick)
    val c = ReelsStore.config(service)
    timedPackage = if (pkg != null && c.timeEnabled && pkg in c.timePackages && ReelsStore.isPro(service)) pkg else null
    timedSince = SystemClock.elapsedRealtime()
    if (timedPackage != null) scheduleTick(c)
  }

  /** Screen on and unlocked: resume with whichever app is in front. */
  fun onScreenOn() {
    frontPackage()?.let { trackTime(it) }
    if (ReelsStore.config(service).enabled) watchStories(trackedPackage)
  }

  /** Settings changed in Azam: new minutes or apps apply at once. */
  fun onConfigChanged() {
    val c = ReelsStore.config(service)
    if (!c.enabled) { hideBadge(); hideBill() }
    if (shieldShowing && ReelsStore.timeLock(service, c) == null) hideShield()
    trackTime(timedPackage ?: frontPackage())
  }

  private fun flushTime() {
    if (timedPackage == null) return
    val now = SystemClock.elapsedRealtime()
    // A tick is due every 30 s at most, so a longer gap means the phone slept: it is not counted.
    val spent = (now - timedSince).coerceIn(0L, 60_000L)
    timedSince = now
    if (spent > 0L) ReelsStore.addUsed(service, spent)
  }

  private fun scheduleTick(c: ReelsStore.Config) {
    handler.postDelayed(timeTick, ReelsStore.timeLeftMs(service, c).coerceIn(1_000L, 30_000L))
  }

  private fun tickTime() {
    val pkg = timedPackage ?: return
    if (service.getSystemService(PowerManager::class.java)?.isInteractive != true) { trackTime(null); return }
    // A window event can be missed: check which app is really in front (the shade and Azam's own cards do not count).
    val front = frontPackage()
    if (front != null && front != pkg && front != "com.android.systemui" && front != service.packageName) { trackTime(front); return }
    flushTime()
    val c = ReelsStore.config(service)
    val lock = if (CallState.inCall(service)) null else ReelsStore.timeLock(service, c)
    if (lock != null) closeForTime(pkg, c, lock) else scheduleTick(c)
  }

  private fun closeForTime(pkg: String, c: ReelsStore.Config, lock: TimeBreaks.State) {
    flushTime()
    timedPackage = null
    handler.removeCallbacks(timeTick)
    hideBadge(); hideBill()
    service.performGlobalAction(AccessibilityService.GLOBAL_ACTION_HOME)
    val app = label(pkg)
    val used = (ReelsStore.stats(service).usedMs / 60000L).coerceAtLeast(1L)
    if (lock.step == 0) {
      showShield(pkg, c, lock.lockUntil, 0, text(c, "locked", "{app} dikunci sampai besok").replace("{app}", app),
        text(c, "timeUp", "Waktu sosmed hari ini ({n} menit) sudah habis.").replace("{app}", app).replace("{n}", "$used"))
    } else {
      showShield(pkg, c, lock.lockUntil, lock.step, text(c, "shieldTitle", "Istirahat dulu dari {app}").replace("{app}", app),
        text(c, "shieldBody", "Kamu sudah {n} menit di sosmed hari ini.").replace("{n}", "$used"))
    }
  }

  // ---- break screen ----

  private val homePackage: String? by lazy {
    runCatching { service.packageManager.resolveActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), 0)?.activityInfo?.packageName }.getOrNull()
  }

  /**
   * Full-screen break over the home screen (the app was sent home first, so its video and sound stop). A gold ring fills
   * as the break passes, with the time left inside it; [step] > 0 also shows the ladder of breaks, longer each time.
   * [step] 0 with [untilLabel]: a countdown to [until] (the next prayer); without it, locked until tomorrow.
   */
  private fun showShield(pkg: String, c: ReelsStore.Config, until: Long, step: Int, title: String, body: String, untilLabel: String? = null) {
    hideShield()
    shieldShowing = true
    val app = label(pkg)
    val timed = step > 0
    val counting = timed || untilLabel != null
    val total = if (timed) TimeBreaks.minutes(step - 1) * 60_000L else (until - System.currentTimeMillis()).coerceAtLeast(1L)
    val gold = Color.parseColor("#F5C86A"); val mist = Color.parseColor("#B7D3E6"); val dim = Color.parseColor("#7FA2BC")
    val root = FrameLayout(service).apply {
      background = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
        intArrayOf(Color.parseColor("#0D3559"), Color.parseColor("#061A30"), Color.parseColor("#020A14")))
      // Touches stay on the break screen, never on the home screen under it.
      isClickable = true
    }
    val column = LinearLayout(service).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL; setPadding(dp(28), 0, dp(28), 0) }
    column.addView(textView(text(c, "shieldTag", "WAKTU ISTIRAHAT"), 11f, gold, R.font.plus_jakarta_sans_extrabold).apply { letterSpacing = 0.14f }, lp(-1, -2, bottom = 10))
    column.addView(textView(title, 24f, Color.WHITE, R.font.plus_jakarta_sans_extrabold).apply { setLineSpacing(0f, 1.1f) }, lp(-1, -2, bottom = 10))
    column.addView(textView(body, 14f, mist, R.font.plus_jakarta_sans_regular).apply { setLineSpacing(0f, 1.25f) }, lp(-1, -2, bottom = 28))

    val ring = BreakRing(service, dp(9).toFloat())
    val dial = FrameLayout(service)
    dial.addView(View(service).apply {
      background = GradientDrawable().apply {
        gradientType = GradientDrawable.RADIAL_GRADIENT; gradientRadius = dp(120).toFloat()
        colors = intArrayOf(Color.parseColor("#33F5C86A"), Color.TRANSPARENT)
      }
    }, FrameLayout.LayoutParams(-1, -1))
    dial.addView(ring, FrameLayout.LayoutParams(-1, -1))
    val inner = LinearLayout(service).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL }
    inner.addView(ImageView(service).apply { setImageResource(R.drawable.azam_break) }, LinearLayout.LayoutParams(dp(76), dp(76)).apply { bottomMargin = dp(2) })
    // One line across the whole dial, sized in dp (the system font size cannot push the seconds out), even digits so
    // the time never shifts as it counts down.
    val clock = textView("", 34f, Color.WHITE, R.font.plus_jakarta_sans_extrabold).apply {
      setTextSize(TypedValue.COMPLEX_UNIT_DIP, 34f); setSingleLine(true); ellipsize = null; fontFeatureSettings = "tnum"
    }
    inner.addView(clock, LinearLayout.LayoutParams(-1, -2))
    val caption = textView(untilLabel ?: if (timed) text(c, "shieldLeft", "lagi") else text(c, "shieldUntil", "sampai besok"), 12f, dim, R.font.plus_jakarta_sans_semibold)
    inner.addView(caption, lp(-2, -2, top = 4))
    dial.addView(inner, FrameLayout.LayoutParams(-1, -2, Gravity.CENTER))
    column.addView(dial, LinearLayout.LayoutParams(dp(236), dp(236)).apply { bottomMargin = dp(26) })

    if (timed) {
      // The ladder: this break in gold, the ones taken dimmed, the longer ones still ahead outlined.
      val current = (step - 1).coerceAtMost(TimeBreaks.STEPS.size - 1)
      val ladder = LinearLayout(service).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER }
      TimeBreaks.STEPS.forEachIndexed { i, minutes ->
        val color = when { i == current -> Color.parseColor("#3A2A08"); i < current -> gold; else -> dim }
        ladder.addView(textView("$minutes", 12f, color, R.font.plus_jakarta_sans_extrabold).apply {
          background = when {
            i == current -> rounded(gold, 12)
            i < current -> rounded(Color.parseColor("#2EF5C86A"), 12)
            else -> GradientDrawable().apply { cornerRadius = dp(12).toFloat(); setStroke(dp(1), Color.parseColor("#3A5C7A")) }
          }
        }, LinearLayout.LayoutParams(dp(40), dp(28)).apply { leftMargin = dp(3); rightMargin = dp(3) })
      }
      column.addView(ladder, lp(-2, -2, bottom = 10))
      column.addView(textView(text(c, "shieldStep", "Istirahat ke-{k} hari ini · berikutnya {m} menit")
        .replace("{k}", "$step").replace("{m}", "${TimeBreaks.minutes(step)}"), 12f, mist, R.font.plus_jakarta_sans_semibold), lp(-1, -2, bottom = 4))
      column.addView(textView(text(c, "shieldRound", "Setelah terbuka, kamu punya {n} menit sebelum istirahat berikutnya.")
        .replace("{n}", "${TimeBreaks.ROUND_MS / 60_000L}"), 12f, dim, R.font.plus_jakarta_sans_regular).apply { setLineSpacing(0f, 1.2f) }, lp(-1, -2, bottom = 26))
    }
    val action = button(text(c, "shieldOk", "Oke, tutup"), gold = true) { hideShield() }
    column.addView(action, LinearLayout.LayoutParams(-1, dp(54)))
    root.addView(column, FrameLayout.LayoutParams(-1, -2, Gravity.CENTER))

    val tick = object : Runnable {
      override fun run() {
        if (!counting) { ring.progress = 1f; clock.text = text(c, "shieldTomorrow", "Besok"); return }
        val left = until - System.currentTimeMillis()
        if (left <= 0L) {
          ring.progress = 1f; clock.text = "00:00"; caption.text = text(c, "shieldDone", "sudah terbuka")
          action.text = text(c, "shieldOpen", "Buka {app}").replace("{app}", app)
          action.setOnClickListener { hideShield(); runCatching { service.packageManager.getLaunchIntentForPackage(pkg)?.let { service.startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } } }
          return
        }
        ring.progress = (1f - left.toFloat() / total).coerceIn(0f, 1f)
        val secs = (left + 999L) / 1000L
        clock.text = if (secs >= 3600L) String.format(Locale.US, "%d:%02d:%02d", secs / 3600, secs / 60 % 60, secs % 60)
          else String.format(Locale.US, "%02d:%02d", secs / 60, secs % 60)
        handler.postDelayed(this, (left % 1000L).coerceAtLeast(50L))
      }
    }
    shieldTick = tick
    tick.run()
    val params = WindowManager.LayoutParams(-1, -1, overlayType(),
      WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE, PixelFormat.OPAQUE)
    root.alpha = 0f
    // Give the home action a moment so the screen lands on the launcher, not the closing app.
    handler.postDelayed({
      if (!shieldShowing || shieldTick !== tick) return@postDelayed
      runCatching { wm.addView(root, params); shield = root; root.animate().alpha(1f).setDuration(220L).start() }
        .onFailure { shieldShowing = false; Log.w("AzamReels", "shield", it) }
    }, 250L)
  }

  fun hideShield() {
    shieldTick?.let { handler.removeCallbacks(it) }
    shieldTick = null
    shield?.let { v -> runCatching { wm.removeView(v) } }
    shield = null
    shieldShowing = false
  }

  private fun frontPackage(): String? = runCatching {
    service.rootInActiveWindow?.let { node -> node.packageName?.toString().also { recycle(node) } }
  }.getOrNull()

  fun clear() { flushTime(); timedPackage = null; hideBadge(); hideBill(); hideShield(); toast?.let { v -> runCatching { wm.removeView(v) } }; toast = null; handler.removeCallbacksAndMessages(null) }

  // ---- helpers ----

  private fun receiptRow(left: String, right: String, leftColor: Int, rightColor: Int, bold: Boolean = false) = LinearLayout(service).apply {
    orientation = LinearLayout.HORIZONTAL
    setPadding(0, dp(3), 0, dp(3))
    val font = if (bold) R.font.plus_jakarta_sans_extrabold else R.font.plus_jakarta_sans_semibold
    addView(textView(left, 13f, leftColor, font).apply { gravity = Gravity.START }, LinearLayout.LayoutParams(0, -2, 1f))
    addView(textView(right, 13f, rightColor, R.font.plus_jakarta_sans_extrabold).apply { gravity = Gravity.END })
  }

  private fun button(label: String, gold: Boolean, onClick: () -> Unit) = textView(label, 15f, if (gold) Color.parseColor("#3A2A08") else Color.parseColor("#D7E9F5"), R.font.plus_jakarta_sans_extrabold).apply {
    background = if (gold) GradientDrawable(GradientDrawable.Orientation.TL_BR, intArrayOf(Color.parseColor("#FFE3A3"), Color.parseColor("#E9A93A"))).apply { cornerRadius = dp(27).toFloat() }
      else rounded(Color.parseColor("#1AFFFFFF"), 25)
    isClickable = true
    setOnClickListener { onClick() }
  }

  private fun text(config: ReelsStore.Config, key: String, fallback: String) = config.texts.optString(key).ifBlank { fallback }

  private fun label(pkg: String): String = runCatching {
    service.packageManager.getApplicationLabel(service.packageManager.getApplicationInfo(pkg, 0)).toString()
  }.getOrDefault("Aplikasi ini")

  private fun textView(value: String, size: Float, color: Int, font: Int) = TextView(service).apply {
    text = value
    setTextSize(TypedValue.COMPLEX_UNIT_SP, size)
    setTextColor(color)
    typeface = ResourcesCompat.getFont(service, font) ?: typeface
    gravity = Gravity.CENTER
    includeFontPadding = false
  }

  private fun rounded(color: Int, radiusDp: Int) = GradientDrawable().apply { setColor(color); cornerRadius = dp(radiusDp).toFloat() }
  private fun lp(width: Int, height: Int, top: Int = 0, bottom: Int = 0) = LinearLayout.LayoutParams(width, height).apply { topMargin = dp(top); bottomMargin = dp(bottom) }
  private fun dp(value: Int) = (value * service.resources.displayMetrics.density).toInt()
  private fun statusBar(): Int {
    val id = service.resources.getIdentifier("status_bar_height", "dimen", "android")
    return if (id > 0) service.resources.getDimensionPixelSize(id) else dp(24)
  }
  private fun overlayType() = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP_MR1) WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY
    else WindowManager.LayoutParams.TYPE_SYSTEM_ALERT
}

/** A thin gold ring on a faint track; [progress] 0..1 is the part of the break that has passed. */
private class BreakRing(context: Context, private val stroke: Float) : View(context) {
  var progress = 0f
    set(value) { field = value; invalidate() }
  private val track = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = stroke; color = Color.parseColor("#1FFFFFFF") }
  private val arc = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.STROKE; strokeWidth = stroke; strokeCap = Paint.Cap.ROUND; color = Color.parseColor("#F5C86A")
  }
  private val box = RectF()

  override fun onDraw(canvas: Canvas) {
    val inset = stroke / 2f + 1f
    box.set(inset, inset, width - inset, height - inset)
    canvas.drawArc(box, 0f, 360f, false, track)
    if (progress > 0f) canvas.drawArc(box, -90f, 360f * progress, false, arc)
  }
}
