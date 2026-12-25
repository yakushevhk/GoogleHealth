package dev.yakushevhk.healthcanvas

import android.app.Application
import android.os.Looper
import androidx.test.core.app.ApplicationProvider
import dev.yakushevhk.healthcanvas.data.DemoFixture
import dev.yakushevhk.healthcanvas.data.FixtureCodec
import dev.yakushevhk.healthcanvas.data.FixtureMode
import dev.yakushevhk.healthcanvas.data.HealthRepository
import dev.yakushevhk.healthcanvas.data.LoadResult
import dev.yakushevhk.healthcanvas.data.RangeDays
import dev.yakushevhk.healthcanvas.data.SelectionStore
import dev.yakushevhk.healthcanvas.data.ThemeMode
import dev.yakushevhk.healthcanvas.data.UnitSystem
import dev.yakushevhk.healthcanvas.data.UserSelection
import dev.yakushevhk.healthcanvas.ui.HealthCanvasUiState
import dev.yakushevhk.healthcanvas.ui.HealthCanvasViewModel
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf

@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
class ViewModelConcurrencyTest {
    private val fixture: DemoFixture = FixtureCodec.parse(File("src/main/assets/synthetic-demo.json").readText())

    private class FakeRepository(private val fixture: DemoFixture) : HealthRepository {
        val requests = mutableListOf<FixtureMode>()
        var delays = mapOf<FixtureMode, Long>()
        var failing = setOf<FixtureMode>()
        var staleModes = setOf<FixtureMode>()

        override suspend fun load(mode: FixtureMode): LoadResult {
            requests += mode
            delay(delays[mode] ?: 0L)
            return when {
                mode in staleModes -> LoadResult.Stale
                mode in failing -> LoadResult.Failure("deterministic fake failure with synthetic payload marker")
                else -> LoadResult.Success(FixtureCodec.transform(fixture, mode))
            }
        }
    }

    private class FakeSelectionStore(initial: UserSelection = UserSelection()) : SelectionStore {
        private val flow = MutableStateFlow(initial)
        override val selection: Flow<UserSelection> = flow
        val writes = mutableListOf<UserSelection>()
        var failure: Throwable? = null
        var writeDelayMillis = 0L

        override suspend fun update(transform: (UserSelection) -> UserSelection) {
            if (writeDelayMillis > 0) delay(writeDelayMillis)
            val next = transform(flow.value)
            writes += next
            failure?.let { throw it }
            flow.value = next
        }

        fun emit(value: UserSelection) {
            flow.value = value
        }
    }



    private fun kotlinx.coroutines.test.TestScope.settle() {
        repeat(8) {
            advanceUntilIdle()
            shadowOf(Looper.getMainLooper()).idle()
            runCurrent()
        }
    }

    private fun statesSummary(states: List<HealthCanvasUiState>): String = states.takeLast(8).joinToString(" | ") {
        "mode=${it.fixtureMode},range=${it.range},theme=${it.theme},units=${it.units},loading=${it.loading},error=${it.error},days=${it.fixture?.days?.size}"
    }

    private class Harness(
        val viewModel: HealthCanvasViewModel,
        val repository: FakeRepository,
        val store: FakeSelectionStore,
        val states: MutableList<HealthCanvasUiState>,
    )

    private suspend fun kotlinx.coroutines.test.TestScope.harness(
        repository: FakeRepository = FakeRepository(fixture),
        store: FakeSelectionStore = FakeSelectionStore(),
    ): Harness {
        val app = ApplicationProvider.getApplicationContext<Application>()
        val viewModel = HealthCanvasViewModel(app, repository, store)
        val states = mutableListOf<HealthCanvasUiState>()
        backgroundScope.launch { viewModel.uiState.collect { states.add(it) } }
        runCurrent()
        return Harness(viewModel, repository, store, states)
    }

    @Test
    fun rapidNormalEmptyErrorNormalLatestSuccessWins() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        Dispatchers.setMain(dispatcher)
        try {
            val harness = harness()
            settle()
            harness.repository.delays = mapOf(
                FixtureMode.EMPTY to 200L,
                FixtureMode.ERROR to 200L,
                FixtureMode.NORMAL to 20L,
            )
            harness.repository.failing = setOf(FixtureMode.ERROR)
            harness.viewModel.selectFixtureMode(FixtureMode.EMPTY)
            runCurrent()
            harness.viewModel.selectFixtureMode(FixtureMode.ERROR)
            runCurrent()
            harness.viewModel.selectFixtureMode(FixtureMode.NORMAL)
            settle()

            val state = harness.states.last()
            assertEquals(FixtureMode.NORMAL, state.fixtureMode)
            assertNull(state.error)
            assertTrue("fixtureMode=${state.fixtureMode} fixtureDays=${state.fixture?.days?.size} states=${statesSummary(harness.states)} writes=${harness.store.writes} requests=${harness.repository.requests}", state.fixture?.days?.isNotEmpty() == true)
        } finally {
            Dispatchers.resetMain()
        }
    }

    @Test
    fun staleFailureCannotEraseNewerSuccessfulSelection() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        Dispatchers.setMain(dispatcher)
        try {
            val harness = harness()
            settle()
            harness.repository.delays = mapOf(FixtureMode.ERROR to 150L, FixtureMode.NORMAL to 10L)
            harness.repository.failing = setOf(FixtureMode.ERROR)
            harness.viewModel.selectFixtureMode(FixtureMode.ERROR)
            runCurrent()
            harness.viewModel.selectFixtureMode(FixtureMode.NORMAL)
            settle()

            val state = harness.states.last()
            assertEquals(FixtureMode.NORMAL, state.fixtureMode)
            assertNull(state.error)
            assertNotNull(state.fixture)
        } finally {
            Dispatchers.resetMain()
        }
    }

    @Test
    fun latestFailureIsDistinctAndNormalRetryIsDeterministic() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        Dispatchers.setMain(dispatcher)
        try {
            val harness = harness()
            settle()
            harness.repository.failing = setOf(FixtureMode.ERROR)
            harness.viewModel.selectFixtureMode(FixtureMode.ERROR)
            settle()
            assertEquals("invalid synthetic fixture", harness.states.last().error)
            assertNull(harness.states.last().fixture)
            assertTrue(!harness.states.last().loading)

            harness.viewModel.selectFixtureMode(FixtureMode.NORMAL)
            settle()
            assertNull(harness.states.last().error)
            assertTrue(harness.states.last().fixture?.days?.isNotEmpty() == true)
        } finally {
            Dispatchers.resetMain()
        }
    }

    @Test
    fun currentStaleResponseIsExplicitErrorNotPerpetualLoadingAndCanRecover() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        Dispatchers.setMain(dispatcher)
        try {
            val harness = harness()
            settle()
            harness.repository.staleModes = setOf(FixtureMode.EMPTY)
            harness.viewModel.selectFixtureMode(FixtureMode.EMPTY)
            settle()

            val stale = harness.states.last()
            assertTrue(!stale.loading)
            assertEquals("stale synthetic fixture response", stale.error)
            assertNull(stale.fixture)

            harness.repository.staleModes = emptySet()
            harness.viewModel.selectFixtureMode(FixtureMode.NORMAL)
            settle()
            assertNull(harness.states.last().error)
            assertTrue(harness.states.last().fixture?.days?.isNotEmpty() == true)
        } finally {
            Dispatchers.resetMain()
        }
    }

    @Test
    fun explicitSettingsRetryPersistsLatestSnapshotAndClearsOnlyAfterSuccess() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        Dispatchers.setMain(dispatcher)
        try {
            val harness = harness()
            settle()
            harness.store.failure = IllegalStateException("deterministic write failure with local path")
            harness.viewModel.selectTheme(ThemeMode.DARK)
            settle()
            assertEquals("settings write failure", harness.states.last().settingsError)
            val writesAfterFailure = harness.store.writes.size

            harness.viewModel.retrySettingsPersistence()
            settle()
            assertEquals("settings write failure", harness.states.last().settingsError)
            assertTrue(harness.store.writes.size > writesAfterFailure)

            harness.store.failure = null
            harness.viewModel.retrySettingsPersistence()
            settle()
            assertNull(harness.states.last().settingsError)
            assertEquals(ThemeMode.DARK, harness.store.writes.last().theme)
        } finally {
            Dispatchers.resetMain()
        }
    }

    @Test
    fun rapidWritesPersistLatestCompleteSnapshotAndIgnoreStaleAcknowledgement() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        Dispatchers.setMain(dispatcher)
        try {
            val harness = harness()
            settle()
            harness.viewModel.selectTheme(ThemeMode.DARK)
            runCurrent()
            harness.viewModel.selectUnits(UnitSystem.IMPERIAL)
            runCurrent()
            harness.viewModel.selectRange(RangeDays.MONTH)
            settle()

            val expected = harness.states.last()
            assertEquals(ThemeMode.DARK, expected.theme)
            assertEquals(UnitSystem.IMPERIAL, expected.units)
            assertEquals("states=${statesSummary(harness.states)} writes=${harness.store.writes}", RangeDays.MONTH, expected.range)
            assertTrue(harness.store.writes.isNotEmpty())
            assertEquals(ThemeMode.DARK, harness.store.writes.last().theme)
            assertEquals(UnitSystem.IMPERIAL, harness.store.writes.last().units)
            assertEquals(RangeDays.MONTH, harness.store.writes.last().range)

            harness.store.emit(UserSelection())
            runCurrent()
            val afterStaleAck = harness.states.last()
            assertEquals(ThemeMode.DARK, afterStaleAck.theme)
            assertEquals(UnitSystem.IMPERIAL, afterStaleAck.units)
            assertEquals(RangeDays.MONTH, afterStaleAck.range)
        } finally {
            Dispatchers.resetMain()
        }
    }

    @Test
    fun settingsWriteFailureIsExplicitWithoutRevertingLocalSelection() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        Dispatchers.setMain(dispatcher)
        try {
            val harness = harness()
            settle()
            harness.store.failure = IllegalStateException("deterministic write failure")
            harness.viewModel.selectTheme(ThemeMode.DARK)
            settle()
            assertEquals("settings write failure", harness.states.last().settingsError)
            assertEquals(ThemeMode.DARK, harness.states.last().theme)

            harness.store.failure = null
            harness.viewModel.selectUnits(UnitSystem.IMPERIAL)
            settle()
            assertNull(harness.states.last().settingsError)
            assertEquals(UnitSystem.IMPERIAL, harness.states.last().units)
        } finally {
            Dispatchers.resetMain()
        }
    }
}
