package dev.yakushevhk.healthcanvas

import dev.yakushevhk.healthcanvas.data.FixtureMode
import dev.yakushevhk.healthcanvas.data.LoadResult
import dev.yakushevhk.healthcanvas.data.SyntheticFixtureRepository
import kotlinx.coroutines.async
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class RepositoryTest {
    private val raw: String = File("src/main/assets/synthetic-demo.json").readText()
    private fun repository(latencyMillis: Long = 0, source: String = raw) =
        SyntheticFixtureRepository({ source.byteInputStream() }, latencyMillis = latencyMillis)

    @Test
    fun repositoryParsesBundledFixtureWithoutNetworkPermission() = runTest {
        val result = repository().load(FixtureMode.NORMAL)
        assertTrue(result is LoadResult.Success)
        assertTrue((result as LoadResult.Success).fixture.synthetic)
    }

    @Test
    fun staleInFlightResponseCannotOverwriteNewerLoad() = runTest {
        val repository = repository(latencyMillis = 80)
        val first = async { repository.load(FixtureMode.NORMAL) }
        val second = async { repository.load(FixtureMode.NORMAL) }
        assertEquals(LoadResult.Stale, first.await())
        assertTrue(second.await() is LoadResult.Success)
    }

    @Test
    fun emptyModeReturnsEmptyDaysAsARecoverableFixtureState() = runTest {
        val result = repository().load(FixtureMode.EMPTY)
        assertTrue(result is LoadResult.Success)
        assertTrue((result as LoadResult.Success).fixture.days.isEmpty())
    }

    @Test
    fun repositoryRejectsNonSyntheticFixtureAsRecoverableError() = runTest {
        val invalid = raw.replace("\"synthetic\": true", "\"synthetic\": false")
        val result = repository(source = invalid).load(FixtureMode.NORMAL)
        assertTrue(result is LoadResult.Failure)
    }
}
