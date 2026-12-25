package dev.yakushevhk.healthcanvas

import dev.yakushevhk.healthcanvas.data.ComparisonMetric
import dev.yakushevhk.healthcanvas.data.DayPresence
import dev.yakushevhk.healthcanvas.data.DemoFixture
import dev.yakushevhk.healthcanvas.data.DemoDay
import dev.yakushevhk.healthcanvas.data.ExerciseSession
import dev.yakushevhk.healthcanvas.data.FixtureValidationException
import dev.yakushevhk.healthcanvas.data.FixtureCodec
import dev.yakushevhk.healthcanvas.data.RangeDays
import dev.yakushevhk.healthcanvas.data.SleepSession
import dev.yakushevhk.healthcanvas.data.SleepStage
import dev.yakushevhk.healthcanvas.data.SourceInfo
import dev.yakushevhk.healthcanvas.data.VitalMetric
import dev.yakushevhk.healthcanvas.data.FixtureMode
import dev.yakushevhk.healthcanvas.data.exerciseCaloriesAggregate
import dev.yakushevhk.healthcanvas.data.exerciseDistanceAggregate
import dev.yakushevhk.healthcanvas.data.exerciseMinutesAggregate
import dev.yakushevhk.healthcanvas.data.exercisesInRange
import dev.yakushevhk.healthcanvas.data.isDateWithinFixtureBounds
import dev.yakushevhk.healthcanvas.data.metricComparisons
import dev.yakushevhk.healthcanvas.data.missingCount
import dev.yakushevhk.healthcanvas.data.parseDateTimeMillis
import dev.yakushevhk.healthcanvas.data.parseInstantMillis
import dev.yakushevhk.healthcanvas.data.parseUtcOffset
import dev.yakushevhk.healthcanvas.data.rangeDays
import dev.yakushevhk.healthcanvas.data.shiftedDateWithinFixture
import dev.yakushevhk.healthcanvas.data.sleepDurationSeries
import dev.yakushevhk.healthcanvas.data.stepsSeries
import dev.yakushevhk.healthcanvas.data.vitalSeries
import dev.yakushevhk.healthcanvas.ui.UNKNOWN_SLEEP_STAGE_TYPE
import dev.yakushevhk.healthcanvas.ui.canonicalSleepStageType
import dev.yakushevhk.healthcanvas.ui.hypnogramTimeline
import dev.yakushevhk.healthcanvas.ui.stableWorkoutKeys
import dev.yakushevhk.healthcanvas.ui.civilDateWithinBounds
import dev.yakushevhk.healthcanvas.ui.datePickerCivilEndMillis
import dev.yakushevhk.healthcanvas.ui.datePickerCivilStartMillis
import dev.yakushevhk.healthcanvas.ui.timeText
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.Locale
import java.util.TimeZone

class ModelsAndCalculationsTest {
    private fun fixture() = FixtureCodec.parse(File("src/main/assets/synthetic-demo.json").readText())

    @Test
    fun datePickerBoundsUseDeviceCivilTimezonesAndDst() {
        val tokyo = ZoneId.of("Asia/Tokyo")
        val date = LocalDate.of(2026, 1, 2)
        assertEquals(Instant.parse("2026-01-01T15:00:00Z").toEpochMilli(), datePickerCivilStartMillis(date, tokyo))
        assertEquals(Instant.parse("2026-01-02T14:59:59.999Z").toEpochMilli(), datePickerCivilEndMillis(date, tokyo))

        val phoenix = ZoneId.of("America/Phoenix")
        assertEquals(Instant.parse("2026-01-02T07:00:00Z").toEpochMilli(), datePickerCivilStartMillis(date, phoenix))
        assertEquals(Instant.parse("2026-01-03T06:59:59.999Z").toEpochMilli(), datePickerCivilEndMillis(date, phoenix))

        val losAngeles = ZoneId.of("America/Los_Angeles")
        val dstStartDate = LocalDate.of(2026, 3, 8)
        assertEquals(Instant.parse("2026-03-08T08:00:00Z").toEpochMilli(), datePickerCivilStartMillis(dstStartDate, losAngeles))
        assertEquals(Instant.parse("2026-03-09T06:59:59.999Z").toEpochMilli(), datePickerCivilEndMillis(dstStartDate, losAngeles))

        assertTrue(civilDateWithinBounds(date, date, date))
        assertFalse(civilDateWithinBounds(date.minusDays(1), date, date))
        assertFalse(civilDateWithinBounds(date.plusDays(1), date, date))
    }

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
        assertFixtureRejected(minimalFixture(days = """[{"date":"2026-01-02","sleep":{"startTime":"2026-01-01T22:00:00Z","endTime":"2026-01-02T06:00:00Z","stages":[{"type":"LIGHT","startTime":"2026-01-01T23:00:00Z","endTime":"2026-01-02T01:00:00Z"},{"type":"DEEP","startTime":"2026-01-02T00:30:00Z","endTime":"2026-01-02T02:00:00Z"}]}}]"""))
        assertFixtureRejected(minimalFixture(days = """[{"date":"2026-01-02","sleep":{"startTime":"2026-01-01T22:00:00Z","endTime":"2026-01-02T06:00:00Z","stages":[{"type":"LIGHT","startTime":"2026-01-01T21:00:00Z","endTime":"2026-01-01T23:00:00Z"}]}}]"""))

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

    @Test
    fun exerciseAndSleepOrderingUsesParsedInstantsAcrossOffsets() {
        val latestAcrossMidnight = ExerciseSession(
            startTime = "2026-01-01T20:00:00",
            startUtcOffset = "-18000s",
            activeDuration = "3600s",
        )
        val earlierUtc = ExerciseSession(
            startTime = "2026-01-01T23:30:00",
            startUtcOffset = "0s",
            activeDuration = "1800s",
        )
        val missing = ExerciseSession(activeDuration = "600s")
        val exerciseDays = listOf(
            DemoDay(date = "2026-01-01", exercise = listOf(earlierUtc, missing)),
            DemoDay(date = "2026-01-02", exercise = listOf(latestAcrossMidnight)),
        )
        assertEquals(listOf(latestAcrossMidnight, earlierUtc, missing), exercisesInRange(exerciseDays))

        val overnightLatest = SleepSession(endTime = "2026-01-02T01:00:00", endUtcOffset = "0s")
        val laterDespiteEarlierLocalText = SleepSession(endTime = "2026-01-01T22:30:00", endUtcOffset = "-18000s")
        val missingEnd = SleepSession()
        val sleepDays = listOf(
            DemoDay(date = "2026-01-01", sleep = overnightLatest),
            DemoDay(date = "2026-01-02", sleep = laterDespiteEarlierLocalText),
            DemoDay(date = "2026-01-03", sleep = missingEnd),
        )
        assertEquals(listOf(missingEnd, overnightLatest, laterDespiteEarlierLocalText), dev.yakushevhk.healthcanvas.data.sleepSessionsInRange(sleepDays))
    }

    @Test
    fun exerciseAggregatesAreBoundedAndDistinguishZeroMissingInvalidAndOverflow() {
        val maxDuration = ExerciseSession(activeDuration = "PT2147483647M")
        assertEquals(Int.MAX_VALUE, maxDuration.durationMinutes)
        val durationAggregate = exerciseMinutesAggregate(listOf(maxDuration, maxDuration, ExerciseSession(activeDuration = "bogus"), ExerciseSession()))
        assertEquals(Int.MAX_VALUE, durationAggregate.total)
        assertEquals(1, durationAggregate.presentCount)
        assertEquals(1, durationAggregate.missingCount)
        assertEquals(2, durationAggregate.invalidCount)
        assertTrue(durationAggregate.partial)

        fun distanceSession(value: Long?) = ExerciseSession(
            metrics = if (value == null) emptyMap() else mapOf("distanceMillimeters" to kotlinx.serialization.json.JsonPrimitive(value)),
        )
        val zeroDistance = exerciseDistanceAggregate(listOf(distanceSession(0L)))
        assertEquals(0L, zeroDistance.total)
        assertEquals(1, zeroDistance.presentCount)
        val distanceAggregate = exerciseDistanceAggregate(listOf(distanceSession(Long.MAX_VALUE), distanceSession(1L), distanceSession(-1L), distanceSession(null)))
        assertEquals(Long.MAX_VALUE, distanceAggregate.total)
        assertEquals(1, distanceAggregate.presentCount)
        assertEquals(1, distanceAggregate.missingCount)
        assertEquals(2, distanceAggregate.invalidCount)

        fun calorieSession(value: Double?) = ExerciseSession(
            metrics = if (value == null) emptyMap() else mapOf("caloriesKcal" to kotlinx.serialization.json.JsonPrimitive(value)),
        )
        val zeroCalories = exerciseCaloriesAggregate(listOf(calorieSession(0.0)))
        assertEquals(0.0, zeroCalories.total!!, 0.0)
        assertEquals(1, zeroCalories.presentCount)
        val calorieAggregate = exerciseCaloriesAggregate(listOf(calorieSession(Double.MAX_VALUE), calorieSession(Double.MAX_VALUE), calorieSession(-1.0), calorieSession(null)))
        assertEquals(Double.MAX_VALUE, calorieAggregate.total!!, 0.0)
        assertEquals(1, calorieAggregate.presentCount)
        assertEquals(1, calorieAggregate.missingCount)
        assertEquals(2, calorieAggregate.invalidCount)
    }

    @Test
    fun hypnogramGeometryPreservesSessionBoundsGapsOutOfBedUnknownAndInvalidEntries() {
        val session = SleepSession(
            startTime = "2026-01-01T22:00:00Z",
            endTime = "2026-01-02T06:00:00Z",
            startUtcOffset = "0s",
            endUtcOffset = "0s",
            stages = listOf(
                SleepStage(type = "LIGHT", startTime = "2026-01-01T23:00:00Z", endTime = "2026-01-02T00:00:00Z", minutes = 60),
                SleepStage(type = "OUT_OF_BED", startTime = "2026-01-02T01:00:00Z", endTime = "2026-01-02T01:10:00Z", minutes = 10),
                SleepStage(type = "CUSTOM_STAGE", startTime = "2026-01-02T02:00:00Z", endTime = "2026-01-02T03:00:00Z", minutes = null),
                SleepStage(type = "DEEP", startTime = null, endTime = null, minutes = null),
                SleepStage(type = "REM", startTime = "2026-01-02T04:00:00Z", endTime = "2026-01-02T04:00:00Z", minutes = 0),
            ),
        )
        val timeline = hypnogramTimeline(session)!!
        assertEquals(parseInstantMillis(session.startTime!!), timeline.startMs)
        assertEquals(parseInstantMillis(session.endTime!!), timeline.endMs)
        assertEquals(5, timeline.totalEntryCount)
        assertEquals(3, timeline.timedEntryCount)
        assertEquals(1, timeline.unknownTypeCount)
        val first = timeline.segments.single { it.index == 0 }
        assertEquals(1f / 8f, first.startFraction, 0.001f)
        assertEquals(1f / 8f, first.widthFraction, 0.001f)
        assertEquals(0, timeline.segments.single { it.index == 1 }.row)
        assertEquals("AWAKE", canonicalSleepStageType("OUT_OF_BED"))
        assertEquals(UNKNOWN_SLEEP_STAGE_TYPE, canonicalSleepStageType("CUSTOM_STAGE"))
        assertEquals(4, timeline.segments.single { it.index == 2 }.row)
        assertFalse(timeline.segments.any { it.index == 3 || it.index == 4 })
        assertTrue(timeline.segments.all { it.widthFraction > 0f })

        val partiallyOutside = hypnogramTimeline(session.copy(stages = session.stages + SleepStage(
            type = "LIGHT",
            startTime = "2026-01-01T21:30:00Z",
            endTime = "2026-01-01T22:30:00Z",
            minutes = 60,
        )))!!.segments.single { it.index == 5 }
        assertEquals(0f, partiallyOutside.startFraction, 0.001f)
        assertEquals(0.5f / 8f, partiallyOutside.widthFraction, 0.001f)
    }

    @Test
    fun denseWorkoutKeysAreUniqueAndContentStable() {
        val epoch = java.time.Instant.parse("2026-01-02T00:00:00Z")
        val sessions = (0 until 720).map { index ->
            val start = epoch.plusSeconds(index * 600L)
            ExerciseSession(
                date = "2026-01-02",
                type = if (index % 2 == 0) "walk" else "run",
                name = if (index % 2 == 0) "Walk" else "Run",
                startTime = start.toString(),
                endTime = start.plusSeconds(300L).toString(),
                activeDuration = "300s",
            )
        }
        val keys = stableWorkoutKeys(sessions)
        assertEquals(720, keys.size)
        assertEquals(720, keys.toSet().size)
        val reversedKeys = stableWorkoutKeys(sessions.reversed())
        assertEquals(keys.toSet(), reversedKeys.toSet())
        assertEquals(keys[100], reversedKeys[sessions.reversed().indexOf(sessions[100])])

        val duplicate = sessions.first()
        val duplicateKeys = stableWorkoutKeys(listOf(duplicate, duplicate, duplicate))
        assertEquals(3, duplicateKeys.toSet().size)
        val offsetVariant = duplicate.copy(startUtcOffset = "0s")
        val metricVariant = duplicate.copy(metrics = duplicate.metrics + ("synthetic" to JsonPrimitive(true)))
        assertEquals(3, stableWorkoutKeys(listOf(duplicate, offsetVariant, metricVariant)).toSet().size)
        val sameTimeDifferentDuration = duplicate.copy(activeDuration = "600s")
        assertEquals(2, stableWorkoutKeys(listOf(duplicate, sameTimeDifferentDuration)).toSet().size)
    }

    @Test
    fun hypnogramGeometryHandlesFortyEightEntriesWithoutFillingMissingOrZero() {
        val epoch = java.time.Instant.parse("2026-01-01T22:00:00Z")
        val validStages = (0 until 45).map { index ->
            val start = epoch.plusSeconds(index * 600L)
            SleepStage(
                type = when (index % 5) {
                    0 -> "LIGHT"
                    1 -> "DEEP"
                    2 -> "REM"
                    3 -> "OUT_OF_BED"
                    else -> "UNKNOWN_KIND"
                },
                startTime = start.toString(),
                endTime = start.plusSeconds(240L).toString(),
                minutes = if (index == 10) null else 4,
            )
        }
        val zeroStart = epoch.plusSeconds(460 * 60L / 10L)
        val stages = validStages + listOf(
            SleepStage(type = "REM", startTime = zeroStart.toString(), endTime = zeroStart.toString(), minutes = 0),
            SleepStage(type = "LIGHT", startTime = null, endTime = null, minutes = null),
            SleepStage(type = "DEEP", startTime = null, endTime = null, minutes = null),
        )
        val session = SleepSession(
            startTime = epoch.toString(),
            endTime = epoch.plusSeconds(8 * 3600L).toString(),
            startUtcOffset = "0s",
            endUtcOffset = "0s",
            stages = stages,
        )
        assertEquals(48, session.stages.size)
        val timeline = hypnogramTimeline(session)!!
        assertEquals(48, timeline.totalEntryCount)
        assertEquals(45, timeline.timedEntryCount)
        assertEquals(45, timeline.segments.size)
        assertTrue(timeline.segments.none { it.widthFraction <= 0f })
        assertEquals(9, timeline.unknownTypeCount)
    }

    @Test
    fun deterministicFixtureModesCoverPartialSparseOffsetEdgeAndOverlapSemantics() {
        val base = fixture()

        val partial = FixtureCodec.transform(base, FixtureMode.PARTIAL)
        FixtureCodec.validateTransformed(partial)
        assertTrue(partial.days.flatMap { it.exercise }.any { it.durationMinutes == null })
        assertTrue(partial.days.mapNotNull { it.sleep }.flatMap { it.stages }.any { it.minutes == null })

        val sparse = FixtureCodec.transform(base, FixtureMode.SPARSE)
        FixtureCodec.validateTransformed(sparse)
        assertTrue(sparse.days.size < base.days.size)
        assertEquals(base.days.last().date, sparse.days.last().date)
        val sparseAxis = rangeDays(sparse, base.days.last().date, RangeDays.WEEK)
        assertTrue(sparseAxis.any { it.presence == DayPresence.MISSING_DAY })

        val offset = FixtureCodec.transform(base, FixtureMode.OFFSET)
        FixtureCodec.validateTransformed(offset)
        val offsetExercise = offset.days.flatMap { it.exercise }.first()
        assertFalse(offsetExercise.startTime!!.endsWith("Z"))
        assertTrue(setOf("-18000s", "3600s").contains(offsetExercise.startUtcOffset))
        assertTrue(exercisesInRange(offset.days).isNotEmpty())

        val edge = FixtureCodec.transform(base, FixtureMode.EDGE_SLEEP)
        FixtureCodec.validateTransformed(edge)
        val edgeSleep = edge.days.last().sleep!!
        assertEquals(48, edgeSleep.stages.size)
        assertEquals("3600s", edgeSleep.startUtcOffset)
        assertEquals("7200s", edgeSleep.endUtcOffset)
        assertTrue(edgeSleep.stages.any { it.type == "OUT_OF_BED" })
        assertTrue(edgeSleep.stages.any { it.type == "UNKNOWN_KIND" })
        assertTrue(edgeSleep.stages.any { it.startTime == null })
        assertTrue(edgeSleep.stages.any { it.startTime != null && it.startTime == it.endTime })
        val edgeTimeline = hypnogramTimeline(edgeSleep)!!
        assertEquals(45, edgeTimeline.segments.size)
        assertTrue(edgeTimeline.segments.first().startFraction > 0f)

        val overlap = FixtureCodec.transform(base, FixtureMode.OVERLAP)
        val overlapError = runCatching { FixtureCodec.validateTransformed(overlap) }.exceptionOrNull()
        assertTrue(overlapError is FixtureValidationException)
        assertEquals("overlapping sleep stages", overlapError?.message)

        val outside = base.copy(days = base.days.mapIndexed { index, day ->
            val sleep = day.sleep
            if (index != base.days.lastIndex || sleep == null || sleep.stages.isEmpty()) {
                day
            } else {
                val outsideStage = sleep.stages.first().copy(
                    startTime = "2025-01-01T00:00:00Z",
                    endTime = "2025-01-01T00:04:00Z",
                )
                day.copy(sleep = sleep.copy(stages = sleep.stages + outsideStage))
            }
        })
        val outsideError = runCatching { FixtureCodec.validateTransformed(outside) }.exceptionOrNull()
        assertTrue(outsideError is FixtureValidationException)
        assertEquals("sleep stage outside session bounds", outsideError?.message)

        val zeroLengthInside = base.copy(days = base.days.mapIndexed { index, day ->
            val sleep = day.sleep
            if (index != base.days.lastIndex || sleep == null) {
                day
            } else {
                val firstPositive = sleep.stages.first { stage ->
                    val start = stage.startTime?.let(::parseInstantMillis)
                    val end = stage.endTime?.let(::parseInstantMillis)
                    start != null && end != null && end > start
                }
                val startMs = parseInstantMillis(firstPositive.startTime!!)!!
                val endMs = parseInstantMillis(firstPositive.endTime!!)!!
                val midpoint = java.time.Instant.ofEpochMilli((startMs + endMs) / 2L).toString()
                day.copy(sleep = sleep.copy(stages = sleep.stages + firstPositive.copy(
                    startTime = midpoint,
                    endTime = midpoint,
                    minutes = 0,
                )))
            }
        })
        FixtureCodec.validateTransformed(zeroLengthInside)
    }

    @Test
    fun predecodeScannerRejectsDuplicateKeysDeepNestingTokenBudgetAndInvalidUtf8() {
        val duplicate = minimalFixture().replaceFirst("\"schemaVersion\":1", "\"schemaVersion\":1,\"schemaVersion\":1")
        val duplicateError = runCatching { FixtureCodec.parse(duplicate) }.exceptionOrNull()
        assertTrue(duplicateError is FixtureValidationException)
        assertEquals("duplicate JSON object key", duplicateError?.message)
        val escapedDuplicate = minimalFixture().replaceFirst("\"schemaVersion\":1", "\"schemaVersion\":1,\"\\u0073chemaVersion\":1")
        val escapedDuplicateError = runCatching { FixtureCodec.parse(escapedDuplicate) }.exceptionOrNull()
        assertTrue(escapedDuplicateError is FixtureValidationException)
        assertEquals("duplicate JSON object key", escapedDuplicateError?.message)

        val deep = "[".repeat(1_000) + "0" + "]".repeat(1_000)
        val deepError = runCatching { FixtureCodec.parse(deep) }.exceptionOrNull()
        assertTrue(deepError is FixtureValidationException)
        assertEquals("synthetic fixture exceeds nesting limit", deepError?.message)

        val leaf = "[" + List(128) { "0" }.joinToString(",") + "]"
        val item = """{"v":$leaf}"""
        val packedArray = "[" + List(128) { item }.joinToString(",") + "]"
        val packedRoot = "{" + (0 until 16).joinToString(",") { index -> "\"k$index\":$packedArray" } + "}"
        assertTrue(packedRoot.toByteArray(Charsets.UTF_8).size < 1_000_000)
        val tokenError = runCatching { FixtureCodec.parse(packedRoot) }.exceptionOrNull()
        assertTrue(tokenError is FixtureValidationException)
        assertEquals("synthetic fixture exceeds token budget", tokenError?.message)

        val validBytes = minimalFixture().toByteArray(Charsets.UTF_8)
        val replacementIndex = validBytes.indexOf('s'.code.toByte())
        val malformedBytes = validBytes.copyOf()
        malformedBytes[replacementIndex] = 0xFF.toByte()
        val encodingError = runCatching { FixtureCodec.parse(malformedBytes) }.exceptionOrNull()
        assertTrue(encodingError is FixtureValidationException)
        assertEquals("invalid synthetic fixture encoding", encodingError?.message)
    }

    @Test
    fun byteBoundedInputAcceptsExactLimitAndRejectsBlankSourceIdentity() {
        val validAtExactLimit = minimalFixture().padStart(1_000_000, ' ')
        assertEquals(1_000_000, validAtExactLimit.toByteArray(Charsets.UTF_8).size)
        assertEquals(1, FixtureCodec.parse(validAtExactLimit).schemaVersion)
        assertEquals(1_000_000, FixtureCodec.readBounded(validAtExactLimit.byteInputStream()).size)
        assertFixtureRejected(" $validAtExactLimit")
        assertEquals(1, FixtureCodec.parse(validAtExactLimit.toByteArray(Charsets.UTF_8)).schemaVersion)
        assertFixtureRejected(minimalFixture(sourceLabel = ""))
        assertFixtureRejected(minimalFixture(generatedFrom = ""))
        assertFixtureRejected(minimalFixture(attributionNotice = ""))
    }

    @Test
    fun rangeComparisonsRespectSelectedDateAndDistinguishZeroMissingGapsOutsideAndInvalid() {
        val fixture = DemoFixture(
            schemaVersion = 1,
            synthetic = true,
            generatedFrom = "test",
            baseDate = "2026-01-03",
            source = SourceInfo(label = "synthetic", attributionNotice = "notice"),
            days = listOf(
                DemoDay(date = "2026-01-01", steps = 0, restingHeartRateBpm = 60),
                DemoDay(date = "2026-01-03", steps = 300, restingHeartRateBpm = 0),
            ),
        )
        val seven = metricComparisons(fixture, "2026-01-03", ComparisonMetric.STEPS).single { it.windowDays == 7 }
        assertEquals(150.0, seven.average!!, 0.0)
        assertEquals(2, seven.measuredCount)
        assertEquals(0, seven.missingValueCount)
        assertEquals(1, seven.missingDayCount)
        assertEquals(4, seven.outsideCoverageCount)
        assertEquals(0, seven.invalidCount)

        val two = metricComparisons(fixture, "2026-01-03", ComparisonMetric.STEPS).single { it.windowDays == 2 }
        assertEquals(300.0, two.average!!, 0.0)
        assertEquals(1, two.measuredCount)
        assertEquals(1, two.missingDayCount)
        val restingZero = metricComparisons(fixture, "2026-01-03", ComparisonMetric.RESTING_HR).single { it.windowDays == 2 }
        assertEquals(0.0, restingZero.average!!, 0.0)
        assertEquals(1, restingZero.measuredCount)

        val invalidFixture = fixture.copy(
            baseDate = "2026-01-04",
            days = fixture.days + DemoDay(date = "2026-01-04", steps = -1),
        )
        val invalid = metricComparisons(invalidFixture, "2026-01-04", ComparisonMetric.STEPS).single { it.windowDays == 2 }
        assertEquals(300.0, invalid.average!!, 0.0)
        assertEquals(1, invalid.measuredCount)
        assertEquals(1, invalid.invalidCount)

        val nullValueFixture = invalidFixture.copy(days = invalidFixture.days.dropLast(1) + DemoDay(date = "2026-01-04"))
        val missingValue = metricComparisons(nullValueFixture, "2026-01-04", ComparisonMetric.STEPS).single { it.windowDays == 2 }
        assertEquals(1, missingValue.missingValueCount)
        assertEquals(0, missingValue.missingDayCount)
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
        generatedFrom: String = "test",
        attributionNotice: String = "notice",
        days: String = """[{"date":"2026-01-02"}]""",
    ): String = """{"schemaVersion":$schemaVersion,"synthetic":$synthetic,"generatedFrom":"$generatedFrom","baseDate":"$baseDate","source":{"label":"$sourceLabel","attributionNotice":"$attributionNotice"},"days":$days}"""

}
