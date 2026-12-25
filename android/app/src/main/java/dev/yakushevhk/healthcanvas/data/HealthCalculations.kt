package dev.yakushevhk.healthcanvas.data

import java.time.LocalDate

enum class DayPresence { PRESENT, MISSING_DAY, OUTSIDE_COVERAGE }

data class SeriesPoint(
    val date: String,
    val value: Double?,
    val presence: DayPresence = DayPresence.PRESENT,
)

data class IntAggregate(
    val total: Int?,
    val presentCount: Int,
    val missingCount: Int = 0,
    val invalidCount: Int = 0,
) {
    val partial: Boolean get() = presentCount > 0 && (missingCount + invalidCount) > 0
}

data class LongAggregate(val total: Long?, val presentCount: Int, val missingCount: Int, val invalidCount: Int = 0) {
    val partial: Boolean get() = presentCount > 0 && (missingCount + invalidCount) > 0
}

data class DoubleAggregate(val total: Double?, val presentCount: Int, val missingCount: Int, val invalidCount: Int = 0) {
    val partial: Boolean get() = presentCount > 0 && (missingCount + invalidCount) > 0
}

enum class ComparisonMetric { STEPS, SLEEP_DURATION, RESTING_HR }

data class RangeComparison(
    val windowDays: Int,
    val average: Double?,
    val measuredCount: Int,
    val missingValueCount: Int,
    val missingDayCount: Int,
    val outsideCoverageCount: Int,
    val invalidCount: Int,
    val totalDayCount: Int,
)

fun selectedDay(fixture: DemoFixture, date: String): DemoDay? = fixture.days.firstOrNull { it.date == date }

fun fixtureStartDate(fixture: DemoFixture): String? = fixture.days.mapNotNull { parseCivilDateOrNull(it.date) }.minOrNull()?.toString()

fun fixtureEndDate(fixture: DemoFixture): String? = fixture.days.mapNotNull { parseCivilDateOrNull(it.date) }.maxOrNull()?.toString()

fun parseCivilDateOrNull(date: String): LocalDate? = runCatching { LocalDate.parse(date) }.getOrNull()

fun isDateWithinFixtureBounds(fixture: DemoFixture?, date: String): Boolean {
    if (fixture == null) return false
    val parsed = parseCivilDateOrNull(date) ?: return false
    val start = fixtureStartDate(fixture)?.let { parseCivilDateOrNull(it) } ?: return false
    val end = fixtureEndDate(fixture)?.let { parseCivilDateOrNull(it) } ?: return false
    return !parsed.isBefore(start) && !parsed.isAfter(end)
}

fun shiftedDateWithinFixture(fixture: DemoFixture?, currentDate: String, days: Long): String? {
    if (fixture == null) return null
    val target = parseCivilDateOrNull(currentDate)?.plusDays(days) ?: return null
    return target.toString().takeIf { isDateWithinFixtureBounds(fixture, it) }
}

/**
 * Returns the full inclusive civil calendar axis. Days absent from the fixture
 * remain explicit placeholders instead of being compressed away or converted to zero.
 */
fun rangeDays(fixture: DemoFixture, endDate: String, range: RangeDays): List<DemoDay> =
    inclusiveCalendarDays(fixture, endDate, range.days)

fun inclusiveCalendarDays(fixture: DemoFixture, endDate: String, dayCount: Int): List<DemoDay> {
    if (dayCount <= 0) return emptyList()
    val end = parseCivilDateOrNull(endDate) ?: return emptyList()
    val rangeStart = end.minusDays((dayCount - 1).toLong())
    val coverageStart = fixtureStartDate(fixture)?.let { parseCivilDateOrNull(it) }
    val coverageEnd = fixtureEndDate(fixture)?.let { parseCivilDateOrNull(it) }
    val byDate = fixture.days.mapNotNull { day ->
        parseCivilDateOrNull(day.date)?.let { it.toString() to day }
    }.toMap()
    return generateSequence(rangeStart) { it.plusDays(1) }
        .takeWhile { !it.isAfter(end) }
        .map { date ->
            val key = date.toString()
            byDate[key] ?: DemoDay(
                date = key,
                presence = when {
                    coverageStart == null || coverageEnd == null || date.isBefore(coverageStart) || date.isAfter(coverageEnd) -> DayPresence.OUTSIDE_COVERAGE
                    else -> DayPresence.MISSING_DAY
                },
            )
        }
        .toList()
}

/** Bounded average-per-measured-day comparisons ending at the selected civil date.
 * Missing placeholders, absent values, outside coverage, invalid values and real
 * zero measurements remain distinct; no health interpretation is attached. */
fun metricComparisons(
    fixture: DemoFixture,
    endDate: String,
    metric: ComparisonMetric,
    windows: List<Int> = listOf(2, 7, 30),
): List<RangeComparison> = windows.map { window ->
    val days = inclusiveCalendarDays(fixture, endDate, window)
    var sum = 0.0
    var measured = 0
    var missingValues = 0
    var missingDays = 0
    var outside = 0
    var invalid = 0
    days.forEach { day ->
        when (day.presence) {
            DayPresence.OUTSIDE_COVERAGE -> outside++
            DayPresence.MISSING_DAY -> missingDays++
            DayPresence.PRESENT -> {
                val value = when (metric) {
                    ComparisonMetric.STEPS -> day.steps?.toDouble()
                    ComparisonMetric.SLEEP_DURATION -> day.sleep?.minutesAsleep?.toDouble()
                    ComparisonMetric.RESTING_HR -> day.restingHeartRateBpm?.toDouble()
                }
                when {
                    value == null -> missingValues++
                    !value.isFinite() || value < 0.0 || !(sum + value).isFinite() -> invalid++
                    else -> {
                        sum += value
                        measured++
                    }
                }
            }
        }
    }
    RangeComparison(
        windowDays = window,
        average = if (measured > 0) sum / measured else null,
        measuredCount = measured,
        missingValueCount = missingValues,
        missingDayCount = missingDays,
        outsideCoverageCount = outside,
        invalidCount = invalid,
        totalDayCount = days.size,
    )
}

fun stepsSeries(days: List<DemoDay>): List<SeriesPoint> = days.map {
    SeriesPoint(it.date, it.steps?.toDouble(), it.presence)
}

fun sleepDurationSeries(days: List<DemoDay>): List<SeriesPoint> = days.map {
    SeriesPoint(it.date, it.sleep?.minutesAsleep?.toDouble(), it.presence)
}

fun vitalSeries(days: List<DemoDay>, metric: VitalMetric): List<SeriesPoint> = days.map {
    val value = when (metric) {
        VitalMetric.RESTING_HR -> it.restingHeartRateBpm?.toDouble()
        VitalMetric.HRV -> it.hrvRmssdMs?.toDouble()
        VitalMetric.SPO2 -> it.oxygenSaturationPercent
        VitalMetric.WEIGHT -> it.weightKilograms
    }
    SeriesPoint(it.date, value, it.presence)
}

fun missingCount(points: List<SeriesPoint>): Int = points.count { it.value == null }

fun coverageCounts(points: List<SeriesPoint>): Triple<Int, Int, Int> = Triple(
    points.count { it.value != null },
    points.count { it.presence == DayPresence.MISSING_DAY || (it.presence == DayPresence.PRESENT && it.value == null) },
    points.count { it.presence == DayPresence.OUTSIDE_COVERAGE },
)

fun exercisesInRange(days: List<DemoDay>): List<ExerciseSession> =
    days.filter { it.presence == DayPresence.PRESENT }
        .flatMap { it.exercise }
        .map { it to (parseDateTimeMillis(it.startTime, it.startUtcOffset) ?: Long.MIN_VALUE) }
        .sortedByDescending { it.second }
        .map { it.first }

fun sleepSessionsInRange(days: List<DemoDay>): List<SleepSession> =
    days.filter { it.presence == DayPresence.PRESENT }
        .mapNotNull { it.sleep }
        .map { it to (parseDateTimeMillis(it.endTime, it.endUtcOffset ?: it.startUtcOffset) ?: Long.MIN_VALUE) }
        .sortedBy { it.second }
        .map { it.first }

fun exerciseMinutesAggregate(sessions: List<ExerciseSession>): IntAggregate {
    var total = 0L
    var present = 0
    var missing = 0
    var invalid = 0
    sessions.forEach { session ->
        val value = session.durationMinutes
        when {
            value == null && hasInvalidDurationInput(session) -> invalid++
            value == null -> missing++
            value < 0 -> invalid++
            total > Int.MAX_VALUE - value -> invalid++
            else -> {
                total += value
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

private fun hasInvalidDurationInput(session: ExerciseSession): Boolean = when {
    session.durationMinutes != null -> false
    session.activeDuration != null -> true
    session.startTime != null && session.endTime != null -> true
    else -> false
}

fun exerciseDistanceAggregate(sessions: List<ExerciseSession>): LongAggregate {
    var total = 0L
    var present = 0
    var missing = 0
    var invalid = 0
    sessions.forEach { session ->
        val value = session.distanceMillimeters
        when {
            value == null -> missing++
            value < 0L -> invalid++
            total > Long.MAX_VALUE - value -> invalid++
            else -> {
                total += value
                present++
            }
        }
    }
    return LongAggregate(
        total = if (present > 0) total else null,
        presentCount = present,
        missingCount = missing,
        invalidCount = invalid,
    )
}

fun exerciseCaloriesAggregate(sessions: List<ExerciseSession>): DoubleAggregate {
    var total = 0.0
    var present = 0
    var missing = 0
    var invalid = 0
    sessions.forEach { session ->
        val value = session.caloriesKcal
        when {
            value == null -> missing++
            !value.isFinite() || value < 0.0 -> invalid++
            !(total + value).isFinite() -> invalid++
            else -> {
                total += value
                present++
            }
        }
    }
    return DoubleAggregate(
        total = if (present > 0) total else null,
        presentCount = present,
        missingCount = missing,
        invalidCount = invalid,
    )
}

fun zeroPreserved(value: Int?): Boolean = value == 0
