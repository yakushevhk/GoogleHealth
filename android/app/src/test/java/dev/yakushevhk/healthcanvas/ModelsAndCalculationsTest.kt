package dev.yakushevhk.healthcanvas

import dev.yakushevhk.healthcanvas.data.FixtureCodec
import dev.yakushevhk.healthcanvas.data.RangeDays
import dev.yakushevhk.healthcanvas.data.VitalMetric
import dev.yakushevhk.healthcanvas.data.FixtureMode
import dev.yakushevhk.healthcanvas.data.exercisesInRange
import dev.yakushevhk.healthcanvas.data.missingCount
import dev.yakushevhk.healthcanvas.data.parseInstantMillis
import dev.yakushevhk.healthcanvas.data.rangeDays
import dev.yakushevhk.healthcanvas.data.sleepDurationSeries
import dev.yakushevhk.healthcanvas.data.stepsSeries
import dev.yakushevhk.healthcanvas.data.vitalSeries
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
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

}
