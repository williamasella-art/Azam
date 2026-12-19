package com.azam.blocker

/** The lock-screen verse's plain rules, kept apart from Android classes so they run in JVM unit tests. */
object LockVerseRules {
  /**
   * Xiaomi's "Carousel Wallpaper" (and other lock-screen magazines) register here, and put their own picture
   * on the lock screen each time it locks, over Azam's. "none_provider" is what the phone stores when it is off.
   */
  const val PROVIDER_KEY = "lock_wallpaper_provider_authority"

  fun carouselActive(authority: String?): Boolean {
    val value = authority?.trim().orEmpty()
    return value.isNotEmpty() && !value.equals("null", ignoreCase = true) && !value.contains("none_provider", ignoreCase = true)
  }

  /** Azam's picture is gone when the lock wallpaper is no longer the one Azam set (another app or the phone replaced it). */
  fun replaced(ours: Int, current: Int): Boolean = ours > 0 && current > 0 && current != ours

  /** Only take away a lock wallpaper that is still Azam's (an unknown id comes from an older version: it was ours). */
  fun mayClear(ours: Int, current: Int): Boolean = ours <= 0 || current <= 0 || current == ours

  /** The notification: "Ayat hari ini · QS. Al-Insyirah 94:5", the meaning on one line, Arabic and meaning when opened. */
  fun title(badge: String, ref: String): String = listOf(badge.trim(), ref.trim()).filter { it.isNotEmpty() }.joinToString(" · ")
  fun shortText(arab: String, text: String): String = text.trim().ifEmpty { arab.trim() }
  fun bigText(arab: String, text: String): String = listOf(arab.trim(), text.trim()).filter { it.isNotEmpty() }.joinToString("\n\n")

  /**
   * HyperOS (and Android's "only unseen notifications" mode) keep off the lock screen every notification that was
   * already there while the phone was in use. So the verse is posted again as soon as the lock screen is up after
   * each lock (checked every [REPOST_POLL_MS] after the screen goes off): new while locked, it is shown.
   */
  const val REPOST_POLL_MS = 200L
  /** A phone set to lock only some time after the screen goes off: no repost then. */
  const val REPOST_GIVE_UP_MS = 5_000L
  /** A screen that comes on this soon after a repost was woken by it (a phone set to light up for notifications). */
  const val WAKE_WINDOW_MS = 400L
  /** Two such wakes in a row (a person turning the screen on that fast once is a coincidence)... */
  const val WAKES_BEFORE_PAUSE = 2
  /** ...stop the reposts for a while, so locking can never turn into a wake-lock-wake loop. */
  const val WAKE_PAUSE_MS = 30 * 60_000L

  fun mayRepost(now: Long, pausedUntil: Long): Boolean = now >= pausedUntil
  fun keepWaitingForLock(now: Long, screenOffAt: Long): Boolean = now - screenOffAt < REPOST_GIVE_UP_MS
  fun wokeByRepost(screenOnAt: Long, lastRepostAt: Long): Boolean =
    lastRepostAt > 0 && screenOnAt >= lastRepostAt && screenOnAt - lastRepostAt <= WAKE_WINDOW_MS
  fun nextWakeCount(woke: Boolean, count: Int): Int = if (woke) count + 1 else 0
  fun shouldPause(wakeCount: Int): Boolean = wakeCount >= WAKES_BEFORE_PAUSE
}
