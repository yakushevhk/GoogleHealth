package dev.yakushevhk.healthcanvas

import dev.yakushevhk.healthcanvas.data.DayPresence
import dev.yakushevhk.healthcanvas.data.ExerciseSession
import dev.yakushevhk.healthcanvas.data.FixtureCodec
import dev.yakushevhk.healthcanvas.data.RangeDays
import dev.yakushevhk.healthcanvas.data.VitalMetric
import dev.yakushevhk.healthcanvas.data.FixtureMode
import dev.yakushevhk.healthcanvas.data.exerciseMinutesAggregate
import dev.yakushevhk.healthcanvas.data.exercisesInRange
import dev.yakushevhk.healthcanvas.data.isDateWithinFixtureBounds
import dev.yakushevhk.healthcanvas.data.missingCount
import dev.yakushevhk.healthcanvas.data.parseDateTimeMillis
import dev.yakushevhk.healthcanvas.data.parseInstantMillis
import dev.yakushevhk.healthcanvas.data.parseUtcOffset
import dev.yakushevhk.healthcanvas.data.rangeDays
import dev.yakushevhk.healthcanvas.data.shiftedDateWithinFixture
import dev.yakushevhk.healthcanvas.data.sleepDurationSeries
import dev.yakushevhk.healthcanvas.data.stepsSeries
import dev.yakushevhk.healthcanvas.data.vitalSeries
import dev.yakushevhk.healthcanvas.ui.timeText
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.Locale
import java.util.TimeZone

class ModelsAndCalculationsTest {
    private fun fixture() = FixtureCodec.parse(File("src/main/assets/synthetic-demo.json").readText())

    @Test
    fun fixtureContractIsDeterministicAndSynthetic() {
        val fixture = fixture()
        assertEquals(1, fixture.schemaVersion)
        assertTrue(fixture.synthetic)
        assertEquals(30, fixture.days.size)
        assertEquals(fixture.days.map { it.date }, fixture.days.map { it.date }.sorted())
        assertEquals("2026-01-02", fixture.days.last().date)
        assertEquals(10_000, fixture.days.last().steps)
        assertEquals(36, fixture.days.last().sleep?.awakeMinutesOrStages)
    }

    @Test
    fun parserIgnoresUnknownFieldsAndPreservesZeroVersusMissing() {
        val parsed = FixtureCodec.parse("""{"schemaVersion":1,"synthetic":true,"generatedFrom":"test","baseDate":"2026-01-02","source":{"label":"synthetic","fixture":"x","attribution":"y","attributionNotice":"notice"},"days":[{"date":"2026-01-02","steps":0,"futureField":{"nested":true}}]}""")
        assertEquals(0, parsed.days.single().steps)
        assertNull(parsed.days.single().hrvRmssdMs)
    }

    @Test
    fun zeroModePreservesNumericZeroAndClearsStructuredData() {
        val fixture = FixtureCodec.transform(fixture(), FixtureMode.ZERO)
        assertEquals(0, fixture.days.first().steps)
        assertEquals(0, fixture.days.first().activeCaloriesKcal)
        assertNull(fixture.days.first().sleep)
        assertTrue(fixture.days.first().exercise.isEmpty())
    }

    @Test
    fun rangesAreInclusiveAndUseFixtureCivilDates() {
        val fixture = fixture()
        val week = rangeDays(fixture, "2026-01-02", RangeDays.WEEK)
        val month = rangeDays(fixture, "2026-01-02", RangeDays.MONTH)
        assertEquals(listOf("2025-12-27", "2026-01-02"), listOf(week.first().date, week.last().date))
        assertEquals(7, week.size)
        assertEquals(30, month.size)
    }

    @Test
    fun seriesRetainZerosAndMissingValuesDistinctly() {
        val fixture = FixtureCodec.transform(fixture(), FixtureMode.ZERO)
        val days = rangeDays(fixture, "2026-01-02", RangeDays.WEEK)
        assertTrue(stepsSeries(days).all { it.value == 0.0 })
        assertTrue(sleepDurationSeries(days).all { it.value == null })
        assertEquals(7, missingCount(sleepDurationSeries(days)))
        val hrv = vitalSeries(days, VitalMetric.HRV)
        assertTrue(hrv.all { it.value == 0.0 })
    }

    @Test
    fun exerciseAggregationUsesOnlyPresentOptionalFields() {
        val fixture = fixture()
        val sessions = exercisesInRange(rangeDays(fixture, "2026-01-02", RangeDays.MONTH))
        assertTrue(sessions.isNotEmpty())
        assertTrue(sessions.all { it.durationMinutes != null })
        assertEquals(listOf(45, 32, 28, 41), sessions.map { it.durationMinutes })
    }
    @Test
    fun timedSleepStagesHaveExactPositiveDurations() {
        val sleep = fixture().days.last().sleep!!
        assertTrue(sleep.stages.isNotEmpty())
        sleep.stages.forEach { stage ->
            val start = parseInstantMillis(stage.startTime!!)
            val end = parseInstantMillis(stage.endTime!!)
            assertTrue(start != null && end != null && end > start)
            assertEquals(((end!! - start!!) / 60_000L).toInt(), stage.minutes)
        }
        assertEquals(sleep.minutesInSleepPeriod, sleep.stages.sumOf { it.minutes ?: 0 })
        assertEquals(36, sleep.awakeMinutesOrStages)
    }

    @Test
    fun civilRangesAndExactInstantsDoNotDependOnSystemTimeZone() {
        val original = TimeZone.getDefault()
        try {
            TimeZone.setDefault(TimeZone.getTimeZone("America/New_York"))
            val week = rangeDays(fixture(), "2026-01-02", RangeDays.WEEK)
            assertEquals(listOf("2025-12-27", "2026-01-02"), listOf(week.first().date, week.last().date))

            val start = parseInstantMillis("2026-03-08T06:30:00Z")!!
            val end = parseInstantMillis("2026-03-08T09:30:00Z")!!
            assertEquals(180, ((end - start) / 60_000L).toInt())
        } finally {
            TimeZone.setDefault(original)
        }
    }

    @Test
    fun rangeAxisKeepsMissingAndOutOfCoverageDaysExplicit() {
        val sparse = fixture().copy(days = fixture().days.filter { it.date != "2025-12-30" })
        val week = rangeDays(sparse, "2026-01-02", RangeDays.WEEK)
        assertEquals(7, week.size)
        val missing = week.single { it.date == "2025-12-30" }
        assertEquals(DayPresence.MISSING_DAY, missing.presence)
        assertNull(missing.steps)

        val earlyWeek = rangeDays(sparse, "2025-12-07", RangeDays.WEEK)
        assertEquals(DayPresence.OUTSIDE_COVERAGE, earlyWeek.first().presence)
        assertEquals(DayPresence.PRESENT, earlyWeek.last().presence)
    }

    @Test
    fun fixtureDateBoundsRejectInvalidNavigationWithoutClampingAcrossTheRange() {
        val fixture = fixture()
        assertFalse(isDateWithinFixtureBounds(fixture, "2025-12-03"))
        assertFalse(isDateWithinFixtureBounds(fixture, "2026-01-03"))
        assertFalse(isDateWithinFixtureBounds(fixture, "not-a-date"))
        assertEquals("2026-01-01", shiftedDateWithinFixture(fixture, "2026-01-02", -1))
        assertNull(shiftedDateWithinFixture(fixture, "2026-01-02", 1))
        assertEquals("2025-12-04", shiftedDateWithinFixture(fixture, "2025-12-05", -1))
        assertNull(shiftedDateWithinFixture(fixture, "2025-12-04", -1))
    }

    @Test
    fun partialExerciseAggregatesDoNotTreatMissingDurationsAsZero() {
        val complete = ExerciseSession(activeDuration = "1800s")
        val missing = ExerciseSession()
        val aggregate = exerciseMinutesAggregate(listOf(complete, missing))
        assertEquals(30, aggregate.total)
        assertEquals(1, aggregate.presentCount)
        assertEquals(1, aggregate.missingCount)
        assertTrue(aggregate.partial)
        assertNull(exerciseMinutesAggregate(listOf(missing)).total)
        assertNull(ExerciseSession(activeDuration = "-1s").durationMinutes)
        assertNull(ExerciseSession(activeDuration = "PT-1M").durationMinutes)
    }

    @Test
    fun exerciseFallbackDurationUsesSourceOffsetsForLocalInstants() {
        val session = dev.yakushevhk.healthcanvas.data.ExerciseSession(
            startTime = "2026-03-08T07:00:00",
            endTime = "2026-03-08T08:00:00",
            startUtcOffset = "0s",
            endUtcOffset = "0s",
        )
        assertEquals(60, session.durationMinutes)
        assertNull(session.copy(endTime = "invalid").durationMinutes)
    }

    @Test
    fun sourceOffsetsMidnightDstMissingAndInvalidTimesAreExplicit() {
        val originalZone = TimeZone.getDefault()
        val originalLocale = Locale.getDefault()
        try {
            TimeZone.setDefault(TimeZone.getTimeZone("America/New_York"))
            Locale.setDefault(Locale.US)
            assertEquals(java.time.ZoneOffset.UTC, parseUtcOffset("0s"))
            assertEquals(java.time.ZoneOffset.ofHours(-5), parseUtcOffset("-18000s"))
            assertNull(parseUtcOffset("not-an-offset"))
            assertNull(parseUtcOffset("4294967296s"))

            assertEquals("7:30 AM", timeText("2026-03-08T07:30:00Z", "0s"))
            assertEquals("3:30 AM", timeText("2026-03-08T07:30:00Z", null))
            assertEquals("12:30 AM", timeText("2026-03-08T00:30:00", "0s"))
            assertEquals("—", timeText(null, "0s"))
            assertEquals("—", timeText("invalid", "0s"))

            val localMidnight = parseDateTimeMillis("2026-03-08T00:30:00", "0s")
            val absolute = parseInstantMillis("2026-03-08T00:30:00Z")
            assertEquals(absolute, localMidnight)
        } finally {
            TimeZone.setDefault(originalZone)
            Locale.setDefault(originalLocale)
        }
    }

}
