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
import dev.yakushevhk.healthcanvas.data.SettingsStore
import dev.yakushevhk.healthcanvas.data.SyntheticFixtureRepository
import dev.yakushevhk.healthcanvas.data.ThemeMode
import dev.yakushevhk.healthcanvas.data.UnitSystem
import dev.yakushevhk.healthcanvas.data.UserSelection
import dev.yakushevhk.healthcanvas.data.selectedDay
import dev.yakushevhk.healthcanvas.data.rangeDays
import java.time.LocalDate
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

data class FixtureLoadState(
    val loading: Boolean = true,
    val fixture: DemoFixture? = null,
    val error: String? = null,
)

data class HealthCanvasUiState(
    val loading: Boolean = true,
    val error: String? = null,
    val fixture: DemoFixture? = null,
    val selectedDate: String = "",
    val selectedDay: DemoDay? = null,
    val range: RangeDays = RangeDays.WEEK,
    val rangedDays: List<DemoDay> = emptyList(),
    val theme: ThemeMode = ThemeMode.SYSTEM,
    val locale: LocaleOption = LocaleOption.SYSTEM,
    val units: UnitSystem = UnitSystem.METRIC,
    val fixtureMode: FixtureMode = FixtureMode.NORMAL,
)

class HealthCanvasViewModel @JvmOverloads constructor(
    application: Application,
    private val repository: HealthRepository = SyntheticFixtureRepository({ application.assets.open("synthetic-demo.json") }),
    private val settingsStore: SettingsStore = SettingsStore(application),
) : AndroidViewModel(application) {
    private val selectionState = MutableStateFlow(UserSelection())
    private val fixtureLoadState = MutableStateFlow(FixtureLoadState())
    private var appliedLocale: LocaleOption? = null

    val uiState: StateFlow<HealthCanvasUiState> = combine(selectionState, fixtureLoadState) { selection, load ->
        val fixture = load.fixture
        val fallbackDate = fixture?.baseDate ?: LocalDate.now().toString()
        val date = selection.date?.takeIf { candidate ->
            fixture?.days?.any { it.date == candidate } != false
        } ?: fallbackDate
        HealthCanvasUiState(
            loading = load.loading,
            error = load.error,
            fixture = fixture,
            selectedDate = date,
            selectedDay = fixture?.let { selectedDay(it, date) },
            range = selection.range,
            rangedDays = fixture?.let { rangeDays(it, date, selection.range) }.orEmpty(),
            theme = selection.theme,
            locale = selection.locale,
            units = selection.units,
            fixtureMode = selection.fixtureMode,
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), HealthCanvasUiState())

    init {
        viewModelScope.launch {
            settingsStore.selection.collect { selection ->
                val modeChanged = selectionState.value.fixtureMode != selection.fixtureMode
                selectionState.value = selection
                applyLocale(selection.locale)
                if (modeChanged || fixtureLoadState.value.fixture == null) reload(selection.fixtureMode)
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
        viewModelScope.launch {
            fixtureLoadState.value = fixtureLoadState.value.copy(loading = true, error = null)
            when (val result = repository.load(mode)) {
                is LoadResult.Success -> {
                    if (selectionState.value.date == null) {
                        selectionState.value = selectionState.value.copy(date = result.fixture.baseDate)
                        settingsStore.update { current ->
                            if (current.date == null) current.copy(date = result.fixture.baseDate) else current
                        }
                    }
                    fixtureLoadState.value = FixtureLoadState(false, result.fixture, null)
                }
                is LoadResult.Failure -> fixtureLoadState.value = FixtureLoadState(false, null, result.message)
                LoadResult.Stale -> Unit
            }
        }
    }

    fun selectDate(date: String) = update { it.copy(date = date) }
    fun shiftDate(days: Long) {
        val current = uiState.value.selectedDate
        runCatching { LocalDate.parse(current).plusDays(days).toString() }.getOrNull()?.let(::selectDate)
    }
    fun selectRange(range: RangeDays) = update { it.copy(range = range) }
    fun selectTheme(theme: ThemeMode) = update { it.copy(theme = theme) }
    fun selectLocale(locale: LocaleOption) = update { it.copy(locale = locale) }
    fun selectUnits(units: UnitSystem) = update { it.copy(units = units) }
    fun selectFixtureMode(mode: FixtureMode) = update { it.copy(fixtureMode = mode) }

    private fun update(transform: (UserSelection) -> UserSelection) {
        viewModelScope.launch { settingsStore.update(transform) }
    }
}
