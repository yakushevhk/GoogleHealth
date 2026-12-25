package dev.yakushevhk.healthcanvas.data

import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.time.Instant
import java.time.LocalDate
import java.nio.ByteBuffer
import java.nio.charset.CodingErrorAction
import java.util.concurrent.atomic.AtomicLong
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

private const val SUPPORTED_SCHEMA_VERSION = 1
private const val MAX_FIXTURE_BYTES = 1_000_000
private const val MAX_DAYS = 62
private const val MAX_SLEEP_STAGES = 48
private const val MAX_EXERCISES_PER_DAY = 24
private const val MAX_STRING_CHARS = 512
private const val MAX_JSON_DEPTH = 4
private const val MAX_JSON_ENTRIES = 32
private const val MAX_JSON_ARRAY_ITEMS = 128
private const val MAX_JSON_TOKENS = 20_000
private const val MAX_PRE_DECODE_DEPTH = 12
private const val MIN_SCHEMA_YEAR = 2000
private const val MAX_SCHEMA_YEAR = 2100

/** Sanitized fixture-contract failure. Messages name the invalid category only;
 * they never include raw fixture payloads or user data. */
class FixtureValidationException(message: String) : IllegalArgumentException(message)

private val exactSafeFixtureErrors = setOf(
    "duplicate JSON object key",
    "duplicate civil date in fixture",
    "empty synthetic fixture",
    "exercise civil date does not match containing day",
    "exercise list exceeds limit",
    "exercise metric value exceeds limit",
    "exercise metrics exceed array limit",
    "exercise metrics exceed limit",
    "exercise metrics exceed nesting limit",
    "exercise metrics exceed object limit",
    "fixture base date does not match final civil date",
    "fixture civil dates are not sorted",
    "fixture is not synthetic",
    "invalid civil date in fixture",
    "invalid exercise civil date",
    "invalid exercise duration",
    "invalid fixture base date",
    "invalid measurement timestamp",
    "invalid source UTC offset",
    "invalid source sync timestamp",
    "invalid synthetic fixture encoding",
    "malformed synthetic fixture JSON",
    "malformed synthetic fixture data",
    "negative timed measurement interval",
    "overlapping sleep stages",
    "sleep stage outside session bounds",
    "sleep-stage list exceeds limit",
    "synthetic fixture array exceeds item limit",
    "synthetic fixture day list exceeds limit",
    "synthetic fixture error state",
    "synthetic fixture exceeds nesting limit",
    "synthetic fixture exceeds size limit",
    "synthetic fixture exceeds token budget",
    "synthetic fixture load failure",
    "synthetic fixture object exceeds entry limit",
    "synthetic fixture string exceeds limit",
    "stale synthetic fixture response",
    "unsupported synthetic fixture schema",
)

private val fixtureValidationLabels = setOf(
    "generated-from field",
    "source label",
    "paired-device label",
    "source sync timestamp",
    "source attribution",
    "step count",
    "distance",
    "active energy",
    "total energy",
    "average heart rate",
    "minimum heart rate",
    "maximum heart rate",
    "resting heart rate",
    "heart-rate variability",
    "oxygen saturation",
    "respiratory rate",
    "weight",
    "sleep start timestamp",
    "sleep end timestamp",
    "sleep start offset",
    "sleep end offset",
    "sleep duration",
    "awake duration",
    "sleep-period duration",
    "sleep-stage type",
    "sleep-stage start timestamp",
    "sleep-stage end timestamp",
    "sleep-stage duration",
    "exercise date",
    "exercise type",
    "exercise name",
    "exercise start timestamp",
    "exercise end timestamp",
    "exercise start offset",
    "exercise end offset",
    "exercise duration",
    "exercise metric key",
)

/** Keeps repository categories useful while making the ViewModel boundary fail
 * closed for arbitrary future implementations whose errors might contain payloads. */
fun sanitizeFixtureErrorMessage(message: String?): String {
    if (message == null) return "invalid synthetic fixture"
    if (message in exactSafeFixtureErrors) return message
    val templated = fixtureValidationLabels.any { label ->
        message == "invalid $label" || message == "negative $label" ||
            message == "oversized $label" || message == "missing $label"
    }
    return if (templated) message else "invalid synthetic fixture"
}

object FixtureCodec {
    private val json = Json {
        // Forward-compatible unknown-field policy: structurally valid unknown fields are
        // ignored, while schemaVersion remains strict and duplicate keys fail closed.
        ignoreUnknownKeys = true
        explicitNulls = false
    }

    fun parse(raw: String): DemoFixture {
        if (raw.isBlank()) throw FixtureValidationException("empty synthetic fixture")
        if (raw.toByteArray(Charsets.UTF_8).size > MAX_FIXTURE_BYTES) {
            throw FixtureValidationException("synthetic fixture exceeds size limit")
        }
        JsonStructureScanner.scan(raw)
        val decoded = try {
            json.decodeFromString(DemoFixture.serializer(), raw)
        } catch (_: SerializationException) {
            throw FixtureValidationException("malformed synthetic fixture JSON")
        } catch (_: IllegalArgumentException) {
            throw FixtureValidationException("malformed synthetic fixture data")
        }
        validateFixture(decoded)
        return decoded
    }

    fun parse(bytes: ByteArray): DemoFixture {
        if (bytes.isEmpty()) throw FixtureValidationException("empty synthetic fixture")
        if (bytes.size > MAX_FIXTURE_BYTES) throw FixtureValidationException("synthetic fixture exceeds size limit")
        return parse(decodeUtf8(bytes))
    }

    private fun decodeUtf8(bytes: ByteArray): String {
        val decoder = Charsets.UTF_8.newDecoder()
            .onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT)
        return try {
            decoder.decode(ByteBuffer.wrap(bytes)).toString()
        } catch (_: Exception) {
            throw FixtureValidationException("invalid synthetic fixture encoding")
        }
    }

    fun readBounded(input: InputStream): ByteArray {
        input.use { stream ->
            val output = ByteArrayOutputStream()
            val buffer = ByteArray(8192)
            var total = 0
            while (true) {
                val count = stream.read(buffer)
                if (count < 0) break
                total += count
                if (total > MAX_FIXTURE_BYTES) throw FixtureValidationException("synthetic fixture exceeds size limit")
                output.write(buffer, 0, count)
            }
            return output.toByteArray()
        }
    }

    fun transform(fixture: DemoFixture, mode: FixtureMode): DemoFixture = when (mode) {
        FixtureMode.NORMAL -> fixture
        FixtureMode.EMPTY -> fixture.copy(days = emptyList())
        FixtureMode.ZERO -> fixture.copy(days = fixture.days.map { day ->
            day.copy(
                steps = day.steps?.let { 0 },
                distanceMillimeters = day.distanceMillimeters?.let { 0L },
                activeCaloriesKcal = day.activeCaloriesKcal?.let { 0 },
                totalCaloriesKcal = day.totalCaloriesKcal?.let { 0 },
                heartRateAverageBpm = day.heartRateAverageBpm?.let { 0 },
                heartRateMinBpm = day.heartRateMinBpm?.let { 0 },
                heartRateMaxBpm = day.heartRateMaxBpm?.let { 0 },
                restingHeartRateBpm = day.restingHeartRateBpm?.let { 0 },
                hrvRmssdMs = day.hrvRmssdMs?.let { 0 },
                oxygenSaturationPercent = day.oxygenSaturationPercent?.let { 0.0 },
                respiratoryRateBreathsPerMinute = day.respiratoryRateBreathsPerMinute?.let { 0.0 },
                weightKilograms = day.weightKilograms?.let { 0.0 },
                sleep = null,
                exercise = emptyList(),
            )
        })
        FixtureMode.PARTIAL -> fixture.copy(days = fixture.days.mapIndexed { dayIndex, day ->
            day.copy(
                sleep = day.sleep?.copy(
                    minutesAwake = if (dayIndex % 2 == 0) null else day.sleep.minutesAwake,
                    stages = day.sleep.stages.mapIndexed { stageIndex, stage ->
                        if (stageIndex % 2 == 1) stage.copy(minutes = null) else stage
                    },
                ),
                exercise = day.exercise.mapIndexed { exerciseIndex, session ->
                    if (exerciseIndex == 0) {
                        session.copy(
                            activeDuration = null,
                            endTime = null,
                            metrics = session.metrics - "distanceMillimeters",
                        )
                    } else session
                },
            )
        })
        FixtureMode.SPARSE -> fixture.copy(days = fixture.days.filterIndexed { index, _ -> index % 4 != 1 || index == fixture.days.lastIndex }.mapIndexed { index, day ->
            if (index % 3 == 0) {
                day.copy(steps = null, restingHeartRateBpm = null, hrvRmssdMs = null)
            } else day
        })
        FixtureMode.OFFSET -> fixture.copy(days = fixture.days.mapIndexed { dayIndex, day ->
            val offset = if (dayIndex % 2 == 0) "-18000s" else "3600s"
            day.copy(
                sleep = day.sleep?.copy(
                    startTime = day.sleep.startTime?.removeSuffix("Z"),
                    endTime = day.sleep.endTime?.removeSuffix("Z"),
                    startUtcOffset = offset,
                    endUtcOffset = offset,
                    stages = day.sleep.stages.map { stage ->
                        stage.copy(startTime = stage.startTime?.removeSuffix("Z"), endTime = stage.endTime?.removeSuffix("Z"))
                    },
                ),
                exercise = day.exercise.map { session ->
                    session.copy(
                        startTime = session.startTime?.removeSuffix("Z"),
                        endTime = session.endTime?.removeSuffix("Z"),
                        startUtcOffset = offset,
                        endUtcOffset = offset,
                    )
                },
            )
        })
        FixtureMode.EDGE_SLEEP -> fixture.copy(days = fixture.days.mapIndexed { index, day ->
            if (index != fixture.days.lastIndex || day.sleep == null) {
                day
            } else {
                val epoch = Instant.parse("2026-01-01T21:00:00Z")
                val types = listOf("LIGHT", "DEEP", "REM", "OUT_OF_BED", "UNKNOWN_KIND")
                val timed = (0 until 45).map { stageIndex ->
                    val start = epoch.plusSeconds((30 + stageIndex * 10) * 60L)
                    SleepStage(
                        type = types[stageIndex % types.size],
                        startTime = start.toString(),
                        endTime = start.plusSeconds(240L).toString(),
                        minutes = if (stageIndex == 10) null else 4,
                    )
                }
                val zeroStart = epoch.plusSeconds(20 * 60L)
                day.copy(sleep = day.sleep.copy(
                    startTime = "2026-01-01T22:00:00",
                    endTime = "2026-01-02T07:00:00",
                    startUtcOffset = "3600s",
                    endUtcOffset = "7200s",
                    minutesAwake = null,
                    stages = timed + listOf(
                        SleepStage(type = "REM", startTime = zeroStart.toString(), endTime = zeroStart.toString(), minutes = 0),
                        SleepStage(type = "LIGHT", startTime = null, endTime = null, minutes = null),
                        SleepStage(type = "DEEP", startTime = null, endTime = null, minutes = null),
                    ),
                ))
            }
        })
        FixtureMode.OVERLAP -> fixture.copy(days = fixture.days.mapIndexed { index, day ->
            val sleep = day.sleep
            if (index != fixture.days.lastIndex || sleep == null || sleep.stages.size < 2) {
                day
            } else {
                val first = sleep.stages.first()
                val second = sleep.stages[1].copy(startTime = first.startTime)
                day.copy(sleep = sleep.copy(stages = listOf(first, second) + sleep.stages.drop(2)))
            }
        })
        FixtureMode.ERROR -> error("ERROR is represented as a load failure, not a transformed fixture")
    }

    fun validateTransformed(fixture: DemoFixture) = validateFixture(fixture)

    private fun validateFixture(fixture: DemoFixture) {
        if (fixture.schemaVersion != SUPPORTED_SCHEMA_VERSION) throw FixtureValidationException("unsupported synthetic fixture schema")
        if (!fixture.synthetic) throw FixtureValidationException("fixture is not synthetic")
        validateRequiredString(fixture.generatedFrom, "generated-from field")
        validateRequiredString(fixture.source.label, "source label")
        validateString(fixture.source.pairedDevice, "paired-device label")
        validateString(fixture.source.lastSyncTime, "source sync timestamp")
        if (fixture.source.lastSyncTime != null && parseDateTimeMillis(fixture.source.lastSyncTime) == null) {
            throw FixtureValidationException("invalid source sync timestamp")
        }
        validateRequiredString(fixture.source.attributionNotice, "source attribution")
        parseSchemaCivilDate(fixture.baseDate) ?: throw FixtureValidationException("invalid fixture base date")
        if (fixture.days.size > MAX_DAYS) throw FixtureValidationException("synthetic fixture day list exceeds limit")

        val seenDates = mutableSetOf<LocalDate>()
        var previousDate: LocalDate? = null
        fixture.days.forEach { day ->
            val civilDate = parseSchemaCivilDate(day.date) ?: throw FixtureValidationException("invalid civil date in fixture")
            if (!seenDates.add(civilDate)) throw FixtureValidationException("duplicate civil date in fixture")
            if (previousDate?.isBefore(civilDate) == false) throw FixtureValidationException("fixture civil dates are not sorted")
            previousDate = civilDate
            validateDay(day)
        }
        if (fixture.days.isNotEmpty() && fixture.baseDate != fixture.days.last().date) {
            throw FixtureValidationException("fixture base date does not match final civil date")
        }
    }

    private fun validateDay(day: DemoDay) {
        requireNonNegative(day.steps, "step count")
        requireNonNegative(day.distanceMillimeters, "distance")
        requireNonNegative(day.activeCaloriesKcal, "active energy")
        requireNonNegative(day.totalCaloriesKcal, "total energy")
        requireNonNegative(day.heartRateAverageBpm, "average heart rate")
        requireNonNegative(day.heartRateMinBpm, "minimum heart rate")
        requireNonNegative(day.heartRateMaxBpm, "maximum heart rate")
        requireNonNegative(day.restingHeartRateBpm, "resting heart rate")
        requireNonNegative(day.hrvRmssdMs, "heart-rate variability")
        requireNonNegative(day.oxygenSaturationPercent, "oxygen saturation")
        requireNonNegative(day.respiratoryRateBreathsPerMinute, "respiratory rate")
        requireNonNegative(day.weightKilograms, "weight")
        day.sleep?.let(::validateSleep)
        if (day.exercise.size > MAX_EXERCISES_PER_DAY) throw FixtureValidationException("exercise list exceeds limit")
        day.exercise.forEach { validateExercise(it, day.date) }
    }

    private fun validateSleep(sleep: SleepSession) {
        validateString(sleep.startTime, "sleep start timestamp")
        validateString(sleep.endTime, "sleep end timestamp")
        validateString(sleep.startUtcOffset, "sleep start offset")
        validateString(sleep.endUtcOffset, "sleep end offset")
        validateOffset(sleep.startUtcOffset)
        validateOffset(sleep.endUtcOffset)
        requireNonNegative(sleep.minutesAsleep, "sleep duration")
        requireNonNegative(sleep.minutesAwake, "awake duration")
        requireNonNegative(sleep.minutesInSleepPeriod, "sleep-period duration")
        validateTimedPair(sleep.startTime, sleep.endTime, sleep.startUtcOffset, sleep.endUtcOffset ?: sleep.startUtcOffset)
        if (sleep.stages.size > MAX_SLEEP_STAGES) throw FixtureValidationException("sleep-stage list exceeds limit")
        sleep.stages.forEach { stage ->
            validateString(stage.type, "sleep-stage type")
            validateString(stage.startTime, "sleep-stage start timestamp")
            validateString(stage.endTime, "sleep-stage end timestamp")
            requireNonNegative(stage.minutes, "sleep-stage duration")
            validateTimedPair(stage.startTime, stage.endTime, sleep.startUtcOffset, sleep.endUtcOffset ?: sleep.startUtcOffset)
        }
        val sessionStart = sleep.startTime?.let { parseDateTimeMillis(it, sleep.startUtcOffset) }
        val sessionEnd = sleep.endTime?.let { parseDateTimeMillis(it, sleep.endUtcOffset ?: sleep.startUtcOffset) }
        val positiveTimedStages = sleep.stages.mapNotNull { stage ->
            val start = stage.startTime?.let { parseDateTimeMillis(it, sleep.startUtcOffset) }
            val end = stage.endTime?.let { parseDateTimeMillis(it, sleep.endUtcOffset ?: sleep.startUtcOffset) }
            if (start == null || end == null || end <= start) null else start to end
        }.sortedBy { it.first }
        if (sessionStart != null && sessionEnd != null && sessionEnd > sessionStart) {
            positiveTimedStages.forEach { (start, end) ->
                if (start < sessionStart || end > sessionEnd) {
                    throw FixtureValidationException("sleep stage outside session bounds")
                }
            }
        }
        positiveTimedStages.zipWithNext().forEach { (previous, next) ->
            if (next.first < previous.second) throw FixtureValidationException("overlapping sleep stages")
        }
    }

    private fun validateExercise(session: ExerciseSession, containingDate: String) {
        validateString(session.date, "exercise date")
        validateString(session.type, "exercise type")
        validateString(session.name, "exercise name")
        validateString(session.startTime, "exercise start timestamp")
        validateString(session.endTime, "exercise end timestamp")
        validateString(session.startUtcOffset, "exercise start offset")
        validateString(session.endUtcOffset, "exercise end offset")
        validateString(session.activeDuration, "exercise duration")
        session.date?.let {
            parseSchemaCivilDate(it) ?: throw FixtureValidationException("invalid exercise civil date")
            if (it != containingDate) throw FixtureValidationException("exercise civil date does not match containing day")
        }
        validateOffset(session.startUtcOffset)
        validateOffset(session.endUtcOffset)
        validateTimedPair(session.startTime, session.endTime, session.startUtcOffset, session.endUtcOffset ?: session.startUtcOffset)
        if (session.activeDuration != null && session.durationMinutes == null) {
            throw FixtureValidationException("invalid exercise duration")
        }
        if (session.metrics.size > MAX_JSON_ENTRIES) throw FixtureValidationException("exercise metrics exceed limit")
        session.metrics.forEach { (key, value) ->
            validateString(key, "exercise metric key", 128)
            validateJsonValue(value)
        }
    }

    private fun validateTimedPair(start: String?, end: String?, startOffset: String?, endOffset: String?) {
        val startMs = start?.let {
            parseDateTimeMillis(it, startOffset) ?: throw FixtureValidationException("invalid measurement timestamp")
        }
        val endMs = end?.let {
            parseDateTimeMillis(it, endOffset ?: startOffset) ?: throw FixtureValidationException("invalid measurement timestamp")
        }
        if (startMs != null && endMs != null && endMs < startMs) {
            throw FixtureValidationException("negative timed measurement interval")
        }
    }

    private fun validateOffset(offset: String?) {
        if (offset != null && parseUtcOffset(offset) == null) throw FixtureValidationException("invalid source UTC offset")
    }

    private fun validateJsonValue(value: JsonElement, depth: Int = 0) {
        if (depth > MAX_JSON_DEPTH) throw FixtureValidationException("exercise metrics exceed nesting limit")
        when (value) {
            is JsonObject -> {
                if (value.size > MAX_JSON_ENTRIES) throw FixtureValidationException("exercise metrics exceed object limit")
                value.forEach { (key, child) ->
                    validateString(key, "exercise metric key", 128)
                    validateJsonValue(child, depth + 1)
                }
            }
            is JsonArray -> {
                if (value.size > MAX_JSON_ARRAY_ITEMS) throw FixtureValidationException("exercise metrics exceed array limit")
                value.forEach { validateJsonValue(it, depth + 1) }
            }
            is JsonPrimitive -> {
                val limit = if (value.isString) MAX_STRING_CHARS else 128
                if (value.content.length > limit) throw FixtureValidationException("exercise metric value exceeds limit")
            }
        }
    }

    private fun parseSchemaCivilDate(value: String): LocalDate? {
        if (!Regex("\\d{4}-\\d{2}-\\d{2}").matches(value)) return null
        val parsed = runCatching { LocalDate.parse(value) }.getOrNull() ?: return null
        return parsed.takeIf { it.year in MIN_SCHEMA_YEAR..MAX_SCHEMA_YEAR }
    }

    private fun validateString(value: String?, label: String, limit: Int = MAX_STRING_CHARS) {
        if ((value?.length ?: 0) > limit) throw FixtureValidationException("oversized $label")
    }

    private fun validateRequiredString(value: String, label: String, limit: Int = MAX_STRING_CHARS) {
        validateString(value, label, limit)
        if (value.isBlank()) throw FixtureValidationException("missing $label")
    }

    private fun requireNonNegative(value: Int?, label: String) {
        if (value != null && value < 0) throw FixtureValidationException("negative $label")
    }

    private fun requireNonNegative(value: Long?, label: String) {
        if (value != null && value < 0L) throw FixtureValidationException("negative $label")
    }

    private fun requireNonNegative(value: Double?, label: String) {
        if (value != null && (value.isNaN() || value.isInfinite() || value < 0.0)) {
            throw FixtureValidationException("invalid $label")
        }
    }
}

/** Small deterministic JSON scanner run before materializing the fixture model.
 * It enforces byte-independent structural limits, rejects duplicate object keys
 * and reports categories only; it never copies input payloads into errors. */
private object JsonStructureScanner {
    fun scan(input: String) {
        val scanner = Scanner(input)
        scanner.skipWhitespace()
        scanner.readValue(1)
        scanner.skipWhitespace()
        if (!scanner.atEnd()) throw FixtureValidationException("malformed synthetic fixture JSON")
    }

    private class Scanner(private val input: String) {
        private var index = 0
        private var tokens = 0

        fun atEnd(): Boolean = index >= input.length

        fun skipWhitespace() {
            while (!atEnd() && input[index] in arrayOf(' ', '\n', '\r', '\t')) index++
        }

        fun readValue(depth: Int) {
            if (depth > MAX_PRE_DECODE_DEPTH) throw FixtureValidationException("synthetic fixture exceeds nesting limit")
            if (atEnd()) malformed()
            countToken()
            when (input[index]) {
                '{' -> readObject(depth)
                '[' -> readArray(depth)
                '"' -> readString()
                't' -> readLiteral("true")
                'f' -> readLiteral("false")
                'n' -> readLiteral("null")
                '-', in '0'..'9' -> readNumber()
                else -> malformed()
            }
        }

        private fun countToken() {
            tokens++
            if (tokens > MAX_JSON_TOKENS) throw FixtureValidationException("synthetic fixture exceeds token budget")
        }

        private fun readObject(depth: Int) {
            index++
            skipWhitespace()
            if (!atEnd() && input[index] == '}') {
                index++
                return
            }
            val keys = mutableSetOf<String>()
            var entries = 0
            while (true) {
                entries++
                if (entries > MAX_JSON_ENTRIES) throw FixtureValidationException("synthetic fixture object exceeds entry limit")
                if (atEnd() || input[index] != '"') malformed()
                val key = readString()
                countToken()
                if (!keys.add(key)) throw FixtureValidationException("duplicate JSON object key")
                skipWhitespace()
                if (atEnd() || input[index] != ':') malformed()
                index++
                skipWhitespace()
                readValue(depth + 1)
                skipWhitespace()
                if (atEnd()) malformed()
                when (input[index]) {
                    ',' -> {
                        index++
                        skipWhitespace()
                    }
                    '}' -> {
                        index++
                        return
                    }
                    else -> malformed()
                }
            }
        }

        private fun readArray(depth: Int) {
            index++
            skipWhitespace()
            if (!atEnd() && input[index] == ']') {
                index++
                return
            }
            var items = 0
            while (true) {
                items++
                if (items > MAX_JSON_ARRAY_ITEMS) throw FixtureValidationException("synthetic fixture array exceeds item limit")
                readValue(depth + 1)
                skipWhitespace()
                if (atEnd()) malformed()
                when (input[index]) {
                    ',' -> {
                        index++
                        skipWhitespace()
                    }
                    ']' -> {
                        index++
                        return
                    }
                    else -> malformed()
                }
            }
        }

        private fun readString(): String {
            index++
            val value = StringBuilder()
            while (!atEnd()) {
                val char = input[index++]
                when {
                    char == '"' -> return value.toString()
                    char == '\\' -> {
                        if (atEnd()) malformed()
                        val escaped = input[index++]
                        when (escaped) {
                            '"' -> value.append('"')
                            '\\' -> value.append('\\')
                            '/' -> value.append('/')
                            'b' -> value.append('\b')
                            'f' -> value.append('\u000C')
                            'n' -> value.append('\n')
                            'r' -> value.append('\r')
                            't' -> value.append('\t')
                            'u' -> {
                                if (index + 4 > input.length) malformed()
                                val hex = input.substring(index, index + 4)
                                if (!hex.all { it in '0'..'9' || it in 'a'..'f' || it in 'A'..'F' }) malformed()
                                value.append(hex.toInt(16).toChar())
                                index += 4
                            }
                            else -> malformed()
                        }
                    }
                    char < '\u0020' -> malformed()
                    else -> value.append(char)
                }
                if (value.length > MAX_STRING_CHARS) throw FixtureValidationException("synthetic fixture string exceeds limit")
            }
            malformed()
        }

        private fun readLiteral(literal: String) {
            if (!input.startsWith(literal, index)) malformed()
            index += literal.length
        }

        private fun readNumber() {
            if (!atEnd() && input[index] == '-') index++
            if (atEnd()) malformed()
            when (input[index]) {
                '0' -> index++
                in '1'..'9' -> {
                    index++
                    while (!atEnd() && input[index].isDigit()) index++
                }
                else -> malformed()
            }
            if (!atEnd() && input[index] == '.') {
                index++
                if (atEnd() || !input[index].isDigit()) malformed()
                while (!atEnd() && input[index].isDigit()) index++
            }
            if (!atEnd() && (input[index] == 'e' || input[index] == 'E')) {
                index++
                if (!atEnd() && (input[index] == '+' || input[index] == '-')) index++
                if (atEnd() || !input[index].isDigit()) malformed()
                while (!atEnd() && input[index].isDigit()) index++
            }
        }

        private fun malformed(): Nothing = throw FixtureValidationException("malformed synthetic fixture JSON")
    }
}

sealed interface LoadResult {
    data class Success(val fixture: DemoFixture) : LoadResult
    data object Stale : LoadResult
    data class Failure(val message: String) : LoadResult
}

interface HealthRepository {
    suspend fun load(mode: FixtureMode): LoadResult
}

/** Offline-only repository boundary. A future live implementation must be a
 * tenant-bound authenticated TLS gateway client; no such connector exists here. */
class SyntheticFixtureRepository(
    private val openAsset: () -> InputStream,
    private val latencyMillis: Long = 12,
) : HealthRepository {
    private val generation = AtomicLong(0)
    @Volatile private var cached: DemoFixture? = null

    override suspend fun load(mode: FixtureMode): LoadResult {
        val token = generation.incrementAndGet()
        delay(latencyMillis)
        if (token != generation.get()) return LoadResult.Stale
        if (mode == FixtureMode.ERROR) return LoadResult.Failure("synthetic fixture error state")
        return withContext(Dispatchers.IO) {
            try {
                val base = cached ?: FixtureCodec.parse(FixtureCodec.readBounded(openAsset())).also { cached = it }
                if (token != generation.get()) LoadResult.Stale else LoadResult.Success(FixtureCodec.transform(base, mode).also(FixtureCodec::validateTransformed))
            } catch (error: CancellationException) {
                throw error
            } catch (error: FixtureValidationException) {
                if (token != generation.get()) LoadResult.Stale else LoadResult.Failure(error.message ?: "invalid synthetic fixture")
            } catch (_: Exception) {
                if (token != generation.get()) LoadResult.Stale else LoadResult.Failure("synthetic fixture load failure")
            }
        }
    }
}

class StaleResponseGuard {
    private val generation = AtomicLong(0)
    fun begin(): Long = generation.incrementAndGet()
    fun isCurrent(token: Long): Boolean = token == generation.get()
}
