package dev.yakushevhk.healthcanvas.data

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
                    runCatching { java.time.Duration.parse(duration).toMinutes().toInt() }.getOrNull()?.let { return it }
                }
                duration.removeSuffix("s").removeSuffix("S").toLongOrNull()?.let { return (it / 60).toInt() }
            }
            val start = startTime?.let(::parseInstantMillis)
            val end = endTime?.let(::parseInstantMillis)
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

enum class RangeDays(val days: Int) { DAY(1), WEEK(7), MONTH(30) }
enum class ThemeMode { SYSTEM, LIGHT, DARK }
enum class LocaleOption { SYSTEM, EN, RU }
enum class UnitSystem { METRIC, IMPERIAL }
enum class FixtureMode { NORMAL, EMPTY, ZERO, ERROR }
enum class AppTab { TODAY, FITNESS, SLEEP, HEALTH, SETTINGS }
enum class VitalMetric { RESTING_HR, HRV, SPO2, WEIGHT }
