package dev.yakushevhk.healthcanvas

import dev.yakushevhk.healthcanvas.data.DayPresence
import dev.yakushevhk.healthcanvas.data.ExerciseSession
import dev.yakushevhk.healthcanvas.data.FixtureValidationException
import dev.yakushevhk.healthcanvas.data.FixtureCodec
import dev.yakushevhk.healthcanvas.data.RangeDays
import dev.yakushevhk.healthcanvas.data.SleepSession
import dev.yakushevhk.healthcanvas.data.SleepStage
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

    @Test
    fun sleepAwakeAggregationDistinguishesZeroMissingPartialAndInvalid() {
        val zeroOnly = SleepSession(stages = listOf(SleepStage(type = "AWAKE", minutes = 0)))
        assertEquals(0, zeroOnly.awakeMinutesAggregate.total)
        assertEquals(1, zeroOnly.awakeMinutesAggregate.presentCount)
        assertFalse(zeroOnly.awakeMinutesAggregate.partial)

        val mixed = SleepSession(stages = listOf(
            SleepStage(type = "AWAKE", minutes = 0),
            SleepStage(type = "awake", minutes = 5),
            SleepStage(type = "OUT_OF_BED", minutes = null),
            SleepStage(type = "LIGHT", minutes = 120),
        ))
        assertEquals(5, mixed.awakeMinutesAggregate.total)
        assertEquals(2, mixed.awakeMinutesAggregate.presentCount)
        assertEquals(1, mixed.awakeMinutesAggregate.missingCount)
        assertTrue(mixed.awakeMinutesAggregate.partial)

        val unknown = SleepSession(stages = listOf(SleepStage(type = "OUT_OF_BED", minutes = null)))
        assertNull(unknown.awakeMinutesAggregate.total)
        assertEquals(0, unknown.awakeMinutesAggregate.presentCount)
        assertEquals(1, unknown.awakeMinutesAggregate.missingCount)

        assertEquals(0, SleepSession(minutesAwake = 0, stages = mixed.stages).awakeMinutesAggregate.total)
        assertEquals(42, SleepSession(minutesAwake = 42, stages = mixed.stages).awakeMinutesAggregate.total)
        assertNull(SleepSession(minutesAwake = -1).awakeMinutesAggregate.total)
        assertEquals(1, SleepSession(minutesAwake = -1).awakeMinutesAggregate.invalidCount)

        val overflowing = SleepSession(stages = listOf(
            SleepStage(type = "AWAKE", minutes = Int.MAX_VALUE),
            SleepStage(type = "AWAKE", minutes = 1),
        ))
        assertEquals(Int.MAX_VALUE, overflowing.awakeMinutesAggregate.total)
        assertEquals(1, overflowing.awakeMinutesAggregate.presentCount)
        assertEquals(1, overflowing.awakeMinutesAggregate.invalidCount)
        assertTrue(overflowing.awakeMinutesAggregate.partial)
    }

    @Test
    fun exerciseDurationsRejectOverflowMalformedNegativeAndUnsupportedPrecision() {
        assertEquals(30, ExerciseSession(activeDuration = "1800s").durationMinutes)
        assertEquals(0, ExerciseSession(activeDuration = "0s").durationMinutes)
        assertEquals(45, ExerciseSession(activeDuration = "PT45M").durationMinutes)
        assertNull(ExerciseSession(activeDuration = "30s").durationMinutes)
        assertNull(ExerciseSession(activeDuration = "PT1M30S").durationMinutes)
        assertNull(ExerciseSession(activeDuration = "128849018880s").durationMinutes)
        assertNull(ExerciseSession(activeDuration = "PT2147483648M").durationMinutes)
        assertNull(ExerciseSession(activeDuration = "bogus").durationMinutes)

        val timestamps = ExerciseSession(
            activeDuration = "bogus",
            startTime = "2026-03-08T07:00:00Z",
            endTime = "2026-03-08T08:00:00Z",
        )
        assertNull(timestamps.durationMinutes)

        val reversed = ExerciseSession(
            startTime = "2026-03-08T08:00:00Z",
            endTime = "2026-03-08T07:00:00Z",
        )
        assertNull(reversed.durationMinutes)

        val longButRepresentable = ExerciseSession(
            startTime = "2000-01-01T00:00:00Z",
            endTime = "2100-01-01T00:00:00Z",
        )
        assertEquals(52_596_000, longButRepresentable.durationMinutes)
    }

    @Test
    fun malformedExplicitOffsetsNeverUseDeviceFallbackForLocalInstants() {
        val original = TimeZone.getDefault()
        try {
            TimeZone.setDefault(TimeZone.getTimeZone("America/New_York"))
            val utcFallback = java.time.ZoneOffset.UTC
            assertEquals(
                parseDateTimeMillis("2026-03-08T00:30:00", null, utcFallback),
                parseInstantMillis("2026-03-08T00:30:00Z"),
            )
            assertNull(parseDateTimeMillis("2026-03-08T00:30:00", "not-an-offset", utcFallback))
            assertNull(parseDateTimeMillis("2026-03-08T00:30:00", "+999999999s", utcFallback))
            assertEquals(
                parseInstantMillis("2026-03-08T00:30:00Z"),
                parseDateTimeMillis("2026-03-08T00:30:00Z", "not-an-offset", utcFallback),
            )
        } finally {
            TimeZone.setDefault(original)
        }
    }

    @Test
    fun fixtureCodecRejectsMalformedUnsupportedDuplicateAndExtremeInputWithoutEchoingPayload() {
        assertFixtureRejected("""{"schemaVersion":"SECRET_PAYLOAD""")
        assertFixtureRejected(minimalFixture(schemaVersion = 2))
        assertFixtureRejected(minimalFixture(synthetic = false))
        assertFixtureRejected(minimalFixture(days = """[{"date":"2026-01-02"},{"date":"2026-01-02"}]"""))
        assertFixtureRejected(minimalFixture(days = """[{"date":"2026-02-30"}]"""))
        assertFixtureRejected(minimalFixture(baseDate = "1999-12-31", days = """[{"date":"1999-12-31"}]"""))
        assertFixtureRejected(minimalFixture(days = """[{"date":"2026-01-02","steps":-1}]"""))
        assertFixtureRejected(minimalFixture(days = """[{"date":"2026-01-02","sleep":{"startTime":"2026-01-01T23:00:00Z","endTime":"2026-01-01T22:00:00Z"}}]"""))
        assertFixtureRejected(minimalFixture(days = """[{"date":"2026-01-02","exercise":[{"activeDuration":"bogus"}]}]"""))
        assertFixtureRejected(minimalFixture(days = """[{"date":"2026-01-02","exercise":[{"date":"2026-01-01","activeDuration":"0s"}]}]"""))

        val oversizedSecret = "PAYLOAD_" + "x".repeat(600)
        val error = runCatching {
            FixtureCodec.parse(minimalFixture(sourceLabel = oversizedSecret))
        }.exceptionOrNull()
        assertTrue(error is FixtureValidationException)
        assertFalse(error?.message.orEmpty().contains("PAYLOAD_"))
    }

    @Test
    fun fixtureCodecAcceptsStructuralZerosAndBoundsInputReads() {
        val parsed = FixtureCodec.parse(minimalFixture(days = """[{"date":"2026-01-02","steps":0,"exercise":[{"activeDuration":"0s"}]}]"""))
        assertEquals(0, parsed.days.single().steps)
        assertEquals(0, parsed.days.single().exercise.single().durationMinutes)

        val boundedInput = "x".repeat(1_100_000).byteInputStream()
        val error = runCatching { FixtureCodec.readBounded(boundedInput) }.exceptionOrNull()
        assertTrue(error is FixtureValidationException)
        assertFalse(error?.message.orEmpty().contains("xxxx"))
    }

    private fun assertFixtureRejected(json: String) {
        val error = runCatching { FixtureCodec.parse(json) }.exceptionOrNull()
        assertTrue(error is FixtureValidationException)
    }

    private fun minimalFixture(
        schemaVersion: Int = 1,
        synthetic: Boolean = true,
        baseDate: String = "2026-01-02",
        sourceLabel: String = "synthetic",
        days: String = """[{"date":"2026-01-02"}]""",
    ): String = """{"schemaVersion":$schemaVersion,"synthetic":$synthetic,"generatedFrom":"test","baseDate":"$baseDate","source":{"label":"$sourceLabel","attributionNotice":"notice"},"days":$days}"""

}
