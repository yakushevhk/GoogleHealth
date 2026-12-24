package dev.yakushevhk.healthcanvas.data

import java.io.InputStream
import java.util.concurrent.atomic.AtomicLong
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json

object FixtureCodec {
    private val json = Json {
        ignoreUnknownKeys = true
        explicitNulls = false
    }

    fun parse(raw: String): DemoFixture = json.decodeFromString(DemoFixture.serializer(), raw)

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
        FixtureMode.ERROR -> error("ERROR is represented as a load failure, not a transformed fixture")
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
                val base = cached ?: openAsset().bufferedReader().use { it.readText() }.let(FixtureCodec::parse).also { cached = it }
                if (!base.synthetic) error("fixture is not marked synthetic")
                if (token != generation.get()) LoadResult.Stale else LoadResult.Success(FixtureCodec.transform(base, mode))
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                LoadResult.Failure(error.message ?: "fixture parse failure")
            }
        }
    }
}

class StaleResponseGuard {
    private val generation = AtomicLong(0)
    fun begin(): Long = generation.incrementAndGet()
    fun isCurrent(token: Long): Boolean = token == generation.get()
}
