package dev.yakushevhk.healthcanvas.data

import java.time.LocalDateTime
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.ZoneOffset
import kotlinx.serialization.Serializable

@Serializable
data class DemoFixture(
    val schemaVersion: Int,
    val synthetic: Boolean,
    val generatedFrom: String,
    val baseDate: String,
    val source: SourceInfo,
    val days: List<DemoDay>,
)

@Serializable
data class SourceInfo(
    val label: String,
    val pairedDevice: String? = null,
    val lastSyncTime: String? = null,
    val attributionNotice: String,
)

@Serializable
data class DemoDay(
    val date: String,
    val steps: Int? = null,
    val distanceMillimeters: Long? = null,
    val activeCaloriesKcal: Int? = null,
    val totalCaloriesKcal: Int? = null,
    val heartRateAverageBpm: Int? = null,
    val heartRateMinBpm: Int? = null,
    val heartRateMaxBpm: Int? = null,
    val restingHeartRateBpm: Int? = null,
    val hrvRmssdMs: Int? = null,
    val oxygenSaturationPercent: Double? = null,
    val respiratoryRateBreathsPerMinute: Double? = null,
    val weightKilograms: Double? = null,
    val sleep: SleepSession? = null,
    val exercise: List<ExerciseSession> = emptyList(),
    @kotlinx.serialization.Transient
    val presence: DayPresence = DayPresence.PRESENT,
)

@Serializable
data class SleepSession(
    val startTime: String? = null,
    val endTime: String? = null,
    val startUtcOffset: String? = null,
    val endUtcOffset: String? = null,
    val minutesAsleep: Int? = null,
    val minutesAwake: Int? = null,
    val minutesInSleepPeriod: Int? = null,
    val stages: List<SleepStage> = emptyList(),
) {
    val awakeMinutesOrStages: Int?
        get() = minutesAwake ?: stages
            .filter { it.type.equals("AWAKE", true) || it.type.equals("OUT_OF_BED", true) }
            .sumOf { it.minutes ?: 0 }
            .takeIf { it > 0 || stages.any { stage -> stage.type.equals("AWAKE", true) } }
}

@Serializable
data class SleepStage(
    val type: String,
    val startTime: String? = null,
    val endTime: String? = null,
    val minutes: Int? = null,
)

@Serializable
data class ExerciseSession(
    val date: String? = null,
    val type: String? = null,
    val name: String? = null,
    val startTime: String? = null,
    val endTime: String? = null,
    val startUtcOffset: String? = null,
    val endUtcOffset: String? = null,
    val activeDuration: String? = null,
    val metrics: Map<String, kotlinx.serialization.json.JsonElement> = emptyMap(),
) {
    val durationMinutes: Int?
        get() {
            val duration = activeDuration
            if (duration != null) {
                if (duration.startsWith("PT")) {
                    runCatching { java.time.Duration.parse(duration).toMinutes().toInt() }.getOrNull()?.takeIf { it >= 0 }?.let { return it }
                }
                duration.removeSuffix("s").removeSuffix("S").toLongOrNull()?.takeIf { it >= 0L }?.let { return (it / 60).toInt() }
            }
            val start = parseDateTimeMillis(startTime, startUtcOffset)
            val end = parseDateTimeMillis(endTime, endUtcOffset ?: startUtcOffset)
            return if (start != null && end != null && end >= start) ((end - start) / 60000L).toInt() else null
        }

    val caloriesKcal: Double?
        get() = metrics["caloriesKcal"]?.toString()?.toDoubleOrNull()

    val distanceMillimeters: Long?
        get() = metrics["distanceMillimeters"]?.toString()?.toLongOrNull()
}

fun parseInstantMillis(value: String): Long? = runCatching {
    java.time.Instant.parse(value).toEpochMilli()
}.getOrNull()

/** Parses the compact Google-style UTC offset used by the summary contract,
 * for example `0s`, `-18000s`, plus conventional ISO offsets. Invalid or
 * out-of-range offsets return null rather than being guessed. */
fun parseUtcOffset(value: String?): ZoneOffset? {
    if (value.isNullOrBlank()) return null
    val seconds = Regex("^([+-]?\\d+)s$").matchEntire(value.trim())?.groupValues?.get(1)?.toLongOrNull()
    if (seconds != null) {
        return if (seconds in Int.MIN_VALUE..Int.MAX_VALUE) {
            runCatching { ZoneOffset.ofTotalSeconds(seconds.toInt()) }.getOrNull()
        } else {
            null
        }
    }
    return runCatching { ZoneOffset.of(value.trim()) }.getOrNull()
}

/** Parses an instant without silently applying a device zone. Absolute ISO
 * timestamps win; local date-times require a valid source offset, otherwise the
 * caller may explicitly use the supplied fallback zone. */
fun parseDateTimeMillis(
    value: String?,
    utcOffset: String? = null,
    fallbackZone: ZoneId = ZoneId.systemDefault(),
): Long? {
    if (value.isNullOrBlank()) return null
    runCatching { return java.time.Instant.parse(value).toEpochMilli() }
    runCatching { return OffsetDateTime.parse(value).toInstant().toEpochMilli() }
    val local = runCatching { LocalDateTime.parse(value) }.getOrNull() ?: return null
    val zone = parseUtcOffset(utcOffset) ?: fallbackZone
    return runCatching { local.atZone(zone).toInstant().toEpochMilli() }.getOrNull()
}

enum class RangeDays(val days: Int) { DAY(1), WEEK(7), MONTH(30) }
enum class ThemeMode { SYSTEM, LIGHT, DARK }
enum class LocaleOption { SYSTEM, EN, RU }
enum class UnitSystem { METRIC, IMPERIAL }
enum class FixtureMode { NORMAL, EMPTY, ZERO, ERROR }
enum class AppTab { TODAY, FITNESS, SLEEP, HEALTH, SETTINGS }
enum class VitalMetric { RESTING_HR, HRV, SPO2, WEIGHT }
