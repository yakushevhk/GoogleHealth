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

data class LongAggregate(val total: Long?, val presentCount: Int, val missingCount: Int) {
    val partial: Boolean get() = presentCount > 0 && missingCount > 0
}

data class DoubleAggregate(val total: Double?, val presentCount: Int, val missingCount: Int) {
    val partial: Boolean get() = presentCount > 0 && missingCount > 0
}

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
fun rangeDays(fixture: DemoFixture, endDate: String, range: RangeDays): List<DemoDay> {
    val end = parseCivilDateOrNull(endDate) ?: return emptyList()
    val rangeStart = end.minusDays((range.days - 1).toLong())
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
    days.filter { it.presence == DayPresence.PRESENT }.flatMap { it.exercise }.sortedByDescending { it.startTime ?: "" }

fun sleepSessionsInRange(days: List<DemoDay>): List<SleepSession> =
    days.filter { it.presence == DayPresence.PRESENT }.mapNotNull { it.sleep }.sortedBy { it.endTime ?: "" }

fun exerciseMinutesAggregate(sessions: List<ExerciseSession>): IntAggregate {
    val values = sessions.map { it.durationMinutes }
    val present = values.filterNotNull()
    return IntAggregate(
        total = present.takeIf { it.isNotEmpty() }?.sum(),
        presentCount = present.size,
        missingCount = values.count { it == null },
    )
}

fun exerciseDistanceAggregate(sessions: List<ExerciseSession>): LongAggregate {
    val values = sessions.map { it.distanceMillimeters }
    val present = values.filterNotNull()
    return LongAggregate(
        total = present.takeIf { it.isNotEmpty() }?.sum(),
        presentCount = present.size,
        missingCount = values.count { it == null },
    )
}

fun exerciseCaloriesAggregate(sessions: List<ExerciseSession>): DoubleAggregate {
    val values = sessions.map { it.caloriesKcal }
    val present = values.filterNotNull()
    return DoubleAggregate(
        total = present.takeIf { it.isNotEmpty() }?.sum(),
        presentCount = present.size,
        missingCount = values.count { it == null },
    )
}

fun zeroPreserved(value: Int?): Boolean = value == 0
