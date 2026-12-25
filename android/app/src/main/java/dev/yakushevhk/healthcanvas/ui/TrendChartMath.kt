package dev.yakushevhk.healthcanvas.ui

import dev.yakushevhk.healthcanvas.data.ExerciseSession
import dev.yakushevhk.healthcanvas.data.SleepSession
import dev.yakushevhk.healthcanvas.data.parseDateTimeMillis
import kotlin.math.abs
import kotlin.math.roundToInt

/** Returns a finite plotting domain without inventing or clamping measured values.
 * The domain is presentation-only padding; exact values remain available outside the chart. */
fun trendValueDomain(values: List<Double>): Pair<Double, Double> {
    val finite = values.filter { it.isFinite() }
    var minValue = finite.minOrNull() ?: 0.0
    var maxValue = finite.maxOrNull() ?: 1.0
    if (minValue == maxValue) {
        if (minValue == 0.0) {
            maxValue = 1.0
        } else {
            val padding = (abs(minValue) * 0.1).coerceAtMost(Double.MAX_VALUE / 4.0)
            minValue = (minValue - padding).coerceAtLeast(0.0)
            maxValue = (maxValue + padding).coerceAtMost(Double.MAX_VALUE)
            if (maxValue <= minValue) {
                minValue = 0.0
                maxValue = finite.maxOrNull() ?: 1.0
            }
        }
    }
    if (!(maxValue > minValue)) {
        minValue = 0.0
        maxValue = 1.0
    }
    return minValue to maxValue
}

fun normalizeTrendValue(value: Double, minValue: Double, maxValue: Double): Float {
    if (!value.isFinite() || !minValue.isFinite() || !maxValue.isFinite() || maxValue <= minValue) return 0f
    val span = maxValue - minValue
    if (!span.isFinite() || span <= 0.0) return if (value >= maxValue) 1f else 0f
    return ((value - minValue) / span).toFloat().coerceIn(0f, 1f)
}

fun nearestSeriesIndex(x: Float, width: Float, leftInset: Float, rightInset: Float, count: Int): Int {
    if (count <= 1) return 0
    val plotWidth = (width - leftInset - rightInset).coerceAtLeast(1f)
    val fraction = ((x - leftInset) / plotWidth).coerceIn(0f, 1f)
    return (fraction * (count - 1)).roundToInt().coerceIn(0, count - 1)
}


const val UNKNOWN_SLEEP_STAGE_TYPE = "UNKNOWN"

fun canonicalSleepStageType(type: String): String = when (type.uppercase()) {
    "AWAKE", "OUT_OF_BED" -> "AWAKE"
    "REM" -> "REM"
    "LIGHT" -> "LIGHT"
    "DEEP" -> "DEEP"
    else -> UNKNOWN_SLEEP_STAGE_TYPE
}

data class HypnogramStageGeometry(
    val index: Int,
    val row: Int,
    val startFraction: Float,
    val widthFraction: Float,
    val type: String,
)

data class HypnogramTimeline(
    val startMs: Long,
    val endMs: Long,
    val segments: List<HypnogramStageGeometry>,
    val timedEntryCount: Int,
    val totalEntryCount: Int,
    val unknownTypeCount: Int,
)

/** Builds presentation fractions from recorded instants only. Valid session bounds
 * are authoritative so missing stage prefixes/suffixes remain visible gaps. Entries
 * with absent, malformed, reversed, zero-length, or wholly outside timings are not
 * drawn and remain available only in the exact table; no width or time is invented. */
fun hypnogramTimeline(session: SleepSession): HypnogramTimeline? {
    val sessionStart = parseDateTimeMillis(session.startTime, session.startUtcOffset)
    val sessionEnd = parseDateTimeMillis(session.endTime, session.endUtcOffset ?: session.startUtcOffset)
    val timed = session.stages.mapIndexedNotNull { index, stage ->
        val start = parseDateTimeMillis(stage.startTime, session.startUtcOffset)
        val end = parseDateTimeMillis(stage.endTime, session.endUtcOffset ?: session.startUtcOffset)
        if (start == null || end == null || end <= start) null else Triple(index, start, end)
    }
    val startMs = if (sessionStart != null && sessionEnd != null && sessionEnd > sessionStart) {
        sessionStart
    } else {
        timed.minOfOrNull { it.second }
    }
    val endMs = if (sessionStart != null && sessionEnd != null && sessionEnd > sessionStart) {
        sessionEnd
    } else {
        timed.maxOfOrNull { it.third }
    }
    if (startMs == null || endMs == null || endMs <= startMs) return null
    val span = (endMs - startMs).toDouble()
    if (!span.isFinite() || span <= 0.0) return null
    val rows = listOf("AWAKE", "REM", "LIGHT", "DEEP", UNKNOWN_SLEEP_STAGE_TYPE)
    val segments = timed.mapNotNull { (index, start, end) ->
        if (end <= startMs || start >= endMs) return@mapNotNull null
        val type = canonicalSleepStageType(session.stages[index].type)
        val clippedStart = maxOf(start, startMs)
        val clippedEnd = minOf(end, endMs)
        HypnogramStageGeometry(
            index = index,
            row = rows.indexOf(type),
            startFraction = ((clippedStart - startMs).toDouble() / span).toFloat().coerceIn(0f, 1f),
            widthFraction = ((clippedEnd - clippedStart).toDouble() / span).toFloat().coerceIn(0f, 1f),
            type = type,
        )
    }
    return HypnogramTimeline(
        startMs = startMs,
        endMs = endMs,
        segments = segments,
        timedEntryCount = timed.size,
        totalEntryCount = session.stages.size,
        unknownTypeCount = session.stages.count { canonicalSleepStageType(it.type) == UNKNOWN_SLEEP_STAGE_TYPE },
    )
}


/** Content-derived keys keep distinct workout rows stable across ordering changes.
 * A duplicate ordinal only separates byte-identical synthetic entries. */
fun stableWorkoutKeys(sessions: List<ExerciseSession>): List<String> {
    val duplicateCounts = mutableMapOf<ExerciseSession, Int>()
    return sessions.map { session ->
        val ordinal = duplicateCounts.getOrDefault(session, 0)
        duplicateCounts[session] = ordinal + 1
        val canonical = buildString {
            fun field(value: String?) {
                append(value?.length ?: -1)
                append(':')
                value?.let(::append)
                append('|')
            }
            field(session.date)
            field(session.startTime)
            field(session.endTime)
            field(session.startUtcOffset)
            field(session.endUtcOffset)
            field(session.type)
            field(session.name)
            field(session.activeDuration)
            field(session.durationMinutes?.toString())
            session.metrics.entries.sortedBy { it.key }.forEach { (key, value) ->
                field(key)
                field(value.toString())
            }
        }
        "workout-$canonical$ordinal"
    }
}
