package dev.yakushevhk.healthcanvas

import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import dev.yakushevhk.healthcanvas.data.AppTab
import dev.yakushevhk.healthcanvas.data.FixtureMode
import dev.yakushevhk.healthcanvas.data.VitalMetric
import dev.yakushevhk.healthcanvas.ui.DateController
import dev.yakushevhk.healthcanvas.ui.DemoBadge
import dev.yakushevhk.healthcanvas.ui.EmptyState
import dev.yakushevhk.healthcanvas.ui.ErrorState
import dev.yakushevhk.healthcanvas.ui.FitnessScreen
import dev.yakushevhk.healthcanvas.ui.HealthCanvasTheme
import dev.yakushevhk.healthcanvas.ui.HealthCanvasViewModel
import dev.yakushevhk.healthcanvas.ui.HealthScreen
import dev.yakushevhk.healthcanvas.ui.SettingsScreen
import dev.yakushevhk.healthcanvas.ui.SleepScreen
import dev.yakushevhk.healthcanvas.ui.TodayScreen

class MainActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent { HealthCanvasApp() }
    }
}

@Composable
fun HealthCanvasApp(viewModel: HealthCanvasViewModel = viewModel()) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    var selectedTab by rememberSaveable { mutableStateOf(AppTab.TODAY.name) }
    var selectedVitalMetric by rememberSaveable { mutableStateOf(VitalMetric.RESTING_HR.name) }
    var comparisonExpansionMask by rememberSaveable { mutableStateOf(0) }
    val tab = runCatching { AppTab.valueOf(selectedTab) }.getOrDefault(AppTab.TODAY)
    val todayListState = rememberLazyListState()
    val fitnessListState = rememberLazyListState()
    val sleepListState = rememberLazyListState()
    val healthListState = rememberLazyListState()
    val settingsListState = rememberLazyListState()
    HealthCanvasTheme(state.theme) {
        Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
            Scaffold(
                bottomBar = {
                    val configuration = LocalConfiguration.current
                    val compactNavigation = configuration.fontScale >= 1.5f || configuration.screenWidthDp < 320
                    NavigationBar(modifier = Modifier.testTag("bottomNav")) {
                        NavigationItem(AppTab.TODAY, tab, R.drawable.ic_today, R.string.tab_today, compactNavigation) { selectedTab = it.name }
                        NavigationItem(AppTab.FITNESS, tab, R.drawable.ic_fitness, R.string.tab_fitness, compactNavigation) { selectedTab = it.name }
                        NavigationItem(AppTab.SLEEP, tab, R.drawable.ic_sleep, R.string.tab_sleep, compactNavigation) { selectedTab = it.name }
                        NavigationItem(AppTab.HEALTH, tab, R.drawable.ic_health, R.string.tab_health, compactNavigation) { selectedTab = it.name }
                    }
                },
            ) { padding ->
                Column(Modifier.fillMaxSize().padding(padding)) {
                    TopIdentityBar(
                        modifier = Modifier.padding(horizontal = 16.dp),
                        onSettings = { selectedTab = AppTab.SETTINGS.name },
                    )
                    if (tab != AppTab.SETTINGS && state.minDate != null && state.maxDate != null) {
                        DateController(
                            date = state.selectedDate,
                            minDate = state.minDate,
                            maxDate = state.maxDate,
                            onShift = viewModel::shiftDate,
                            onSelect = viewModel::selectDate,
                            modifier = Modifier.padding(horizontal = 8.dp),
                        )
                    }
                    state.settingsError?.let {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 2.dp),
                        ) {
                            Text(
                                stringResource(R.string.settings_error),
                                color = MaterialTheme.colorScheme.error,
                                fontSize = 11.sp,
                                modifier = Modifier.weight(1f),
                            )
                            TextButton(
                                onClick = viewModel::retrySettingsPersistence,
                                modifier = Modifier.heightIn(min = 48.dp).testTag("settingsRetryButton"),
                            ) {
                                Text(stringResource(R.string.settings_retry), fontSize = 11.sp)
                            }
                        }
                    }
                    val content: @Composable (AppTab) -> Unit = { targetTab ->
                        when {
                            targetTab == AppTab.SETTINGS -> SettingsScreen(state, settingsListState, viewModel)
                            state.loading -> LoadingPreview()
                            state.error != null -> Box(Modifier.fillMaxSize().padding(16.dp), contentAlignment = Alignment.Center) {
                                ErrorState(
                                    state.error ?: stringResource(R.string.unable_load),
                                    onRetry = { viewModel.selectFixtureMode(FixtureMode.NORMAL) },
                                )
                            }
                            state.fixture?.days?.isEmpty() == true -> Box(Modifier.fillMaxSize().padding(16.dp), contentAlignment = Alignment.Center) {
                                EmptyState(
                                    stringResource(R.string.empty_state_title),
                                    stringResource(R.string.empty_state_body),
                                )
                            }
                            targetTab == AppTab.TODAY -> TodayScreen(state, todayListState, comparisonExpansionMask) { comparisonExpansionMask = it }
                            targetTab == AppTab.FITNESS -> FitnessScreen(state, fitnessListState, viewModel::selectRange)
                            targetTab == AppTab.SLEEP -> SleepScreen(state, sleepListState, viewModel::selectRange)
                            targetTab == AppTab.HEALTH -> HealthScreen(state, healthListState, viewModel::selectRange, selectedVitalMetric) { selectedVitalMetric = it }
                        }
                    }
                    Box(Modifier.weight(1f)) {
                        content(tab)
                    }
                }
            }
        }
    }
}

@Composable
private fun RowScope.NavigationItem(
    tab: AppTab,
    selected: AppTab,
    icon: Int,
    label: Int,
    compact: Boolean,
    onSelect: (AppTab) -> Unit,
) {
    val labelText = stringResource(label)
    NavigationBarItem(
        selected = tab == selected,
        onClick = { onSelect(tab) },
        icon = { Icon(painterResource(icon), contentDescription = null, modifier = Modifier.size(24.dp)) },
        label = if (compact) null else {
            { Text(labelText, fontSize = 12.sp) }
        },
        modifier = Modifier.heightIn(min = 56.dp).testTag("tab${tab.name}").semantics { contentDescription = labelText },
    )
}

@Composable
private fun TopIdentityBar(modifier: Modifier = Modifier, onSettings: () -> Unit) {
    val configuration = LocalConfiguration.current
    val compact = configuration.fontScale >= 1.5f || configuration.screenWidthDp < 320
    var infoOpen by rememberSaveable { mutableStateOf(false) }
    val settingsLabel = stringResource(R.string.tab_settings)
    if (compact) {
        Row(
            modifier = modifier.fillMaxWidth().heightIn(min = 48.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            DemoBadge(compact = true)
            Spacer(Modifier.weight(1f))
            val infoLabel = stringResource(R.string.about_synthetic_preview)
            IconButton(
                onClick = { infoOpen = true },
                modifier = Modifier.size(48.dp).testTag("previewInfoButton").semantics { contentDescription = infoLabel },
            ) {
                Icon(painterResource(R.drawable.ic_info), contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            IconButton(
                onClick = onSettings,
                modifier = Modifier.size(48.dp).testTag("settingsButton").semantics { contentDescription = settingsLabel },
            ) {
                Icon(painterResource(R.drawable.ic_settings), contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    } else {
        Row(
            modifier = modifier.fillMaxWidth().heightIn(min = 48.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.app_name), fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                    Spacer(Modifier.width(8.dp))
                    DemoBadge()
                }
                Text(stringResource(R.string.independent_dashboard), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 11.sp)
            }
            IconButton(
                onClick = onSettings,
                modifier = Modifier.size(48.dp).testTag("settingsButton").semantics { contentDescription = settingsLabel },
            ) {
                Icon(painterResource(R.drawable.ic_settings), contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
    if (infoOpen) {
        AlertDialog(
            onDismissRequest = { infoOpen = false },
            confirmButton = {
                TextButton(onClick = { infoOpen = false }, modifier = Modifier.heightIn(min = 48.dp)) {
                    Text(stringResource(R.string.close))
                }
            },
            title = { Text(stringResource(R.string.about_synthetic_preview)) },
            text = { Text(stringResource(R.string.synthetic_preview_details)) },
        )
    }
}

@Composable
private fun LoadingPreview() {
    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        repeat(3) {
            Surface(
                modifier = Modifier.fillMaxWidth().heightIn(min = if (it == 0) 180.dp else 110.dp).testTag("loading$it"),
                shape = androidx.compose.foundation.shape.RoundedCornerShape(16.dp),
                color = MaterialTheme.colorScheme.surfaceVariant,
            ) {}
        }
    }
}
