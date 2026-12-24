package dev.yakushevhk.healthcanvas

import android.os.Bundle
import android.provider.Settings
import androidx.activity.compose.setContent
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import dev.yakushevhk.healthcanvas.data.AppTab
import dev.yakushevhk.healthcanvas.data.FixtureMode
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
    val tab = runCatching { AppTab.valueOf(selectedTab) }.getOrDefault(AppTab.TODAY)
    HealthCanvasTheme(state.theme) {
        Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
            Scaffold(
                bottomBar = {
                    NavigationBar(modifier = Modifier.testTag("bottomNav")) {
                        NavigationItem(AppTab.TODAY, tab, R.drawable.ic_today, R.string.tab_today) { selectedTab = it.name }
                        NavigationItem(AppTab.FITNESS, tab, R.drawable.ic_fitness, R.string.tab_fitness) { selectedTab = it.name }
                        NavigationItem(AppTab.SLEEP, tab, R.drawable.ic_sleep, R.string.tab_sleep) { selectedTab = it.name }
                        NavigationItem(AppTab.HEALTH, tab, R.drawable.ic_health, R.string.tab_health) { selectedTab = it.name }
                    }
                },
            ) { padding ->
                Column(Modifier.fillMaxSize().padding(padding)) {
                    TopIdentityBar(
                        modifier = Modifier.padding(horizontal = 16.dp),
                        onSettings = { selectedTab = AppTab.SETTINGS.name },
                    )
                    if (tab != AppTab.SETTINGS) {
                        DateController(
                            date = state.selectedDate,
                            onShift = viewModel::shiftDate,
                            onSelect = viewModel::selectDate,
                            modifier = Modifier.padding(horizontal = 8.dp),
                        )
                    }
                    val context = LocalContext.current
                    val reduceMotion = remember {
                        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
                    }
                    val content: @Composable (AppTab) -> Unit = { targetTab ->
                        when {
                            targetTab == AppTab.SETTINGS -> SettingsScreen(state, viewModel)
                            state.loading -> LoadingPreview()
                            state.error != null -> ErrorState(
                                state.error ?: stringResource(R.string.unable_load),
                                onRetry = { viewModel.selectFixtureMode(FixtureMode.NORMAL) },
                                modifier = Modifier.padding(16.dp),
                            )
                            state.fixture?.days?.isEmpty() == true -> EmptyState(
                                stringResource(R.string.empty_state_title),
                                stringResource(R.string.empty_state_body),
                                modifier = Modifier.padding(16.dp),
                            )
                            targetTab == AppTab.TODAY -> TodayScreen(state)
                            targetTab == AppTab.FITNESS -> FitnessScreen(state, viewModel::selectRange)
                            targetTab == AppTab.SLEEP -> SleepScreen(state, viewModel::selectRange)
                            targetTab == AppTab.HEALTH -> HealthScreen(state, viewModel::selectRange)
                        }
                    }
                    if (reduceMotion) {
                        content(tab)
                    } else {
                        AnimatedContent(
                            targetState = tab,
                            transitionSpec = { fadeIn(animationSpec = tween(150)) togetherWith fadeOut(animationSpec = tween(150)) },
                            label = "tabContent",
                        ) { targetTab -> content(targetTab) }
                    }
                }
            }
        }
    }
}

@Composable
private fun RowScope.NavigationItem(tab: AppTab, selected: AppTab, icon: Int, label: Int, onSelect: (AppTab) -> Unit) {
    NavigationBarItem(
        selected = tab == selected,
        onClick = { onSelect(tab) },
        icon = { Icon(painterResource(icon), contentDescription = null, modifier = Modifier.size(24.dp)) },
        label = { Text(stringResource(label), fontSize = 12.sp) },
        modifier = Modifier.heightIn(min = 56.dp).testTag("tab${tab.name}"),
    )
}

@Composable
private fun TopIdentityBar(modifier: Modifier = Modifier, onSettings: () -> Unit) {
    Row(
        modifier = modifier.fillMaxWidth().heightIn(min = 48.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            if (LocalConfiguration.current.fontScale >= 1.5f) {
                Text(stringResource(R.string.app_name), fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                Spacer(Modifier.size(4.dp))
                DemoBadge()
            } else {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.app_name), fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                    Spacer(Modifier.width(8.dp))
                    DemoBadge()
                }
            }
            Text(stringResource(R.string.independent_dashboard), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 11.sp)
        }
        IconButton(onClick = onSettings, modifier = Modifier.size(48.dp).testTag("settingsButton")) {
            Icon(painterResource(R.drawable.ic_settings), contentDescription = stringResource(R.string.tab_settings), tint = MaterialTheme.colorScheme.onSurfaceVariant)
        }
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
