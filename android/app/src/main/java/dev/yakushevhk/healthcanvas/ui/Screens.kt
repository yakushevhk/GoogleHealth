package dev.yakushevhk.healthcanvas.ui

import android.provider.Settings
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.selection.selectable
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.yakushevhk.healthcanvas.R
import dev.yakushevhk.healthcanvas.data.AppTab
import dev.yakushevhk.healthcanvas.data.ComparisonMetric
import dev.yakushevhk.healthcanvas.data.FixtureMode
import dev.yakushevhk.healthcanvas.data.LocaleOption
import dev.yakushevhk.healthcanvas.data.RangeDays
import dev.yakushevhk.healthcanvas.data.SeriesPoint
import dev.yakushevhk.healthcanvas.data.ThemeMode
import dev.yakushevhk.healthcanvas.data.UnitSystem
import dev.yakushevhk.healthcanvas.data.VitalMetric
import dev.yakushevhk.healthcanvas.data.coverageCounts
import dev.yakushevhk.healthcanvas.data.exerciseCaloriesAggregate
import dev.yakushevhk.healthcanvas.data.exerciseDistanceAggregate
import dev.yakushevhk.healthcanvas.data.exerciseMinutesAggregate
import dev.yakushevhk.healthcanvas.data.metricComparisons
import dev.yakushevhk.healthcanvas.data.exercisesInRange
import dev.yakushevhk.healthcanvas.data.sleepDurationSeries
import dev.yakushevhk.healthcanvas.data.sleepSessionsInRange
import dev.yakushevhk.healthcanvas.data.stepsSeries
import dev.yakushevhk.healthcanvas.data.vitalSeries

@Composable
private fun ScreenLazyColumn(
    listState: LazyListState,
    modifier: Modifier = Modifier,
    content: LazyListScope.() -> Unit,
) {
    LazyColumn(
        modifier = modifier.fillMaxSize(),
        state = listState,
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 10.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
        content = content,
    )
}

@Composable
private fun PageTitle(title: String, subtitle: String) {
    Column {
        Text(title, fontSize = 22.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.semantics { heading() })
        Text(subtitle, color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp)
    }
}

@Composable
private fun MetricGrid(items: List<@Composable (Modifier) -> Unit>) {
    BoxWithConstraints {
        val fontScale = LocalConfiguration.current.fontScale
        val columns = if (maxWidth < 340.dp && fontScale >= 1.3f) 1 else 2
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            items.chunked(columns).forEach { rowItems ->
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    rowItems.forEach { item -> item(Modifier.weight(1f)) }
                    if (rowItems.size == 1 && columns == 2) Spacer(Modifier.weight(1f))
                }
            }
        }
    }
}

@Composable
fun TodayScreen(
    state: HealthCanvasUiState,
    listState: LazyListState,
    comparisonExpansionMask: Int,
    onComparisonExpansionMaskChange: (Int) -> Unit,
) {
    val domain = LocalDomainColors.current
    val day = state.selectedDay
    val fixture = state.fixture
    val heroDays = fixture?.let { dev.yakushevhk.healthcanvas.data.rangeDays(it, state.selectedDate, RangeDays.WEEK) }.orEmpty()
    val stepPoints = stepsSeries(heroDays)
    val sleep = day?.sleep
    val distance = distanceText(day?.distanceMillimeters, state.units)
    ScreenLazyColumn(listState, Modifier.testTag("todayScreen")) {
        item(key = "title") { PageTitle(stringResource(R.string.tab_today), stringResource(R.string.today_subtitle)) }
        item(key = "hero") {
            BoxWithConstraints {
                val wide = maxWidth >= 700.dp
                if (wide) {
                    Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        ActivityHero(Modifier.weight(1.9f), state, stepPoints, distance)
                        SleepGlance(Modifier.weight(1f), state)
                    }
                } else {
                    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                        ActivityHero(Modifier.fillMaxWidth(), state, stepPoints, distance)
                        SleepGlance(Modifier.fillMaxWidth(), state)
                    }
                }
            }
        }
        item(key = "metrics") {
            MetricGrid(listOf(
                { modifier -> MetricTile(stringResource(R.string.active_energy), day?.activeCaloriesKcal?.let(::numberText) ?: stringResource(R.string.no_data), stringResource(R.string.unit_kcal), day?.totalCaloriesKcal?.let { "${stringResource(R.string.total)} ${numberText(it)} ${stringResource(R.string.unit_kcal)}" } ?: stringResource(R.string.no_data), modifier) },
                { modifier -> MetricTile(stringResource(R.string.heart_rate), day?.heartRateAverageBpm?.let(::numberText) ?: stringResource(R.string.no_data), stringResource(R.string.unit_bpm_avg), day?.hrvRmssdMs?.let { "${stringResource(R.string.average)} · HRV ${numberText(it)} ${stringResource(R.string.unit_ms)}" } ?: stringResource(R.string.average), modifier) },
                { modifier -> MetricTile(stringResource(R.string.distance), distance?.first ?: stringResource(R.string.no_data), distance?.second, stringResource(R.string.recorded_distance), modifier) },
                { modifier -> MetricTile(stringResource(R.string.workouts), day?.exercise?.size?.let(::numberText) ?: stringResource(R.string.no_data), null, day?.exercise?.firstOrNull()?.durationMinutes?.let(::minutesText) ?: stringResource(R.string.no_recorded_workout), modifier) },
            ))
        }
        item(key = "rangeComparison") {
            RangeComparisonSection(state, comparisonExpansionMask, onComparisonExpansionMaskChange)
        }
        item(key = "sleepStages") {
            CanvasCard {
                SectionTitle(stringResource(R.string.latest_sleep_stages))
                Spacer(Modifier.height(6.dp))
                Hypnogram(sleep)
                if (sleep != null) {
                    Spacer(Modifier.height(10.dp))
                    HypnogramTable(sleep)
                    Text(stringResource(R.string.source_time_note), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 11.sp)
                }
            }
        }
    }
}

@Composable
private fun rememberReducedMotion(): Boolean {
    val context = LocalContext.current
    return remember(context) {
        val transition = Settings.Global.getFloat(context.contentResolver, Settings.Global.TRANSITION_ANIMATION_SCALE, 1f)
        val animator = Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f)
        transition == 0f || animator == 0f
    }
}

@Composable
private fun RangeComparisonSection(
    state: HealthCanvasUiState,
    expansionMask: Int,
    onExpansionMaskChange: (Int) -> Unit,
) {
    val fixture = state.fixture ?: return
    val source = fixture.source.label
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Column {
            SectionTitle(stringResource(R.string.comparison_title))
            Text(stringResource(R.string.comparison_subtitle), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp)
        }
        ComparisonMetricCard(
            tag = "comparisonSTEPS",
            label = stringResource(R.string.steps),
            metric = ComparisonMetric.STEPS,
            state = state,
            source = source,
            expansionMask = expansionMask,
            onExpansionMaskChange = onExpansionMaskChange,
        )
        ComparisonMetricCard(
            tag = "comparisonSLEEP_DURATION",
            label = stringResource(R.string.sleep),
            metric = ComparisonMetric.SLEEP_DURATION,
            state = state,
            source = source,
            expansionMask = expansionMask,
            onExpansionMaskChange = onExpansionMaskChange,
        )
        ComparisonMetricCard(
            tag = "comparisonRESTING_HR",
            label = stringResource(R.string.resting_hr),
            metric = ComparisonMetric.RESTING_HR,
            state = state,
            source = source,
            expansionMask = expansionMask,
            onExpansionMaskChange = onExpansionMaskChange,
        )
    }
}

private fun comparisonExpansionBit(metric: ComparisonMetric, windowDays: Int): Int {
    val windowIndex = when (windowDays) {
        2 -> 0
        7 -> 1
        30 -> 2
        else -> 3
    }
    return 1 shl (metric.ordinal * 4 + windowIndex)
}

@Composable
private fun ComparisonMetricCard(
    tag: String,
    label: String,
    metric: ComparisonMetric,
    state: HealthCanvasUiState,
    source: String,
    expansionMask: Int,
    onExpansionMaskChange: (Int) -> Unit,
) {
    val fixture = state.fixture ?: return
    val comparisons = remember(fixture, state.selectedDate, metric) {
        metricComparisons(fixture, state.selectedDate, metric)
    }
    val largeText = LocalConfiguration.current.fontScale >= 1.5f
    val reducedMotion = rememberReducedMotion()
    val enter = if (reducedMotion) {
        EnterTransition.None
    } else {
        expandVertically(animationSpec = tween(150)) + fadeIn(animationSpec = tween(150))
    }
    val exit = if (reducedMotion) {
        ExitTransition.None
    } else {
        shrinkVertically(animationSpec = tween(150)) + fadeOut(animationSpec = tween(150))
    }
    CanvasCard(Modifier.fillMaxWidth().testTag(tag)) {
        Text(label, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
        Text(stringResource(R.string.comparison_source_named, source), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 11.sp)
        comparisons.forEachIndexed { index, comparison ->
            val windowLabel = when (comparison.windowDays) {
                2 -> stringResource(R.string.comparison_two_days)
                7 -> stringResource(R.string.day_count_week)
                30 -> stringResource(R.string.day_count_month)
                else -> stringResource(R.string.day_count_day)
            }
            val value = comparison.average?.let { average ->
                when (metric) {
                    ComparisonMetric.STEPS -> "${numberText(average, 0)} ${stringResource(R.string.steps_unit)}"
                    ComparisonMetric.SLEEP_DURATION -> minutesText(average)
                    ComparisonMetric.RESTING_HR -> "${numberText(average, 0)} ${stringResource(R.string.bpm)}"
                }
            } ?: stringResource(R.string.comparison_no_measured_value)
            val exactCoverage = stringResource(
                R.string.comparison_coverage_exact,
                comparison.measuredCount,
                comparison.totalDayCount,
                comparison.missingValueCount,
                comparison.missingDayCount,
                comparison.outsideCoverageCount,
                comparison.invalidCount,
            )
            val issues = buildList {
                if (comparison.missingValueCount > 0) add(stringResource(R.string.comparison_absent_inline, comparison.missingValueCount))
                if (comparison.missingDayCount > 0) add(stringResource(R.string.comparison_gap_inline, comparison.missingDayCount))
                if (comparison.outsideCoverageCount > 0) add(stringResource(R.string.comparison_outside_inline, comparison.outsideCoverageCount))
                if (comparison.invalidCount > 0) add(stringResource(R.string.comparison_invalid_inline, comparison.invalidCount))
            }
            key(tag, comparison.windowDays) {
                val expansionBit = comparisonExpansionBit(metric, comparison.windowDays)
                val expanded = (expansionMask and expansionBit) != 0
                if (index > 0) {
                    HorizontalDivider(
                        modifier = Modifier.padding(top = 9.dp),
                        color = MaterialTheme.colorScheme.outlineVariant,
                    )
                }
                Column(Modifier.fillMaxWidth().padding(top = 8.dp)) {
                    val badge: @Composable () -> Unit = {
                        Surface(
                            shape = RoundedCornerShape(999.dp),
                            color = MaterialTheme.colorScheme.secondaryContainer,
                        ) {
                            Text(
                                stringResource(R.string.comparison_recorded_badge, comparison.measuredCount, comparison.totalDayCount),
                                color = MaterialTheme.colorScheme.onSecondaryContainer,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Medium,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                            )
                        }
                    }
                    if (largeText) {
                        Text(windowLabel, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(value, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                        Spacer(Modifier.height(4.dp))
                        badge()
                    } else {
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(windowLabel, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                Text(value, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                            }
                            Spacer(Modifier.width(8.dp))
                            badge()
                        }
                    }
                    if (issues.isNotEmpty()) {
                        Text(
                            issues.joinToString(" · "),
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            fontSize = 11.sp,
                            modifier = Modifier.padding(top = 4.dp),
                        )
                    }
                    val detailsAction = stringResource(if (expanded) R.string.hide_exact_values else R.string.show_exact_values)
                    val detailsState = stringResource(if (expanded) R.string.details_expanded else R.string.details_collapsed)
                    Box(
                        Modifier
                            .fillMaxWidth()
                            .heightIn(min = 48.dp)
                            .testTag("comparisonDetailsToggle${metric.name}${comparison.windowDays}")
                            .selectable(
                                selected = expanded,
                                enabled = true,
                                role = Role.Button,
                                onClick = { onExpansionMaskChange(expansionMask xor expansionBit) },
                            )
                            .semantics {
                                contentDescription = "$detailsAction. $exactCoverage"
                                stateDescription = detailsState
                            }
                            .padding(horizontal = 8.dp, vertical = 8.dp),
                        contentAlignment = Alignment.CenterStart,
                    ) {
                        Text(detailsAction, color = MaterialTheme.colorScheme.primary, fontSize = 11.sp, fontWeight = FontWeight.Medium)
                    }
                    AnimatedVisibility(visible = expanded, enter = enter, exit = exit) {
                        Text(
                            exactCoverage,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            fontSize = 11.sp,
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(bottom = 4.dp)
                                .testTag("comparisonExact${metric.name}${comparison.windowDays}")
                                .semantics(mergeDescendants = true) {},
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ActivityHero(modifier: Modifier, state: HealthCanvasUiState, points: List<SeriesPoint>, distance: Pair<String, String>?) {
    val domain = LocalDomainColors.current
    val day = state.selectedDay
    CanvasCard(modifier = modifier.testTag("activityHero"), containerColor = domain.activity) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(stringResource(R.string.steps), color = domain.onActivity, fontWeight = FontWeight.SemiBold)
            Spacer(Modifier.weight(1f))
            Text(stringResource(R.string.seven_days), color = domain.onActivity, fontSize = 12.sp)
        }
        Spacer(Modifier.height(10.dp))
        Row(verticalAlignment = Alignment.Bottom) {
            Text(day?.steps?.let(::numberText) ?: stringResource(R.string.no_data), color = domain.onActivity, fontSize = 34.sp, fontWeight = FontWeight.SemiBold)
            Spacer(Modifier.width(6.dp))
            Text(stringResource(R.string.steps_unit), color = domain.onActivity, fontSize = 13.sp, modifier = Modifier.padding(bottom = 5.dp))
        }
        Text(
            distance?.let { "${dateText(state.selectedDate)} · ${it.first}\u00A0${it.second}" } ?: stringResource(R.string.no_data),
            color = domain.onActivity,
            fontSize = 12.sp,
        )
        Spacer(Modifier.height(8.dp))
        TrendChart(points, domain.onActivity, stringResource(R.string.steps).lowercase(), preferredSelectedDate = state.selectedDate)
    }
}

@Composable
private fun SleepGlance(modifier: Modifier, state: HealthCanvasUiState) {
    val domain = LocalDomainColors.current
    val sleep = state.selectedDay?.sleep
    CanvasCard(modifier = modifier.testTag("sleepGlance"), containerColor = domain.sleep) {
        Text(stringResource(R.string.sleep), color = domain.onSleep, fontWeight = FontWeight.SemiBold)
        Spacer(Modifier.height(10.dp))
        Text(minutesText(sleep?.minutesAsleep), color = domain.onSleep, fontSize = 32.sp, fontWeight = FontWeight.SemiBold)
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            SleepFact(Modifier.weight(1f), stringResource(R.string.bedtime), timeText(sleep?.startTime, sleep?.startUtcOffset), domain.onSleep)
            SleepFact(Modifier.weight(1f), stringResource(R.string.wake_time), timeText(sleep?.endTime, sleep?.endUtcOffset ?: sleep?.startUtcOffset), domain.onSleep)
        }
        Spacer(Modifier.height(8.dp))
        Text(
            if (sleep == null) stringResource(R.string.no_data) else stringResource(R.string.recorded_duration_not_score),
            color = domain.onSleep,
            fontSize = 12.sp,
        )
    }
}

@Composable
private fun SleepFact(modifier: Modifier, label: String, value: String, color: androidx.compose.ui.graphics.Color) {
    Column(modifier.heightIn(min = 48.dp)) {
        Text(label, color = color, fontSize = 11.sp)
        Text(value, color = color, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
    }
}

@Composable
private fun aggregateCoverageNote(
    presentCount: Int,
    totalCount: Int,
    missingCount: Int,
    invalidCount: Int,
    completeText: String,
): String = when {
    invalidCount > 0 -> stringResource(R.string.partial_invalid_aggregate_note, presentCount, totalCount, missingCount, invalidCount)
    missingCount > 0 -> stringResource(R.string.partial_aggregate_note, presentCount, totalCount)
    else -> completeText
}


@Composable
private fun AdaptiveMetricPair(
    first: @Composable (Modifier) -> Unit,
    second: @Composable (Modifier) -> Unit,
) {
    BoxWithConstraints {
        val stacked = maxWidth < 480.dp && LocalConfiguration.current.fontScale >= 1.5f
        if (stacked) {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                first(Modifier.fillMaxWidth())
                second(Modifier.fillMaxWidth())
            }
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                first(Modifier.weight(1f))
                second(Modifier.weight(1f))
            }
        }
    }
}

@Composable
fun FitnessScreen(state: HealthCanvasUiState, listState: LazyListState, onRange: (RangeDays) -> Unit) {
    val domain = LocalDomainColors.current
    val sessions = exercisesInRange(state.rangedDays)
    val duration = exerciseMinutesAggregate(sessions)
    val distanceAggregate = exerciseDistanceAggregate(sessions)
    val calorieAggregate = exerciseCaloriesAggregate(sessions)
    val distance = distanceText(distanceAggregate.total, state.units)
    val calories = calorieAggregate.total
    val workoutKeys = remember(sessions) { stableWorkoutKeys(sessions) }
    ScreenLazyColumn(listState, Modifier.testTag("fitnessScreen")) {
        item(key = "title") { PageTitle(stringResource(R.string.tab_fitness), stringResource(R.string.fitness_subtitle)) }
        item(key = "range") { RangeSelector(state.range, onRange) }
        item(key = "summary") {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                CanvasCard(Modifier.fillMaxWidth().testTag("fitnessDuration"), containerColor = domain.fitness) {
                    Text(stringResource(R.string.duration), color = domain.onFitness, fontWeight = FontWeight.SemiBold)
                    Text(if (sessions.isEmpty() || duration.total == null) stringResource(R.string.no_data) else minutesText(duration.total), color = domain.onFitness, fontSize = 31.sp, fontWeight = FontWeight.SemiBold)
                    Text(
                        aggregateCoverageNote(duration.presentCount, sessions.size, duration.missingCount, duration.invalidCount, stringResource(R.string.recorded_workout_time)),
                        color = domain.onFitness,
                        fontSize = 12.sp,
                    )
                }
                AdaptiveMetricPair(
                    first = { modifier ->
                        MetricTile(
                            stringResource(R.string.distance),
                            distance?.first ?: stringResource(R.string.no_data),
                            distance?.second,
                            aggregateCoverageNote(distanceAggregate.presentCount, sessions.size, distanceAggregate.missingCount, distanceAggregate.invalidCount, stringResource(R.string.recorded_distance)),
                            modifier,
                        )
                    },
                    second = { modifier ->
                        MetricTile(
                            stringResource(R.string.energy),
                            calories?.let { numberText(it, 0) } ?: stringResource(R.string.no_data),
                            stringResource(R.string.unit_kcal),
                            aggregateCoverageNote(calorieAggregate.presentCount, sessions.size, calorieAggregate.missingCount, calorieAggregate.invalidCount, stringResource(R.string.estimated_from_recorded_workouts)),
                            modifier,
                        )
                    },
                )
            }
        }
        item(key = "workoutsHeader") {
            CanvasCard {
                SectionTitle(stringResource(R.string.workouts))
                Text(stringResource(R.string.workouts_source_note), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp)
                Text(stringResource(R.string.source_time_note), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 11.sp)
                if (sessions.isEmpty()) {
                    Spacer(Modifier.height(6.dp))
                    Text(stringResource(R.string.no_recorded_workout), color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
        itemsIndexed(sessions, key = { index, _ -> workoutKeys[index] }, contentType = { _, _ -> "workout" }) { index, session ->
            WorkoutListItem(session, state.units, Modifier.fillMaxWidth().testTag("workout$index"))
        }
        item(key = "stepsTrend") {
            CanvasCard {
                SectionTitle(stringResource(R.string.steps))
                TrendChart(stepsSeries(state.rangedDays), domain.onFitness, stringResource(R.string.steps).lowercase(), preferredSelectedDate = state.selectedDate)
            }
        }
    }
}

@Composable
private fun WorkoutListItem(
    session: dev.yakushevhk.healthcanvas.data.ExerciseSession,
    units: UnitSystem,
    modifier: Modifier = Modifier,
) {
    Surface(
        modifier = modifier,
        shape = androidx.compose.foundation.shape.RoundedCornerShape(12.dp),
        color = MaterialTheme.colorScheme.surface,
        border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
    ) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp)) {
            Text(session.name ?: session.type ?: stringResource(R.string.workouts), fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
            Text(
                "${timeText(session.startTime, session.startUtcOffset)}–${timeText(session.endTime, session.endUtcOffset ?: session.startUtcOffset)} · ${session.date?.let(::dateText) ?: stringResource(R.string.no_data)}",
                fontSize = 12.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            val facts = listOfNotNull(
                session.durationMinutes?.let(::minutesText),
                distanceText(session.distanceMillimeters, units)?.let { "${it.first} ${it.second}" },
                session.caloriesKcal?.let { "${numberText(it, 0)} ${stringResource(R.string.estimated_kcal)}" },
            ).joinToString(" · ")
            if (facts.isNotBlank()) {
                Text(facts, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

@Composable
fun SleepScreen(state: HealthCanvasUiState, listState: LazyListState, onRange: (RangeDays) -> Unit) {
    val domain = LocalDomainColors.current
    val sessions = sleepSessionsInRange(state.rangedDays)
    val daysThroughSelection = state.fixture?.days?.filter { it.date <= state.selectedDate } ?: state.rangedDays
    val latestEntry = daysThroughSelection.lastOrNull { it.sleep != null }
    val latest = latestEntry?.sleep
    ScreenLazyColumn(listState, Modifier.testTag("sleepScreen")) {
        item(key = "title") { PageTitle(stringResource(R.string.tab_sleep), stringResource(R.string.sleep_subtitle)) }
        item(key = "range") { RangeSelector(state.range, onRange) }
        item(key = "summary") {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                CanvasCard(Modifier.fillMaxWidth(), containerColor = domain.sleep) {
                    Text(stringResource(R.string.asleep), color = domain.onSleep, fontWeight = FontWeight.SemiBold)
                    Text(if (latest == null) stringResource(R.string.no_data) else minutesText(latest.minutesAsleep), color = domain.onSleep, fontSize = 31.sp, fontWeight = FontWeight.SemiBold)
                    Text("${minutesText(latest?.minutesInSleepPeriod)} ${stringResource(R.string.in_sleep_period)} · ${stringResource(R.string.not_quality_score)}", color = domain.onSleep, fontSize = 12.sp)
                }
                val recordedNightNote = when {
                    latestEntry == null -> stringResource(R.string.selected_day_sleep_missing)
                    state.selectedDay?.sleep == null -> stringResource(R.string.selected_day_sleep_missing_showing, dateText(latestEntry.date))
                    else -> stringResource(R.string.recorded_night_label, dateText(latestEntry.date))
                }
                Text(recordedNightNote, color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 11.sp)
                val awakeAggregate = latest?.awakeMinutesAggregate
                val awakeStageCount = awakeAggregate?.let { it.presentCount + it.missingCount + it.invalidCount } ?: 0
                val awakeMeta = when {
                    awakeAggregate == null -> "${stringResource(R.string.recorded_sessions)}: ${numberText(sessions.size)}"
                    awakeAggregate.invalidCount > 0 -> stringResource(R.string.awake_stage_coverage_invalid, awakeAggregate.presentCount, awakeStageCount, awakeAggregate.invalidCount)
                    awakeAggregate.missingCount > 0 -> stringResource(R.string.awake_stage_coverage, awakeAggregate.presentCount, awakeStageCount)
                    else -> "${stringResource(R.string.recorded_sessions)}: ${numberText(sessions.size)}"
                }
                AdaptiveMetricPair(
                    first = { modifier ->
                        MetricTile(stringResource(R.string.bedtime), timeText(latest?.startTime, latest?.startUtcOffset), null, latestEntry?.date?.let { stringResource(R.string.recorded_night_label, dateText(it)) } ?: stringResource(R.string.no_data), modifier)
                    },
                    second = { modifier ->
                        MetricTile(stringResource(R.string.awake), awakeAggregate?.total?.let(::minutesText) ?: stringResource(R.string.no_data), null, awakeMeta, modifier)
                    },
                )
            }
        }
        item(key = "hypnogram") {
            CanvasCard {
                SectionTitle(stringResource(R.string.latest_sleep_stages))
                Hypnogram(latest)
                Spacer(Modifier.height(10.dp))
                HypnogramTable(latest)
                Text(stringResource(R.string.source_time_note), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 11.sp)
            }
        }
        item(key = "durationTrend") {
            CanvasCard {
                SectionTitle(stringResource(R.string.duration_by_night))
                TrendChart(sleepDurationSeries(state.rangedDays), domain.onSleep, stringResource(R.string.unit_min), preferredSelectedDate = state.selectedDate)
            }
        }
    }
}

@Composable
fun HealthScreen(
    state: HealthCanvasUiState,
    listState: LazyListState,
    onRange: (RangeDays) -> Unit,
    selectedMetric: String,
    onSelectMetric: (String) -> Unit,
) {
    val domain = LocalDomainColors.current
    val metric = runCatching { VitalMetric.valueOf(selectedMetric) }.getOrDefault(VitalMetric.RESTING_HR)
    val points = vitalSeries(state.rangedDays, metric)
    val latest = points.lastOrNull { it.value != null }
    val unit = when (metric) {
        VitalMetric.RESTING_HR -> stringResource(R.string.bpm)
        VitalMetric.HRV -> stringResource(R.string.unit_ms)
        VitalMetric.SPO2 -> "%"
        VitalMetric.WEIGHT -> weightText(0.0, state.units)?.second ?: "kg"
    }
    val displayPoints = if (metric == VitalMetric.WEIGHT && state.units == UnitSystem.IMPERIAL) {
        points.map { it.copy(value = it.value?.times(2.2046226218)) }
    } else points
    val latestDisplay = displayPoints.lastOrNull { it.value != null }
    ScreenLazyColumn(listState, Modifier.testTag("healthScreen")) {
        item(key = "title") { PageTitle(stringResource(R.string.tab_health), stringResource(R.string.health_subtitle)) }
        item(key = "range") { RangeSelector(state.range, onRange) }
        item(key = "metrics") {
            MetricGrid(listOf(
                { m -> VitalCard(m, "vitalRestingHR", stringResource(R.string.resting_hr), state.selectedDay?.restingHeartRateBpm?.toDouble(), stringResource(R.string.bpm), VitalMetric.RESTING_HR == metric, digits = 0) { onSelectMetric(VitalMetric.RESTING_HR.name) } },
                { m -> VitalCard(m, "vitalHRV", stringResource(R.string.hrv), state.selectedDay?.hrvRmssdMs?.toDouble(), stringResource(R.string.unit_ms), VitalMetric.HRV == metric, digits = 0) { onSelectMetric(VitalMetric.HRV.name) } },
                { m -> VitalCard(m, "vitalSpO2", stringResource(R.string.spo2), state.selectedDay?.oxygenSaturationPercent, "%", VitalMetric.SPO2 == metric, digits = 1) { onSelectMetric(VitalMetric.SPO2.name) } },
                { m ->
                    val weightValue = state.selectedDay?.weightKilograms?.let { if (state.units == UnitSystem.IMPERIAL) it * 2.2046226218 else it }
                    VitalCard(m, "vitalWeight", stringResource(R.string.weight), weightValue, weightText(state.selectedDay?.weightKilograms, state.units)?.second, VitalMetric.WEIGHT == metric, digits = 1) { onSelectMetric(VitalMetric.WEIGHT.name) }
                },
            ))
        }
        item(key = "hint") {
            Text(stringResource(R.string.tap_measurement_to_inspect), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp)
        }
        item(key = "metricDetail") {
            CanvasCard(Modifier.testTag("metricDetail")) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    SectionTitle(stringResource(R.string.metric_detail), Modifier.weight(1f))
                }
                Text(vitalLabel(metric), fontWeight = FontWeight.SemiBold)
                Text(stringResource(R.string.trend), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp)
                TrendChart(displayPoints, domain.onVitals, unit, digits = if (metric == VitalMetric.WEIGHT || metric == VitalMetric.SPO2) 1 else 0, preferredSelectedDate = state.selectedDate)
                Spacer(Modifier.height(8.dp))
                HorizontalDivider()
                Spacer(Modifier.height(8.dp))
                SectionTitle(stringResource(R.string.source_completeness))
                DetailRow(stringResource(R.string.latest_value), latestDisplay?.value?.let { "${numberText(it, if (metric == VitalMetric.WEIGHT || metric == VitalMetric.SPO2) 1 else 0)} $unit" } ?: stringResource(R.string.no_data))
                DetailRow(stringResource(R.string.latest_date), latest?.date?.let(::dateText) ?: stringResource(R.string.no_data))
                DetailRow(stringResource(R.string.missing_days), coverageCounts(points).let { coverage ->
                    if (coverage.second == 0 && coverage.third == 0) {
                        stringResource(R.string.complete_returned_series)
                    } else {
                        stringResource(R.string.chart_coverage, coverage.first, points.size, coverage.second, coverage.third)
                    }
                })
                DetailRow(stringResource(R.string.interpretation), stringResource(R.string.measurement_series_only))
                DetailRow(stringResource(R.string.source_label), state.fixture?.source?.label ?: stringResource(R.string.no_data))
                Text(stringResource(R.string.source_attribution_notice), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp)
            }
        }
    }
}

@Composable
private fun VitalCard(modifier: Modifier, tag: String, label: String, value: Double?, unit: String?, selected: Boolean, digits: Int, onClick: () -> Unit) {
    CanvasCard(modifier = modifier, containerColor = if (selected) LocalDomainColors.current.vitals else MaterialTheme.colorScheme.surface) {
        Box(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
                .testTag(tag)
                .selectable(selected = selected, enabled = true, role = Role.Button, onClick = onClick),
        ) {
            Column(Modifier.fillMaxWidth()) {
                Text(label, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Row(verticalAlignment = Alignment.Bottom) {
                    Text(value?.let { numberText(it, digits) } ?: stringResource(R.string.no_data), fontSize = 25.sp, fontWeight = FontWeight.SemiBold)
                    if (unit != null) {
                        Spacer(Modifier.width(4.dp)); Text(unit, fontSize = 12.sp, modifier = Modifier.padding(bottom = 3.dp))
                    }
                }
                if (selected) Text(stringResource(R.string.selected), color = LocalDomainColors.current.onVitals, fontSize = 11.sp, fontWeight = FontWeight.Medium)
            }
        }
    }
}

@Composable
private fun vitalLabel(metric: VitalMetric): String = when (metric) {
    VitalMetric.RESTING_HR -> stringResource(R.string.resting_hr)
    VitalMetric.HRV -> stringResource(R.string.hrv)
    VitalMetric.SPO2 -> stringResource(R.string.spo2)
    VitalMetric.WEIGHT -> stringResource(R.string.weight)
}

@Composable
private fun DetailRow(label: String, value: String) {
    Row(Modifier.fillMaxWidth().padding(vertical = 5.dp)) {
        Text(label, Modifier.weight(0.42f), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, Modifier.weight(0.58f), fontSize = 12.sp)
    }
}

@Composable
fun SettingsScreen(state: HealthCanvasUiState, listState: LazyListState, viewModel: HealthCanvasViewModel) {
    ScreenLazyColumn(listState, Modifier.testTag("settingsScreen")) {
        item(key = "title") { PageTitle(stringResource(R.string.tab_settings), stringResource(R.string.independent_dashboard)) }
        item(key = "appearance") {
            CanvasCard {
                SectionTitle(stringResource(R.string.settings_appearance))
                ChoiceRow(stringResource(R.string.theme), listOf(
                    ThemeMode.SYSTEM to stringResource(R.string.theme_system),
                    ThemeMode.LIGHT to stringResource(R.string.theme_light),
                    ThemeMode.DARK to stringResource(R.string.theme_dark),
                ), state.theme) { viewModel.selectTheme(it) }
                ChoiceRow(stringResource(R.string.language), listOf(
                    LocaleOption.SYSTEM to stringResource(R.string.language_system),
                    LocaleOption.EN to "English",
                    LocaleOption.RU to "Русский",
                ), state.locale) { viewModel.selectLocale(it) }
                ChoiceRow(stringResource(R.string.units), listOf(
                    UnitSystem.METRIC to stringResource(R.string.units_metric),
                    UnitSystem.IMPERIAL to stringResource(R.string.units_imperial),
                ), state.units) { viewModel.selectUnits(it) }
            }
        }
        item(key = "fixtureMode") {
            CanvasCard {
                SectionTitle(stringResource(R.string.demo_fixture_mode))
                ChoiceRow(stringResource(R.string.fixture_mode_label), listOf(
                    FixtureMode.NORMAL to stringResource(R.string.mode_normal),
                    FixtureMode.PARTIAL to stringResource(R.string.mode_partial),
                    FixtureMode.EMPTY to stringResource(R.string.mode_empty),
                    FixtureMode.ZERO to stringResource(R.string.mode_zero),
                    FixtureMode.SPARSE to stringResource(R.string.mode_sparse),
                    FixtureMode.OFFSET to stringResource(R.string.mode_offset),
                    FixtureMode.EDGE_SLEEP to stringResource(R.string.mode_edge_sleep),
                    FixtureMode.OVERLAP to stringResource(R.string.mode_overlap),
                    FixtureMode.ERROR to stringResource(R.string.mode_error),
                ), state.fixtureMode) { viewModel.selectFixtureMode(it) }
                Text(stringResource(R.string.zero_state_note), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp)
            }
        }
        item(key = "privacy") {
            CanvasCard {
                SectionTitle(stringResource(R.string.privacy_title))
                Text(stringResource(R.string.privacy_body), fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.height(8.dp))
                Text(stringResource(R.string.offline_ready), fontWeight = FontWeight.Medium, fontSize = 13.sp)
                Text(stringResource(R.string.reduce_motion_note), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        item(key = "futureGateway") {
            CanvasCard {
                SectionTitle(stringResource(R.string.future_gateway_title))
                Text(stringResource(R.string.future_gateway_body), fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

@Composable
private fun <T> ChoiceRow(label: String, choices: List<Pair<T, String>>, selected: T, onSelect: (T) -> Unit) {
    Column(Modifier.fillMaxWidth().padding(vertical = 7.dp)) {
        Text(label, fontSize = 13.sp, fontWeight = FontWeight.Medium)
        Spacer(Modifier.height(6.dp))
        val largeText = LocalConfiguration.current.fontScale >= 1.5f
        if (largeText) {
            choices.forEach { (value, text) ->
                FilterChip(
                    selected = selected == value,
                    onClick = { onSelect(value) },
                    label = { Text(text, maxLines = 1) },
                    modifier = Modifier.fillMaxWidth().padding(vertical = 3.dp).heightIn(min = 56.dp).testTag("choice$value"),
                )
            }
        } else {
            choices.chunked(2).forEach { rowItems ->
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth().padding(vertical = 3.dp)) {
                    rowItems.forEach { (value, text) ->
                        FilterChip(selected = selected == value, onClick = { onSelect(value) }, label = { Text(text, maxLines = 1) }, modifier = Modifier.weight(1f).heightIn(min = 48.dp).testTag("choice$value"))
                    }
                    if (rowItems.size == 1) Spacer(Modifier.weight(1f))
                }
            }
        }
    }
}
