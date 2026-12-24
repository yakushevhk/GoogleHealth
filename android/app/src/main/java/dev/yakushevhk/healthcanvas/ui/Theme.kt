package dev.yakushevhk.healthcanvas.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import dev.yakushevhk.healthcanvas.data.ThemeMode

@Immutable
data class DomainColors(
    val activity: Color,
    val onActivity: Color,
    val sleep: Color,
    val onSleep: Color,
    val vitals: Color,
    val onVitals: Color,
    val fitness: Color,
    val onFitness: Color,
)

val LocalDomainColors = staticCompositionLocalOf {
    DomainColors(Color.Unspecified, Color.Unspecified, Color.Unspecified, Color.Unspecified, Color.Unspecified, Color.Unspecified, Color.Unspecified, Color.Unspecified)
}

private val LightColors = lightColorScheme(
    primary = Color(0xFF27674B),
    onPrimary = Color.White,
    primaryContainer = Color(0xFFDDF3E4),
    onPrimaryContainer = Color(0xFF173D2D),
    secondary = Color(0xFF58645A),
    onSecondary = Color.White,
    background = Color(0xFFF4F7F4),
    onBackground = Color(0xFF17251E),
    surface = Color(0xFFFFFFFF),
    onSurface = Color(0xFF17251E),
    surfaceVariant = Color(0xFFEAF1EB),
    onSurfaceVariant = Color(0xFF58645A),
    outline = Color(0xFFDEE6DF),
    error = Color(0xFF9A452F),
    onError = Color.White,
)

private val DarkColors = darkColorScheme(
    primary = Color(0xFFA8DFC3),
    onPrimary = Color(0xFF10281D),
    primaryContainer = Color(0xFF28543E),
    onPrimaryContainer = Color(0xFFC9F0DA),
    secondary = Color(0xFFA8B7AC),
    onSecondary = Color(0xFF132017),
    background = Color(0xFF101914),
    onBackground = Color(0xFFEAF3EC),
    surface = Color(0xFF18241D),
    onSurface = Color(0xFFEAF3EC),
    surfaceVariant = Color(0xFF24342B),
    onSurfaceVariant = Color(0xFFB4C4B8),
    outline = Color(0xFF3B4B41),
    error = Color(0xFFF0B4A4),
    onError = Color(0xFF421508),
)

private val LightDomain = DomainColors(
    activity = Color(0xFFDDF3E4), onActivity = Color(0xFF245B43),
    sleep = Color(0xFFE7E1F7), onSleep = Color(0xFF584889),
    vitals = Color(0xFFDFECFA), onVitals = Color(0xFF345D85),
    fitness = Color(0xFFFBE8DE), onFitness = Color(0xFF8C5130),
)

private val DarkDomain = DomainColors(
    activity = Color(0xFF1C3A2C), onActivity = Color(0xFFC9F0DA),
    sleep = Color(0xFF332D4E), onSleep = Color(0xFFE0D8FF),
    vitals = Color(0xFF20344A), onVitals = Color(0xFFD4E7FA),
    fitness = Color(0xFF4A2E21), onFitness = Color(0xFFF6D0BE),
)

@Composable
fun HealthCanvasTheme(themeMode: ThemeMode, content: @Composable () -> Unit) {
    val dark = when (themeMode) {
        ThemeMode.SYSTEM -> isSystemInDarkTheme()
        ThemeMode.LIGHT -> false
        ThemeMode.DARK -> true
    }
    CompositionLocalProvider(LocalDomainColors provides if (dark) DarkDomain else LightDomain) {
        MaterialTheme(colorScheme = if (dark) DarkColors else LightColors, content = content)
    }
}
