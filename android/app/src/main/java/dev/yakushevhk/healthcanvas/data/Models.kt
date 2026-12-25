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
    /** Bounded coverage-aware awake-minute aggregate. Null stage durations remain
     * missing rather than zero; invalid/overflowing values are excluded explicitly. */
    val awakeMinutesAggregate: IntAggregate
        get() {
            minutesAwake?.let { explicit ->
                return if (explicit >= 0) IntAggregate(explicit, presentCount = 1) else IntAggregate(null, presentCount = 0, invalidCount = 1)
            }
            val awakeStages = stages.filter { it.type.equals("AWAKE", true) || it.type.equals("OUT_OF_BED", true) }
            if (awakeStages.isEmpty()) return IntAggregate(null, presentCount = 0)
            var total = 0L
            var present = 0
            var missing = 0
            var invalid = 0
            awakeStages.forEach { stage ->
                val minutes = stage.minutes
                when {
                    minutes == null -> missing++
                    minutes < 0 -> invalid++
                    minutes.toLong() > Int.MAX_VALUE - total -> invalid++
                    else -> {
                        total += minutes
                        present++
                    }
                }
            }
            return IntAggregate(
                total = if (present > 0) total.toInt() else null,
                presentCount = present,
                missingCount = missing,
                invalidCount = invalid,
            )
        }

    val awakeMinutesOrStages: Int?
        get() = awakeMinutesAggregate.total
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
    /** Whole non-negative minutes representable in the integer contract. Supplied
     * malformed, negative, sub-minute-precision, or overflowing durations are
     * reported missing; valid timestamps are not used to launder a bad supplied
     * duration back into a plausible value. */
    val durationMinutes: Int?
        get() {
            val duration = activeDuration
            if (duration != null) {
                if (duration.startsWith("PT")) {
                    val parsed = runCatching { java.time.Duration.parse(duration) }.getOrNull() ?: return null
                    if (parsed.isNegative || parsed.nano != 0 || parsed.seconds % 60L != 0L) return null
                    return boundedWholeMinutes(parsed.seconds / 60L)
                }
                val seconds = duration.removeSuffix("s").removeSuffix("S").toLongOrNull() ?: return null
                if (seconds < 0L || seconds % 60L != 0L) return null
                return boundedWholeMinutes(seconds / 60L)
            }
            val start = parseDateTimeMillis(startTime, startUtcOffset)
            val end = parseDateTimeMillis(endTime, endUtcOffset ?: startUtcOffset)
            if (start == null || end == null) return null
            val elapsedMillis = runCatching { Math.subtractExact(end, start) }.getOrNull() ?: return null
            if (elapsedMillis < 0L || elapsedMillis % 60_000L != 0L) return null
            return boundedWholeMinutes(elapsedMillis / 60_000L)
        }

    val caloriesKcal: Double?
        get() = metrics["caloriesKcal"]?.toString()?.toDoubleOrNull()

    val distanceMillimeters: Long?
        get() = metrics["distanceMillimeters"]?.toString()?.toLongOrNull()
}

private fun boundedWholeMinutes(minutes: Long): Int? =
    minutes.takeIf { it in 0L..Int.MAX_VALUE }?.toInt()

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

/** Parses an instant without silently inferring a malformed source zone.
 * Absolute ISO timestamps win. Local date-times use the supplied fallback only
 * when no source offset was provided; a non-null malformed offset returns null. */
fun parseDateTimeMillis(
    value: String?,
    utcOffset: String? = null,
    fallbackZone: ZoneId = ZoneId.systemDefault(),
): Long? {
    if (value.isNullOrBlank()) return null
    runCatching { return java.time.Instant.parse(value).toEpochMilli() }
    runCatching { return OffsetDateTime.parse(value).toInstant().toEpochMilli() }
    val local = runCatching { LocalDateTime.parse(value) }.getOrNull() ?: return null
    val zone = if (utcOffset == null) {
        fallbackZone
    } else {
        parseUtcOffset(utcOffset) ?: return null
    }
    return runCatching { local.atZone(zone).toInstant().toEpochMilli() }.getOrNull()
}

enum class RangeDays(val days: Int) { DAY(1), WEEK(7), MONTH(30) }
enum class ThemeMode { SYSTEM, LIGHT, DARK }
enum class LocaleOption { SYSTEM, EN, RU }
enum class UnitSystem { METRIC, IMPERIAL }
enum class FixtureMode { NORMAL, PARTIAL, EMPTY, ZERO, SPARSE, OFFSET, EDGE_SLEEP, OVERLAP, ERROR }
enum class AppTab { TODAY, FITNESS, SLEEP, HEALTH, SETTINGS }
enum class VitalMetric { RESTING_HR, HRV, SPO2, WEIGHT }
