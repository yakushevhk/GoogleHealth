package dev.yakushevhk.healthcanvas

import dev.yakushevhk.healthcanvas.data.FixtureMode
import dev.yakushevhk.healthcanvas.data.LoadResult
import dev.yakushevhk.healthcanvas.data.SyntheticFixtureRepository
import kotlinx.coroutines.async
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.io.InputStream
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong

@OptIn(ExperimentalCoroutinesApi::class)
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
    fun staleFailureCannotOverwriteNewerSuccessfulLoad() = runTest {
        val invalid = raw.replace("\"synthetic\": true", "\"synthetic\": false")
        val bytes = invalid.toByteArray(Charsets.UTF_8)
        val readStarted = CountDownLatch(1)
        val releaseRead = CountDownLatch(1)
        val blockingInvalidStream = object : InputStream() {
            private var index = 0
            override fun read(): Int {
                val one = ByteArray(1)
                val count = read(one, 0, 1)
                return if (count <= 0) count else one[0].toInt() and 0xff
            }
            override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
                readStarted.countDown()
                if (!releaseRead.await(5, TimeUnit.SECONDS)) return -1
                if (index >= bytes.size) return -1
                val count = minOf(length, bytes.size - index)
                bytes.copyInto(buffer, offset, index, index + count)
                index += count
                return count
            }
        }
        val repository = SyntheticFixtureRepository({ blockingInvalidStream }, latencyMillis = 50)
        val first = async { repository.load(FixtureMode.NORMAL) }
        advanceTimeBy(60)
        runCurrent()
        val readWasReached = readStarted.await(3, TimeUnit.SECONDS)
        if (!readWasReached) {
            releaseRead.countDown()
            assertTrue("fixture read did not start", false)
        }

        val generationField = SyntheticFixtureRepository::class.java.getDeclaredField("generation")
        generationField.isAccessible = true
        (generationField.get(repository) as AtomicLong).incrementAndGet()
        releaseRead.countDown()

        assertEquals(LoadResult.Stale, first.await())
    }

    @Test
    fun laterMalformedBytesDoNotOverwritePreviouslyValidCachedFixture() = runTest {
        var source = raw.toByteArray(Charsets.UTF_8)
        val repository = SyntheticFixtureRepository({ source.inputStream() }, latencyMillis = 0)
        val first = repository.load(FixtureMode.NORMAL)
        assertTrue(first is LoadResult.Success)
        source = source.copyOf().also { it[10] = 0xFF.toByte() }
        val second = repository.load(FixtureMode.NORMAL)
        assertTrue(second is LoadResult.Success)
        assertTrue((second as LoadResult.Success).fixture.synthetic)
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
