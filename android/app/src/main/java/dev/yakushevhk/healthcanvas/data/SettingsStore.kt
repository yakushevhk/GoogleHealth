package dev.yakushevhk.healthcanvas.data

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.selectionStore by preferencesDataStore(name = "health_canvas_selection")

data class UserSelection(
    val date: String? = null,
    val range: RangeDays = RangeDays.WEEK,
    val theme: ThemeMode = ThemeMode.SYSTEM,
    val locale: LocaleOption = LocaleOption.SYSTEM,
    val units: UnitSystem = UnitSystem.METRIC,
    val fixtureMode: FixtureMode = FixtureMode.NORMAL,
)

interface SelectionStore {
    val selection: Flow<UserSelection>
    suspend fun update(transform: (UserSelection) -> UserSelection)
}

/** Stores only user interface selections. Measurements are never persisted here. */
class SettingsStore(private val context: Context) : SelectionStore {
    private object Keys {
        val date = stringPreferencesKey("date")
        val range = stringPreferencesKey("range")
        val theme = stringPreferencesKey("theme")
        val locale = stringPreferencesKey("locale")
        val units = stringPreferencesKey("units")
        val fixtureMode = stringPreferencesKey("fixtureMode")
    }

    override val selection: Flow<UserSelection> = context.selectionStore.data.map { prefs ->
        UserSelection(
            date = prefs[Keys.date],
            range = prefs[Keys.range].enumOrDefault(RangeDays.WEEK),
            theme = prefs[Keys.theme].enumOrDefault(ThemeMode.SYSTEM),
            locale = prefs[Keys.locale].enumOrDefault(LocaleOption.SYSTEM),
            units = prefs[Keys.units].enumOrDefault(UnitSystem.METRIC),
            fixtureMode = prefs[Keys.fixtureMode].enumOrDefault(FixtureMode.NORMAL),
        )
    }

    override suspend fun update(transform: (UserSelection) -> UserSelection) {
        context.selectionStore.edit { prefs ->
            val current = UserSelection(
                date = prefs[Keys.date],
                range = prefs[Keys.range].enumOrDefault(RangeDays.WEEK),
                theme = prefs[Keys.theme].enumOrDefault(ThemeMode.SYSTEM),
                locale = prefs[Keys.locale].enumOrDefault(LocaleOption.SYSTEM),
                units = prefs[Keys.units].enumOrDefault(UnitSystem.METRIC),
                fixtureMode = prefs[Keys.fixtureMode].enumOrDefault(FixtureMode.NORMAL),
            )
            val next = transform(current)
            if (next.date == null) prefs.remove(Keys.date) else prefs[Keys.date] = next.date
            prefs[Keys.range] = next.range.name
            prefs[Keys.theme] = next.theme.name
            prefs[Keys.locale] = next.locale.name
            prefs[Keys.units] = next.units.name
            prefs[Keys.fixtureMode] = next.fixtureMode.name
        }
    }
}

private inline fun <reified T : Enum<T>> String?.enumOrDefault(default: T): T =
    this?.let { runCatching { enumValueOf<T>(it) }.getOrNull() } ?: default
