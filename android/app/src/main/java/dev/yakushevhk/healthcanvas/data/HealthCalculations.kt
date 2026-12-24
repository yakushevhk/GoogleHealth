package dev.yakushevhk.healthcanvas.data

import java.time.LocalDate

data class SeriesPoint(val date: String, val value: Double?)

fun selectedDay(fixture: DemoFixture, date: String): DemoDay? = fixture.days.firstOrNull { it.date == date }

fun rangeDays(fixture: DemoFixture, endDate: String, range: RangeDays): List<DemoDay> {
    val end = LocalDate.parse(endDate)
    val start = end.minusDays((range.days - 1).toLong())
    return fixture.days.filter {
        val day = LocalDate.parse(it.date)
        !day.isBefore(start) && !day.isAfter(end)
    }.sortedBy { it.date }
}

fun stepsSeries(days: List<DemoDay>): List<SeriesPoint> = days.map { SeriesPoint(it.date, it.steps?.toDouble()) }

fun sleepDurationSeries(days: List<DemoDay>): List<SeriesPoint> = days.map {
    SeriesPoint(it.date, it.sleep?.minutesAsleep?.toDouble())
}

fun vitalSeries(days: List<DemoDay>, metric: VitalMetric): List<SeriesPoint> = days.map {
    val value = when (metric) {
        VitalMetric.RESTING_HR -> it.restingHeartRateBpm?.toDouble()
        VitalMetric.HRV -> it.hrvRmssdMs?.toDouble()
        VitalMetric.SPO2 -> it.oxygenSaturationPercent
        VitalMetric.WEIGHT -> it.weightKilograms
    }
    SeriesPoint(it.date, value)
}

fun missingCount(points: List<SeriesPoint>): Int = points.count { it.value == null }

fun exercisesInRange(days: List<DemoDay>): List<ExerciseSession> =
    days.flatMap { it.exercise }.sortedByDescending { it.startTime ?: "" }

fun sleepSessionsInRange(days: List<DemoDay>): List<SleepSession> =
    days.mapNotNull { it.sleep }.sortedBy { it.endTime ?: "" }

fun totalExerciseMinutes(sessions: List<ExerciseSession>): Int =
    sessions.sumOf { it.durationMinutes ?: 0 }

fun hasExerciseDistance(sessions: List<ExerciseSession>): Boolean = sessions.any { it.distanceMillimeters != null }

fun totalExerciseDistanceMillimeters(sessions: List<ExerciseSession>): Long =
    sessions.sumOf { it.distanceMillimeters ?: 0L }

fun hasExerciseCalories(sessions: List<ExerciseSession>): Boolean = sessions.any { it.caloriesKcal != null }

fun totalExerciseCalories(sessions: List<ExerciseSession>): Double =
    sessions.sumOf { it.caloriesKcal ?: 0.0 }

fun zeroPreserved(value: Int?): Boolean = value == 0
