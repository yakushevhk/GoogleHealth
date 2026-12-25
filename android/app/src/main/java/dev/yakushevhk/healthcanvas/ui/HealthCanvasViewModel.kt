package dev.yakushevhk.healthcanvas.ui

import android.app.Application
import androidx.appcompat.app.AppCompatDelegate
import androidx.core.os.LocaleListCompat
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import dev.yakushevhk.healthcanvas.data.DemoDay
import dev.yakushevhk.healthcanvas.data.DemoFixture
import dev.yakushevhk.healthcanvas.data.FixtureMode
import dev.yakushevhk.healthcanvas.data.HealthRepository
import dev.yakushevhk.healthcanvas.data.LoadResult
import dev.yakushevhk.healthcanvas.data.LocaleOption
import dev.yakushevhk.healthcanvas.data.RangeDays
import dev.yakushevhk.healthcanvas.data.SelectionStore
import dev.yakushevhk.healthcanvas.data.SettingsStore
import dev.yakushevhk.healthcanvas.data.SyntheticFixtureRepository
import dev.yakushevhk.healthcanvas.data.ThemeMode
import dev.yakushevhk.healthcanvas.data.UnitSystem
import dev.yakushevhk.healthcanvas.data.UserSelection
import dev.yakushevhk.healthcanvas.data.fixtureEndDate
import dev.yakushevhk.healthcanvas.data.fixtureStartDate
import dev.yakushevhk.healthcanvas.data.isDateWithinFixtureBounds
import dev.yakushevhk.healthcanvas.data.rangeDays
import dev.yakushevhk.healthcanvas.data.sanitizeFixtureErrorMessage
import dev.yakushevhk.healthcanvas.data.selectedDay
import dev.yakushevhk.healthcanvas.data.shiftedDateWithinFixture
import java.time.LocalDate
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

data class FixtureLoadState(
    val loading: Boolean = true,
    val fixture: DemoFixture? = null,
    val error: String? = null,
    val mode: FixtureMode = FixtureMode.NORMAL,
)

data class HealthCanvasUiState(
    val loading: Boolean = true,
    val error: String? = null,
    val settingsError: String? = null,
    val fixture: DemoFixture? = null,
    val selectedDate: String = "",
    val selectedDay: DemoDay? = null,
    val range: RangeDays = RangeDays.WEEK,
    val rangedDays: List<DemoDay> = emptyList(),
    val minDate: String? = null,
    val maxDate: String? = null,
    val theme: ThemeMode = ThemeMode.SYSTEM,
    val locale: LocaleOption = LocaleOption.SYSTEM,
    val units: UnitSystem = UnitSystem.METRIC,
    val fixtureMode: FixtureMode = FixtureMode.NORMAL,
)

class HealthCanvasViewModel @JvmOverloads constructor(
    application: Application,
    private val repository: HealthRepository = SyntheticFixtureRepository({ application.assets.open("synthetic-demo.json") }),
    private val settingsStore: SelectionStore = SettingsStore(application),
) : AndroidViewModel(application) {
    private val selectionState = MutableStateFlow(UserSelection())
    private val fixtureLoadState = MutableStateFlow(FixtureLoadState())
    private val settingsErrorState = MutableStateFlow<String?>(null)
    private val selectionWriteMutex = Mutex()
    private var appliedLocale: LocaleOption? = null
    private var requestedFixtureMode: FixtureMode? = null
    private var settingsInitialized = false
    private var selectionEditVersion = 0L
    private var settingsWriteVersion = 0L
    private var loadGeneration = 0L
    private var reloadJob: Job? = null

    val uiState: StateFlow<HealthCanvasUiState> = combine(
        selectionState,
        fixtureLoadState,
        settingsErrorState,
    ) { selection, load, settingsError ->
        val fixture = load.fixture.takeIf { load.mode == selection.fixtureMode }
        val minDate = fixture?.let(::fixtureStartDate)
        val maxDate = fixture?.let(::fixtureEndDate)
        val fallbackDate = fixture?.baseDate ?: LocalDate.now().toString()
        val selected = selection.date?.takeIf { candidate ->
            if (fixture == null || fixture.days.isEmpty()) {
                candidate == fallbackDate
            } else {
                isDateWithinFixtureBounds(fixture, candidate)
            }
        } ?: fallbackDate
        HealthCanvasUiState(
            loading = load.loading,
            error = load.error,
            settingsError = settingsError,
            fixture = fixture,
            selectedDate = selected,
            selectedDay = fixture?.let { selectedDay(it, selected) },
            range = selection.range,
            rangedDays = fixture?.let { rangeDays(it, selected, selection.range) }.orEmpty(),
            minDate = minDate,
            maxDate = maxDate,
            theme = selection.theme,
            locale = selection.locale,
            units = selection.units,
            fixtureMode = selection.fixtureMode,
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), HealthCanvasUiState())

    init {
        viewModelScope.launch {
            settingsStore.selection
                .catch { error ->
                    settingsErrorState.value = "settings read failure"
                    emit(UserSelection())
                }
                .collect { persisted ->
                    val firstEmission = !settingsInitialized
                    if (firstEmission) {
                        settingsInitialized = true
                        if (selectionEditVersion == 0L) {
                            selectionState.value = persisted
                            applyLocale(persisted.locale)
                        } else {
                            applyLocale(selectionState.value.locale)
                            persistSelection()
                        }
                    } else if (persisted == selectionState.value || selectionEditVersion == 0L) {
                        // Current acknowledgements are no-ops. Before any local edit, a later
                        // emission is still authoritative for a freshly recreated process.
                        if (selectionEditVersion == 0L) {
                            selectionState.value = persisted
                            applyLocale(persisted.locale)
                        }
                    }
                    // Differing post-edit emissions are acknowledgements of older writes.
                    // They must not erase newer optimistic user intent.

                    val effective = selectionState.value
                    if (requestedFixtureMode != effective.fixtureMode) reload(effective.fixtureMode)
                }
        }
    }

    private fun applyLocale(option: LocaleOption) {
        if (appliedLocale == option) return
        appliedLocale = option
        val tags = when (option) {
            LocaleOption.SYSTEM -> ""
            LocaleOption.EN -> "en"
            LocaleOption.RU -> "ru"
        }
        AppCompatDelegate.setApplicationLocales(LocaleListCompat.forLanguageTags(tags))
    }

    fun reload(mode: FixtureMode = selectionState.value.fixtureMode) {
        requestedFixtureMode = mode
        val generation = ++loadGeneration
        reloadJob?.cancel()
        reloadJob = viewModelScope.launch {
            fixtureLoadState.value = FixtureLoadState(loading = true, fixture = null, error = null, mode = mode)
            when (val result = repository.load(mode)) {
                is LoadResult.Success -> {
                    if (generation != loadGeneration || selectionState.value.fixtureMode != mode) return@launch
                    if (selectionState.value.date == null) {
                        selectionEditVersion++
                        selectionState.value = selectionState.value.copy(date = result.fixture.baseDate)
                        persistSelection()
                    }
                    fixtureLoadState.value = FixtureLoadState(
                        loading = false,
                        fixture = result.fixture,
                        error = null,
                        mode = mode,
                    )
                }
                is LoadResult.Failure -> {
                    if (generation != loadGeneration || selectionState.value.fixtureMode != mode) return@launch
                    fixtureLoadState.value = FixtureLoadState(
                        loading = false,
                        fixture = null,
                        error = sanitizeFixtureErrorMessage(result.message),
                        mode = mode,
                    )
                }
                LoadResult.Stale -> {
                    if (generation == loadGeneration && selectionState.value.fixtureMode == mode) {
                        // A current generation must never remain in a perpetual loading state
                        // merely because a repository returned its stale sentinel explicitly.
                        fixtureLoadState.value = FixtureLoadState(
                            loading = false,
                            fixture = null,
                            error = "stale synthetic fixture response",
                            mode = mode,
                        )
                    }
                }
            }
        }
    }

    fun selectDate(date: String) {
        val fixture = fixtureLoadState.value.fixture ?: return
        if (!isDateWithinFixtureBounds(fixture, date)) return
        update { it.copy(date = date) }
    }

    fun shiftDate(days: Long) {
        val fixture = fixtureLoadState.value.fixture ?: return
        val current = selectionState.value.date?.takeIf { isDateWithinFixtureBounds(fixture, it) } ?: fixture.baseDate
        val target = shiftedDateWithinFixture(fixture, current, days) ?: return
        update { it.copy(date = target) }
    }

    fun selectRange(range: RangeDays) = update { it.copy(range = range) }
    fun selectTheme(theme: ThemeMode) = update { it.copy(theme = theme) }
    fun selectLocale(locale: LocaleOption) = update { it.copy(locale = locale) }
    fun selectUnits(units: UnitSystem) = update { it.copy(units = units) }
    fun selectFixtureMode(mode: FixtureMode) {
        update { it.copy(fixtureMode = mode) }
        reload(mode)
    }

    /** Explicitly retries persistence of the latest complete local selection.
     * It does not mutate measurements or contact any network. */
    fun retrySettingsPersistence() {
        persistSelection()
    }

    private fun update(transform: (UserSelection) -> UserSelection) {
        selectionEditVersion++
        selectionState.value = transform(selectionState.value)
        persistSelection()
    }

    private fun persistSelection() {
        val writeVersion = ++settingsWriteVersion
        viewModelScope.launch {
            selectionWriteMutex.withLock {
                // Write the latest complete optimistic snapshot at execution time. Even if
                // two writes acquire the mutex out of launch order, neither can resurrect
                // only one field from an older partial mutation.
                runCatching { settingsStore.update { selectionState.value } }
                    .onFailure {
                        if (writeVersion == settingsWriteVersion) {
                            settingsErrorState.value = "settings write failure"
                        }
                    }
                    .onSuccess {
                        if (writeVersion == settingsWriteVersion) {
                            settingsErrorState.value = null
                            // Apply a locale only after its complete snapshot is durable.
                            // Immediate recreation can otherwise construct a new ViewModel
                            // that reads the previous locale and overrides the user's choice.
                            applyLocale(selectionState.value.locale)
                        }
                    }
            }
        }
    }
}
