package com.azam.blocker

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.text.ParsePosition
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

data class BlockerScheduleEntry(
  val id: String,
  val date: String,
  val prayer: String,
  val time: String,
)

data class BlockerConfig(
  val enabled: Boolean,
  val adhanSound: Boolean,
  val backendUrl: String,
  val timezone: String,
  val latitude: Double?,
  val longitude: Double?,
  val blockedPackages: Set<String>,
  val blockedPrayers: Set<String>,
  val reminderMinutes: Long,
  val schedule: List<BlockerScheduleEntry>,
  val completedCheckins: Set<String>,
  val calcMethod: Int? = null,
  val asrSchool: Int = 0,
  val prayerOffsets: Map<String, Int> = emptyMap(),
  /** Prayers whose adhan plays at the exact time, with or without the blocker (the user's prayer notifications). */
  val adhanPrayers: Set<String> = emptySet(),
  /** Minutes before the adhan for the reminder card (0: none), and the prayers it is for (the user's prayer notifications). */
  val soonMinutes: Long = 0L,
  val soonPrayers: Set<String> = emptySet(),
)

internal object BlockerScheduleResolver {
  /** Next native wake-up, including completed windows which supersede older prayers. */
  fun nextBoundaryMillis(config: BlockerConfig, nowMillis: Long): Long? {
    if (!config.enabled || config.blockedPackages.isEmpty() || config.blockedPrayers.isEmpty()) return null
    val zone = BlockerStore.timeZone(config.timezone)
    val calendar = Calendar.getInstance(zone).apply { timeInMillis = nowMillis }
    val format = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { timeZone = zone }
    val firstDate = format.format(calendar.time)
    calendar.add(Calendar.DAY_OF_YEAR, BlockerStore.SCHEDULE_WINDOW_DAYS - 1)
    val lastDate = format.format(calendar.time)
    // Each window opens at its reminder and closes [WINDOW_MINUTES] after the prayer time: both are wake-ups.
    return config.schedule.asSequence()
      .filter { it.date in firstDate..lastDate && config.blockedPrayers.contains(it.prayer) }
      .flatMap { entry -> sequenceOf(BlockerStore.parseStartMillis(entry, zone, config.reminderMinutes), windowEnd(entry, zone)) }
      .filterNotNull()
      .filter { it > nowMillis }
      .minOrNull()
  }

  /** The pause lasts from the reminder until this long after the prayer time, or until the check-in. Someone who
   * slept through a prayer is not met by a pause screen hours later. */
  const val WINDOW_MINUTES = 45L

  fun windowEnd(entry: BlockerScheduleEntry, zone: TimeZone): Long? =
    BlockerStore.parseStartMillis(entry, zone, 0L)?.plus(WINDOW_MINUTES * 60_000L)

  fun activeEntry(config: BlockerConfig, nowMillis: Long): BlockerScheduleEntry? {
    if (!config.enabled || config.blockedPackages.isEmpty() || config.blockedPrayers.isEmpty()) return null
    val zone = BlockerStore.timeZone(config.timezone)
    val latestStartedEntry = config.schedule.mapNotNull { entry ->
      if (!config.blockedPrayers.contains(entry.prayer)) return@mapNotNull null
      val start = BlockerStore.parseStartMillis(entry, zone, config.reminderMinutes) ?: return@mapNotNull null
      if (nowMillis >= start) start to entry else null
    }.maxByOrNull { it.first }?.second

    // Resolve the newest prayer window before checking completion. Filtering
    // completed entries first resurrects an older missed prayer immediately
    // after the user checks in for the current one.
    return latestStartedEntry
      ?.takeUnless { config.completedCheckins.contains(it.id) }
      ?.takeIf { entry -> windowEnd(entry, zone)?.let { nowMillis < it } == true }
  }

}

object BlockerStore {
  const val SCHEDULE_WINDOW_DAYS = 14
  private const val PREFS = "azam_blocker"
  private const val CONFIG = "config"
  private const val LAST_ADHAN_ENTRY_ID = "lastAdhanEntryId"
  private const val ADHAN_VOLUME = "adhanVolume"
  const val MIN_ADHAN_VOLUME = 0.1f
  private const val ACTIVE_ADHAN_ENTRY_ID = "activeAdhanEntryId"
  private const val PENDING_CHECKIN_ID = "pendingCheckinId"
  private const val PENDING_CHECKIN_TOKEN = "pendingCheckinToken"
  private const val PENDING_CHECKIN_AT = "pendingCheckinAt"
  private const val CHECKIN_TOKEN_TTL_MS = 120_000L
  private val ALL_PRAYERS = setOf("Subuh", "Zuhur", "Asar", "Magrib", "Isya")

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  @Synchronized
  fun save(context: Context, values: Map<String, Any?>) {
    val json = JSONObject()
    values.forEach { (key, value) -> json.put(key, JSONObject.wrap(value)) }
    val previous = raw(context)
    listOf(LAST_ADHAN_ENTRY_ID, ACTIVE_ADHAN_ENTRY_ID).forEach { key ->
      if (!json.has(key) && previous.has(key)) json.put(key, previous.optString(key, ""))
    }
    if (json.optJSONArray("schedule")?.length() == 0) {
      raw(context).optJSONArray("schedule")?.let { json.put("schedule", it) }
    }
    val hasSchedule = (json.optJSONArray("schedule")?.length() ?: 0) > 0
    val hasBlockedPackages = (json.optJSONArray("blockedPackages")?.length() ?: 0) > 0
    val hasBlockedPrayers = (json.optJSONArray("blockedPrayers")?.length() ?: 0) > 0
    if (!hasSchedule || !hasBlockedPackages || !hasBlockedPrayers) {
      json.put("enabled", false)
    }
    prefs(context).edit().putString(CONFIG, json.toString()).apply()
  }

  fun clear(context: Context) {
    prefs(context).edit().clear().apply()
  }

  fun raw(context: Context): JSONObject {
    val value = prefs(context).getString(CONFIG, null) ?: return JSONObject()
    return try { JSONObject(value) } catch (_: Exception) { JSONObject() }
  }

  fun isEnabled(context: Context) = parse(context).enabled

  fun parse(context: Context): BlockerConfig {
    val json = raw(context)
    return BlockerConfig(
      enabled = json.optBoolean("enabled", false),
      adhanSound = json.optBoolean("adhanSound", true),
      backendUrl = json.optString("backendUrl", "").trimEnd('/'),
      timezone = json.optString("timezone", "Asia/Jakarta"),
      latitude = if (json.has("latitude") && !json.isNull("latitude")) json.optDouble("latitude") else null,
      longitude = if (json.has("longitude") && !json.isNull("longitude")) json.optDouble("longitude") else null,
      blockedPackages = json.optStringSet("blockedPackages"),
      blockedPrayers = json.optStringSet("blockedPrayers"),
      reminderMinutes = json.optLong("reminderMinutes", 5L).coerceIn(0L, 180L),
      schedule = json.optSchedule(),
      completedCheckins = json.optStringSet("completedCheckins"),
      calcMethod = if (json.has("calcMethod") && !json.isNull("calcMethod")) json.optInt("calcMethod", 20).coerceIn(0, 23) else null,
      asrSchool = if (json.optInt("asrSchool", 0) == 1) 1 else 0,
      prayerOffsets = json.optJSONObject("prayerOffsets")?.let { o ->
        o.keys().asSequence().associateWith { k -> o.optInt(k, 0).coerceIn(-30, 30) }.filterValues { it != 0 }
      } ?: emptyMap(),
      // Configs saved before this field existed: "Suara azan" on means the adhan at all five prayers.
      adhanPrayers = if (json.has("adhanPrayers")) json.optStringSet("adhanPrayers")
        else if (json.optBoolean("adhanSound", true)) ALL_PRAYERS else emptySet(),
      soonMinutes = json.optLong("soonMinutes", 0L).coerceIn(0L, 120L),
      soonPrayers = json.optStringSet("soonPrayers"),
    )
  }

  @Synchronized
  fun updateSchedule(context: Context, entries: List<BlockerScheduleEntry>) {
    val json = raw(context)
    json.put("schedule", entries.toJson())
    prefs(context).edit().putString(CONFIG, json.toString()).apply()
  }

  fun setCompleted(context: Context, checkinId: String, completed: Boolean) {
    val json = raw(context)
    val completedIds = json.optStringSet("completedCheckins").toMutableSet()
    if (completed) completedIds.add(checkinId) else completedIds.remove(checkinId)
    json.put("completedCheckins", JSONArray(completedIds.toList()))
    prefs(context).edit().putString(CONFIG, json.toString()).apply()
  }

  @Synchronized
  fun issueCheckinToken(context: Context, entryId: String): String? {
    val config = parse(context)
    if (!config.enabled || config.completedCheckins.contains(entryId)) return null
    if (BlockerScheduleResolver.activeEntry(config, System.currentTimeMillis())?.id != entryId) return null

    val token = UUID.randomUUID().toString().replace("-", "") + UUID.randomUUID().toString().replace("-", "")
    val saved = prefs(context).edit()
      .putString(PENDING_CHECKIN_ID, entryId)
      .putString(PENDING_CHECKIN_TOKEN, token)
      .putLong(PENDING_CHECKIN_AT, System.currentTimeMillis())
      .commit()
    return token.takeIf { saved }
  }

  @Synchronized
  fun consumeCheckinToken(context: Context, entryId: String, token: String): Boolean {
    val preferences = prefs(context)
    val storedId = preferences.getString(PENDING_CHECKIN_ID, null)
    val storedToken = preferences.getString(PENDING_CHECKIN_TOKEN, null)
    val issuedAt = preferences.getLong(PENDING_CHECKIN_AT, 0L)
    if (storedId != entryId || storedToken.isNullOrBlank() || storedToken != token) return false

    // A matching token is one-use even if it expired or its schedule was
    // disabled while Azam was opening.
    preferences.edit()
      .remove(PENDING_CHECKIN_ID)
      .remove(PENDING_CHECKIN_TOKEN)
      .remove(PENDING_CHECKIN_AT)
      .commit()

    val age = System.currentTimeMillis() - issuedAt
    if (age !in 0..CHECKIN_TOKEN_TTL_MS) return false
    val config = parse(context)
    return config.enabled && !config.completedCheckins.contains(entryId) &&
      BlockerScheduleResolver.activeEntry(config, System.currentTimeMillis())?.id == entryId
  }

  @Synchronized
  fun revokeCheckinToken(context: Context, token: String) {
    val preferences = prefs(context)
    if (preferences.getString(PENDING_CHECKIN_TOKEN, null) != token) return
    preferences.edit()
      .remove(PENDING_CHECKIN_ID)
      .remove(PENDING_CHECKIN_TOKEN)
      .remove(PENDING_CHECKIN_AT)
      .commit()
  }

  fun findScheduleEntry(context: Context, entryId: String): BlockerScheduleEntry? =
    parse(context).schedule.firstOrNull { it.id == entryId }

  fun hasAdhanPlayed(context: Context, entryId: String): Boolean =
    raw(context).optString(LAST_ADHAN_ENTRY_ID, "") == entryId

  /** The adhan's own loudness, 0.1–1 (Settings, and the prayer-time sheet while it sounds). Not in the config: JS rewrites that. */
  fun adhanVolume(context: Context): Float = prefs(context).getFloat(ADHAN_VOLUME, 1f).coerceIn(MIN_ADHAN_VOLUME, 1f)

  fun setAdhanVolume(context: Context, level: Float) {
    prefs(context).edit().putFloat(ADHAN_VOLUME, level.coerceIn(MIN_ADHAN_VOLUME, 1f)).apply()
  }

  fun lastAdhanEntryId(context: Context): String =
    raw(context).optString(LAST_ADHAN_ENTRY_ID, "")

  fun activeAdhanEntryId(context: Context): String =
    raw(context).optString(ACTIVE_ADHAN_ENTRY_ID, "")

  fun markAdhanStarted(context: Context, entryId: String) {
    val json = raw(context)
    json.put(LAST_ADHAN_ENTRY_ID, entryId)
    json.put(ACTIVE_ADHAN_ENTRY_ID, entryId)
    prefs(context).edit().putString(CONFIG, json.toString()).apply()
  }

  fun markAdhanFinished(context: Context, entryId: String) {
    val json = raw(context)
    if (json.optString(ACTIVE_ADHAN_ENTRY_ID, "") == entryId) {
      json.put(ACTIVE_ADHAN_ENTRY_ID, "")
      prefs(context).edit().putString(CONFIG, json.toString()).apply()
    }
  }

  fun activeEntry(context: Context, nowMillis: Long = System.currentTimeMillis()): BlockerScheduleEntry? {
    return BlockerScheduleResolver.activeEntry(parse(context), nowMillis)
  }

  fun prayerMillis(context: Context, entry: BlockerScheduleEntry): Long? {
    val config = parse(context)
    return parseTimeMillis(entry, timeZone(config.timezone), 0L)
  }

  internal fun timeZone(value: String): TimeZone {
    val zone = value.trim()
    return if (zone in TimeZone.getAvailableIDs()) TimeZone.getTimeZone(zone) else TimeZone.getTimeZone("Asia/Jakarta")
  }

  internal fun parseStartMillis(entry: BlockerScheduleEntry, zone: TimeZone, reminderMinutes: Long): Long? =
    parseTimeMillis(entry, zone, reminderMinutes)

  private fun parseTimeMillis(entry: BlockerScheduleEntry, zone: TimeZone, offsetMinutes: Long): Long? {
    val format = SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US).apply {
      timeZone = zone
      isLenient = false
    }
    val position = ParsePosition(0)
    val parsed = format.parse("${entry.date} ${entry.time}", position) ?: return null
    if (position.index != "${entry.date} ${entry.time}".length) return null
    return parsed.time - offsetMinutes * 60_000L
  }

  private fun JSONObject.optStringSet(key: String): Set<String> {
    val array = optJSONArray(key) ?: return emptySet()
    return buildSet {
      for (index in 0 until array.length()) {
        val value = array.optString(index).trim()
        if (value.isNotEmpty()) add(value)
      }
    }
  }

  private fun JSONObject.optSchedule(): List<BlockerScheduleEntry> {
    val array = optJSONArray("schedule") ?: return emptyList()
    return buildList {
      for (index in 0 until array.length()) {
        val item = array.optJSONObject(index) ?: continue
        val date = item.optString("date").trim()
        val prayer = item.optString("prayer").trim()
        val time = item.optString("time").trim()
        if (date.isNotEmpty() && prayer.isNotEmpty() && time.isNotEmpty()) {
          add(BlockerScheduleEntry(item.optString("id", "$date:$prayer"), date, prayer, time))
        }
      }
    }
  }

  private fun List<BlockerScheduleEntry>.toJson() = JSONArray().also { array ->
    forEach { entry ->
      array.put(JSONObject().apply {
        put("id", entry.id); put("date", entry.date); put("prayer", entry.prayer); put("time", entry.time)
      })
    }
  }
}

/** Overlay copy sent from JS in the user's language (falls back to Indonesian). */
internal object OverlayText {
  fun get(context: Context, key: String, fallback: String, vars: Map<String, String> = emptyMap()): String {
    val texts = BlockerStore.raw(context).optJSONObject("overlayText")
    var value = texts?.optString(key, "")?.takeIf { it.isNotBlank() } ?: fallback
    vars.forEach { (name, replacement) -> value = value.replace("{$name}", replacement) }
    return value
  }
}

/**
 * Pause ("jeda"): a small daily allowance (3 by default) to open a blocked app for a few minutes during a prayer
 * window. Stored apart from the config, which JS rewrites on every configure.
 */
internal object EmergencyStore {
  private const val PREFS = "azam-emergency"

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  private fun today(context: Context): String {
    val zone = BlockerStore.timeZone(BlockerStore.parse(context).timezone)
    return SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { timeZone = zone }.format(java.util.Date())
  }

  fun allowance(context: Context): Int = BlockerStore.raw(context).optInt("emergencySkipsPerDay", 3).coerceIn(0, 5)

  fun minutes(context: Context): Int = BlockerStore.raw(context).optInt("emergencyMinutes", 5).coerceIn(1, 15)

  fun used(context: Context): Int {
    val stored = prefs(context)
    return if (stored.getString("day", "") == today(context)) stored.getInt("used", 0) else 0
  }

  fun remaining(context: Context): Int = (allowance(context) - used(context)).coerceAtLeast(0)

  @Synchronized
  fun use(context: Context, entryId: String): Long? {
    if (remaining(context) <= 0) return null
    val until = System.currentTimeMillis() + minutes(context) * 60_000L
    prefs(context).edit()
      .putString("day", today(context))
      .putInt("used", used(context) + 1)
      .putLong("until", until)
      .putString("entry", entryId)
      .apply()
    return until
  }

  /** Active skip for this prayer window (a new prayer window ends it). */
  fun skippingUntil(context: Context, entryId: String): Long? {
    val stored = prefs(context)
    val until = stored.getLong("until", 0L)
    return if (stored.getString("entry", "") == entryId && until > System.currentTimeMillis()) until else null
  }
}

/** A phone call or a VoIP/video call (WhatsApp, Meet, Zoom...) is in progress, or a call is ringing. No permission needed:
 * the audio mode is public. Blocking and time limits stand aside then; meetings and emergencies come first. */
internal object CallState {
  fun inCall(context: Context): Boolean {
    val audio = context.getSystemService(Context.AUDIO_SERVICE) as? android.media.AudioManager ?: return false
    return when (audio.mode) {
      android.media.AudioManager.MODE_IN_CALL, android.media.AudioManager.MODE_IN_COMMUNICATION, android.media.AudioManager.MODE_RINGTONE -> true
      else -> false
    }
  }
}

internal data class AyatCard(val arabic: String, val translation: String, val reference: String)

/** Verses for the pre-adhan card, sent from JS in the user's language. */
internal object AyatCards {
  /** Same pick as JS `ayatFor(seed)`: 31-hash over UTF-16 units, unsigned 32-bit. */
  fun pick(context: Context, seed: String): AyatCard? {
    val array = BlockerStore.raw(context).optJSONArray("ayatCards") ?: return null
    if (array.length() == 0) return null
    var hash = 0L
    for (ch in seed) hash = (hash * 31 + ch.code) and 0xFFFFFFFFL
    val item = array.optJSONObject((hash % array.length()).toInt()) ?: return null
    val arabic = item.optString("ar").trim()
    if (arabic.isEmpty()) return null
    return AyatCard(arabic, item.optString("tr").trim(), item.optString("ref").trim())
  }
}
