package dev.yakushevhk.healthcanvas.ui

import android.app.DatePickerDialog
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.yakushevhk.healthcanvas.R
import dev.yakushevhk.healthcanvas.data.DayPresence
import dev.yakushevhk.healthcanvas.data.RangeDays
import dev.yakushevhk.healthcanvas.data.SeriesPoint
import dev.yakushevhk.healthcanvas.data.SleepSession
import dev.yakushevhk.healthcanvas.data.coverageCounts
import dev.yakushevhk.healthcanvas.data.parseDateTimeMillis
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlin.math.max
import kotlin.math.min

/** Android DatePicker accepts millis in the device/default-zone civil calendar,
 * not UTC-midnight instants. The max value is the inclusive end of the civil day
 * so DST-shortened or UTC-offset date ends cannot expose an out-of-range day. */
fun datePickerCivilStartMillis(date: LocalDate, zone: ZoneId = ZoneId.systemDefault()): Long =
    date.atStartOfDay(zone).toInstant().toEpochMilli()

fun datePickerCivilEndMillis(date: LocalDate, zone: ZoneId = ZoneId.systemDefault()): Long =
    date.plusDays(1).atStartOfDay(zone).toInstant().minusMillis(1).toEpochMilli()

fun civilDateWithinBounds(candidate: LocalDate, minDate: LocalDate?, maxDate: LocalDate?): Boolean =
    (minDate == null || !candidate.isBefore(minDate)) && (maxDate == null || !candidate.isAfter(maxDate))

@Composable
fun CanvasCard(
    modifier: Modifier = Modifier,
    containerColor: Color = MaterialTheme.colorScheme.surface,
    content: @Composable ColumnScope.() -> Unit,
) {
    Card(
        modifier = modifier,
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = containerColor),
        border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
    ) {
        Column(Modifier.padding(16.dp), content = content)
    }
}

@Composable
fun DemoBadge(modifier: Modifier = Modifier, compact: Boolean = false) {
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(999.dp),
        color = MaterialTheme.colorScheme.primaryContainer,
    ) {
        Text(
            stringResource(if (compact) R.string.compact_demo_badge else R.string.synthetic_demo_badge),
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
            color = MaterialTheme.colorScheme.onPrimaryContainer,
            fontSize = 12.sp,
            fontWeight = FontWeight.Medium,
        )
    }
}

@Composable
fun SectionTitle(text: String, modifier: Modifier = Modifier) {
    Text(text, modifier = modifier.semantics { heading() }, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
}

@Composable
fun DateController(
    date: String,
    minDate: String?,
    maxDate: String?,
    onShift: (Long) -> Unit,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val parsedDate = runCatching { LocalDate.parse(date) }.getOrNull()
    val parsedMin = minDate?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
    val parsedMax = maxDate?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
    val canGoBack = parsedDate != null && (parsedMin == null || parsedDate.isAfter(parsedMin))
    val canGoForward = parsedDate != null && (parsedMax == null || parsedDate.isBefore(parsedMax))
    Row(
        modifier = modifier.fillMaxWidth().heightIn(min = 48.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        val previousLabel = stringResource(R.string.date_previous)
        IconButton(
            onClick = { onShift(-1) },
            enabled = canGoBack,
            modifier = Modifier.size(48.dp).testTag("datePrevious").semantics { contentDescription = previousLabel },
        ) {
            Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, contentDescription = null)
        }
        TextButton(
            onClick = {
                val parsed = parsedDate ?: LocalDate.now()
                val dialog = DatePickerDialog(context, { _, year, month, day ->
                    val candidate = LocalDate.of(year, month + 1, day).toString()
                    val valid = civilDateWithinBounds(LocalDate.parse(candidate), parsedMin, parsedMax)
                    if (valid) onSelect(candidate)
                }, parsed.year, parsed.monthValue - 1, parsed.dayOfMonth)
                parsedMin?.let { dialog.datePicker.minDate = datePickerCivilStartMillis(it) }
                parsedMax?.let { dialog.datePicker.maxDate = datePickerCivilEndMillis(it) }
                dialog.show()
            },
            modifier = Modifier.weight(1f).heightIn(min = 48.dp).testTag("datePicker"),
        ) {
            Text(dateText(date), fontWeight = FontWeight.Medium)
        }
        val nextLabel = stringResource(R.string.date_next)
        IconButton(
            onClick = { onShift(1) },
            enabled = canGoForward,
            modifier = Modifier.size(48.dp).testTag("dateNext").semantics { contentDescription = nextLabel },
        ) {
            Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null)
        }
    }
}

@Composable
fun RangeSelector(selected: RangeDays, onSelect: (RangeDays) -> Unit, modifier: Modifier = Modifier) {
    val largeText = LocalConfiguration.current.fontScale >= 1.5f
    val chips: @Composable (Modifier) -> Unit = { chipModifier ->
        RangeDays.entries.forEach { range ->
            val label = when (range) {
                RangeDays.DAY -> stringResource(R.string.range_day)
                RangeDays.WEEK -> stringResource(R.string.range_week)
                RangeDays.MONTH -> stringResource(R.string.range_month)
            }
            FilterChip(
                selected = selected == range,
                onClick = { onSelect(range) },
                label = { Text(label) },
                modifier = chipModifier.testTag("range${range.name}"),
            )
        }
    }
    if (largeText) {
        Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            chips(Modifier.fillMaxWidth().heightIn(min = 56.dp))
        }
    } else {
        Row(modifier = modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            chips(Modifier.weight(1f).heightIn(min = 48.dp))
        }
    }
}

@Composable
fun MetricTile(
    label: String,
    value: String,
    unit: String?,
    meta: String,
    modifier: Modifier = Modifier,
    accentColor: Color = MaterialTheme.colorScheme.surface,
) {
    CanvasCard(modifier = modifier, containerColor = accentColor) {
        Text(label, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2)
        Spacer(Modifier.height(8.dp))
        Row(verticalAlignment = Alignment.Bottom) {
            Text(value, style = MaterialTheme.typography.headlineMedium.copy(fontSize = 28.sp, fontWeight = FontWeight.SemiBold, fontFeatureSettings = "tnum"))
            if (!unit.isNullOrBlank()) {
                Spacer(Modifier.width(5.dp))
                Text(unit, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(bottom = 4.dp))
            }
        }
        Spacer(Modifier.height(4.dp))
        Text(meta, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2)
    }
}

@Composable
fun EmptyState(title: String, body: String, modifier: Modifier = Modifier) {
    CanvasCard(modifier = modifier.fillMaxWidth()) {
        Text(title, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
        Spacer(Modifier.height(6.dp))
        Text(body, color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp)
    }
}

@Composable
fun ErrorState(message: String, onRetry: () -> Unit, modifier: Modifier = Modifier) {
    CanvasCard(modifier = modifier.fillMaxWidth().testTag("errorState")) {
        Text(stringResource(R.string.fixture_error_title), fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
        Spacer(Modifier.height(6.dp))
        Text(stringResource(R.string.fixture_error_body), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp)
        Spacer(Modifier.height(4.dp))
        Text(message, color = MaterialTheme.colorScheme.error, fontSize = 12.sp)
        Spacer(Modifier.height(10.dp))
        Button(onClick = onRetry, modifier = Modifier.heightIn(min = 48.dp).testTag("retryButton")) {
            Text(stringResource(R.string.retry))
        }
    }
}

@Composable
fun TrendChart(
    points: List<SeriesPoint>,
    color: Color,
    unit: String,
    digits: Int = 0,
    modifier: Modifier = Modifier,
    preferredSelectedDate: String? = null,
) {
    val valid = remember(points) {
        points.mapIndexedNotNull { index, point ->
            point.value?.takeIf { it.isFinite() }?.let { index to it }
        }
    }
    val axis = MaterialTheme.colorScheme.onSurfaceVariant
    val grid = MaterialTheme.colorScheme.outline
    val pointFill = MaterialTheme.colorScheme.surface
    val noData = stringResource(R.string.no_data)
    val outsideCoverage = stringResource(R.string.outside_coverage)
    val missingDay = stringResource(R.string.missing_day)
    val coverage = coverageCounts(points)
    val chartHeight = when {
        LocalConfiguration.current.screenHeightDp < 560 -> 96.dp
        LocalConfiguration.current.fontScale >= 1.5f -> 136.dp
        else -> 124.dp
    }
    var expanded by rememberSaveable(points) { mutableStateOf(false) }

    fun statusText(point: SeriesPoint): String = when {
        point.presence == DayPresence.OUTSIDE_COVERAGE -> outsideCoverage
        point.presence == DayPresence.MISSING_DAY -> missingDay
        else -> point.value?.takeIf { it.isFinite() }?.let { "${numberText(it, digits)} $unit" } ?: noData
    }

    Column(modifier = modifier.fillMaxWidth()) {
        if (valid.isEmpty()) {
            EmptyState(stringResource(R.string.no_measurements), stringResource(R.string.empty_state_body), Modifier.fillMaxWidth())
        } else {
            val density = LocalDensity.current
            val values = valid.map { it.second }
            val actualMin = values.minOrNull() ?: 0.0
            val actualMax = values.maxOrNull() ?: actualMin
            val (domainMin, domainMax) = remember(values) { trendValueDomain(values) }
            val defaultIndex = remember(points, preferredSelectedDate) {
                points.indexOfFirst { it.date == preferredSelectedDate }
                    .takeIf { it >= 0 }
                    ?: valid.lastOrNull()?.first
                    ?: points.lastIndex.coerceAtLeast(0)
            }
            var selectedIndex by rememberSaveable(points, preferredSelectedDate) { mutableStateOf(defaultIndex) }
            val currentSelectedIndex = selectedIndex.coerceIn(0, points.lastIndex)
            val selectedPoint = points[currentSelectedIndex]
            val selectedStatus = statusText(selectedPoint)
            val selectedDateLabel = shortDayLabel(selectedPoint.date)
            val previousPointLabel = stringResource(R.string.chart_previous_point)
            val nextPointLabel = stringResource(R.string.chart_next_point)
            val accessibilitySummary = stringResource(
                R.string.chart_accessibility_summary,
                valid.size,
                points.size,
                numberText(actualMin, digits),
                numberText(actualMax, digits),
                unit,
                selectedDateLabel,
                selectedStatus,
            )

            fun selectIndex(index: Int) {
                selectedIndex = index.coerceIn(0, points.lastIndex)
            }

            BoxWithConstraints(Modifier.fillMaxWidth()) {
                val widthPx = with(density) { maxWidth.toPx() }
                val textSizePx = with(density) { 11.sp.toPx() }
                val labelPaddingPx = with(density) { 10.dp.toPx() }
                val minLeftPx = with(density) { 34.dp.toPx() }
                val rightPx = with(density) { 14.dp.toPx() }
                val topPx = with(density) { 12.dp.toPx() }
                val bottomPx = textSizePx + with(density) { 12.dp.toPx() }
                val maxLeftPx = (widthPx * 0.30f).coerceAtLeast(minLeftPx)
                val yLabelWidthPx = (maxLeftPx - labelPaddingPx).coerceAtLeast(1f)
                val strokeWidthPx = with(density) { 3.dp.toPx() }
                val gridWidthPx = with(density) { 1.dp.toPx() }
                val outerRadiusPx = with(density) { 5.dp.toPx() }
                val innerRadiusPx = with(density) { 3.dp.toPx() }
                val selectedOuterRadiusPx = with(density) { 7.dp.toPx() }
                val measurePaint = remember(textSizePx) {
                    android.graphics.Paint().apply {
                        textSize = textSizePx
                        isAntiAlias = true
                    }
                }

                fun fittedAxisLabel(value: Double): String {
                    val exactLabel = numberText(value, digits)
                    return if (measurePaint.measureText(exactLabel) <= yLabelWidthPx) {
                        exactLabel
                    } else {
                        compactNumberText(value, digits)
                    }
                }

                val maxLabel = fittedAxisLabel(actualMax)
                val minLabel = if (actualMin == actualMax) "" else fittedAxisLabel(actualMin)
                val measuredLabelWidth = maxOf(measurePaint.measureText(maxLabel), measurePaint.measureText(minLabel))
                val leftPx = (measuredLabelWidth + labelPaddingPx).coerceIn(minLeftPx, maxLeftPx)

                fun selectAt(xPosition: Float) {
                    selectIndex(nearestSeriesIndex(xPosition, widthPx, leftPx, rightPx, points.size))
                }

                val renderInput = rememberUpdatedState(
                    TrendRenderInput(
                        points = points,
                        valid = valid,
                        minValue = domainMin,
                        maxValue = domainMax,
                        lineColor = color,
                        axisColor = axis,
                        gridColor = grid,
                        pointFill = pointFill,
                        localeLanguage = locale().language,
                        selectedIndex = currentSelectedIndex,
                        maxLabel = maxLabel,
                        minLabel = minLabel,
                        startLabel = shortDayLabel(points.first().date),
                        endLabel = shortDayLabel(points.last().date),
                        leftInset = leftPx,
                        rightInset = rightPx,
                        topInset = topPx,
                        bottomInset = bottomPx,
                        textSize = textSizePx,
                        strokeWidth = strokeWidthPx,
                        gridWidth = gridWidthPx,
                        outerRadius = outerRadiusPx,
                        innerRadius = innerRadiusPx,
                        selectedOuterRadius = selectedOuterRadiusPx,
                    ),
                )
                Canvas(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(chartHeight)
                        .testTag("trendChart")
                        .semantics {
                            contentDescription = accessibilitySummary
                            stateDescription = selectedStatus
                            customActions = listOf(
                                CustomAccessibilityAction(previousPointLabel) {
                                    if (currentSelectedIndex > 0) {
                                        selectIndex(currentSelectedIndex - 1)
                                        true
                                    } else false
                                },
                                CustomAccessibilityAction(nextPointLabel) {
                                    if (currentSelectedIndex < points.lastIndex) {
                                        selectIndex(currentSelectedIndex + 1)
                                        true
                                    } else false
                                },
                            )
                        }
                        .pointerInput(points.size, widthPx, leftPx, rightPx) {
                            detectTapGestures { offset -> selectAt(offset.x) }
                        }
                        .pointerInput(points.size, widthPx, leftPx, rightPx) {
                            detectHorizontalDragGestures { change, _ ->
                                change.consume()
                                selectAt(change.position.x)
                            }
                        }
                        .onKeyEvent { event ->
                            if (event.type != KeyEventType.KeyDown) {
                                false
                            } else when (event.key) {
                                Key.DirectionLeft -> {
                                    if (currentSelectedIndex > 0) selectIndex(currentSelectedIndex - 1)
                                    true
                                }
                                Key.DirectionRight -> {
                                    if (currentSelectedIndex < points.lastIndex) selectIndex(currentSelectedIndex + 1)
                                    true
                                }
                                else -> false
                            }
                        }
                        .focusable()
                        .drawWithCache {
                            val input = renderInput.value
                            val cachedPoints = input.points
                            val cachedValid = input.valid
                            val left = input.leftInset
                            val right = input.rightInset
                            val top = input.topInset
                            val bottom = input.bottomInset
                            val width = (size.width - left - right).coerceAtLeast(1f)
                            val height = (size.height - top - bottom).coerceAtLeast(1f)
                            fun x(index: Int): Float = left + if (cachedPoints.size == 1) width / 2f else width * index / (cachedPoints.size - 1).toFloat()
                            fun y(value: Double): Float = top + height * (1f - normalizeTrendValue(value, input.minValue, input.maxValue))
                            val path = Path()
                            var previousIndex: Int? = null
                            cachedValid.forEach { (index, value) ->
                                if (previousIndex == index - 1) path.lineTo(x(index), y(value)) else path.moveTo(x(index), y(value))
                                previousIndex = index
                            }
                            val centers = cachedValid.map { (index, value) -> index to Offset(x(index), y(value)) }
                            val paint = android.graphics.Paint().apply {
                                this.color = input.axisColor.toArgb()
                                textSize = input.textSize
                                isAntiAlias = true
                            }
                            val endLabelWidth = paint.measureText(input.endLabel)
                            val startLabelWidth = paint.measureText(input.startLabel)
                            val dateSpacing = 8.dp.toPx()
                            val drawBothDates = startLabelWidth + endLabelWidth + dateSpacing <= width
                            val selectedX = x(input.selectedIndex)
                            val selectedCenter = centers.firstOrNull { it.first == input.selectedIndex }?.second
                            onDrawBehind {
                                repeat(3) { line ->
                                    val yy = top + height * line / 2f
                                    drawLine(input.gridColor, Offset(left, yy), Offset(size.width - right, yy), input.gridWidth)
                                }
                                drawLine(
                                    input.lineColor.copy(alpha = 0.34f),
                                    Offset(selectedX, top),
                                    Offset(selectedX, top + height),
                                    input.gridWidth,
                                )
                                if (cachedValid.size > 1) drawPath(path, input.lineColor, style = Stroke(width = input.strokeWidth))
                                centers.forEach { (index, center) ->
                                    val outer = if (index == input.selectedIndex) input.selectedOuterRadius else input.outerRadius
                                    drawCircle(input.pointFill, radius = outer, center = center)
                                    drawCircle(input.lineColor, radius = if (index == input.selectedIndex) input.outerRadius else input.innerRadius, center = center)
                                }
                                if (selectedCenter == null) {
                                    drawCircle(input.lineColor, radius = input.innerRadius, center = Offset(selectedX, top + height))
                                }
                                drawContext.canvas.nativeCanvas.drawText(input.maxLabel, 4.dp.toPx(), top + input.textSize * 0.85f, paint)
                                drawContext.canvas.nativeCanvas.drawText(input.minLabel, 4.dp.toPx(), top + height, paint)
                                val baseline = size.height - 6.dp.toPx()
                                if (drawBothDates) {
                                    drawContext.canvas.nativeCanvas.drawText(input.startLabel, left, baseline, paint)
                                    drawContext.canvas.nativeCanvas.drawText(input.endLabel, size.width - right - endLabelWidth, baseline, paint)
                                } else if (endLabelWidth <= width) {
                                    drawContext.canvas.nativeCanvas.drawText(input.endLabel, size.width - right - endLabelWidth, baseline, paint)
                                } else if (startLabelWidth <= width) {
                                    drawContext.canvas.nativeCanvas.drawText(input.startLabel, left, baseline, paint)
                                }
                            }
                        },
                ) {}
            }
            Text(
                stringResource(R.string.chart_selected_point, selectedDateLabel, selectedStatus),
                fontSize = 12.sp,
                fontWeight = FontWeight.Medium,
                modifier = Modifier.fillMaxWidth().padding(top = 2.dp).testTag("trendSelectedValue"),
            )
        }
        val coverageText = stringResource(R.string.chart_coverage, coverage.first, points.size, coverage.second, coverage.third)
        val exactToggle: @Composable () -> Unit = {
            TextButton(
                onClick = { expanded = !expanded },
                modifier = Modifier.heightIn(min = 48.dp).testTag("toggleExactValues"),
            ) {
                Text(if (expanded) stringResource(R.string.hide_exact_values) else stringResource(R.string.show_exact_values))
            }
        }
        if (LocalConfiguration.current.fontScale >= 1.5f) {
            Column {
                Text(
                    coverageText,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    fontSize = 11.sp,
                    modifier = Modifier.padding(top = 2.dp),
                )
                exactToggle()
            }
        } else {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    coverageText,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    fontSize = 11.sp,
                    modifier = Modifier.weight(1f).padding(top = 2.dp),
                )
                exactToggle()
            }
        }
        if (expanded) {
            Column(Modifier.fillMaxWidth().testTag("trendExactTable")) {
                val largeText = LocalConfiguration.current.fontScale >= 1.5f
                points.forEach { point ->
                    val valueText = statusText(point)
                    if (largeText) {
                        Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                            Text(shortDayLabel(point.date), fontSize = 12.sp, fontWeight = FontWeight.Medium)
                            Text(valueText, fontSize = 12.sp)
                        }
                    } else {
                        Row(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                            Text(shortDayLabel(point.date), Modifier.weight(0.38f), fontSize = 12.sp)
                            Text(valueText, Modifier.weight(0.62f), fontSize = 12.sp)
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun Hypnogram(session: SleepSession?, modifier: Modifier = Modifier) {
    if (session == null || session.stages.isEmpty()) {
        EmptyState(stringResource(R.string.no_data), stringResource(R.string.empty_state_body), modifier)
        return
    }
    val order = listOf("AWAKE", "REM", "LIGHT", "DEEP", UNKNOWN_SLEEP_STAGE_TYPE)
    val labels = mapOf(
        "AWAKE" to stringResource(R.string.stage_awake),
        "REM" to stringResource(R.string.rem),
        "LIGHT" to stringResource(R.string.light),
        "DEEP" to stringResource(R.string.deep),
        UNKNOWN_SLEEP_STAGE_TYPE to stringResource(R.string.stage_unknown),
    )
    val shortLabels = mapOf(
        "AWAKE" to stringResource(R.string.stage_awake_short),
        "REM" to stringResource(R.string.stage_rem_short),
        "LIGHT" to stringResource(R.string.stage_light_short),
        "DEEP" to stringResource(R.string.stage_deep_short),
        UNKNOWN_SLEEP_STAGE_TYPE to stringResource(R.string.stage_unknown_short),
    )
    val colors = mapOf(
        "AWAKE" to Color(0xFFB99E67),
        "REM" to Color(0xFF8FA6DB),
        "LIGHT" to Color(0xFFA79BD8),
        "DEEP" to Color(0xFF584889),
        UNKNOWN_SLEEP_STAGE_TYPE to Color(0xFF8A8F98),
    )
    val geometry = remember(session) { hypnogramTimeline(session) }
    if (geometry == null) {
        EmptyState(stringResource(R.string.no_data), stringResource(R.string.empty_state_body), modifier)
        return
    }
    var selectedEntryIndex by remember(session) {
        mutableStateOf(geometry.segments.lastOrNull()?.index ?: session.stages.lastIndex)
    }
    selectedEntryIndex = selectedEntryIndex.coerceIn(0, session.stages.lastIndex)
    val noData = stringResource(R.string.no_data)
    val minuteUnit = stringResource(R.string.unit_min)
    @Composable
    fun exactEntry(index: Int): String {
        val stage = session.stages[index]
        val label = exactStageLabel(stage.type)
        val range = "${timeText(stage.startTime, session.startUtcOffset)}–${timeText(stage.endTime, session.endUtcOffset ?: session.startUtcOffset)}"
        val duration = stage.minutes?.let { "${numberText(it)} $minuteUnit" } ?: noData
        return stringResource(R.string.hypnogram_selected_stage, range, duration).let { "$label $it" }
    }
    val selectedExact = exactEntry(selectedEntryIndex)
    val summary = stringResource(
        R.string.hypnogram_accessibility_summary,
        geometry.timedEntryCount,
        geometry.totalEntryCount,
        geometry.unknownTypeCount,
    )
    val previousLabel = stringResource(R.string.hypnogram_previous_stage)
    val nextLabel = stringResource(R.string.hypnogram_next_stage)
    val labelColor = MaterialTheme.colorScheme.onSurfaceVariant
    val selectionColor = MaterialTheme.colorScheme.primary
    val fontScale = LocalConfiguration.current.fontScale
    val renderInput = rememberUpdatedState(
        HypnogramRenderInput(
            geometry = geometry,
            labels = labels,
            shortLabels = shortLabels,
            colors = colors,
            labelColor = labelColor,
            selectionColor = selectionColor,
            startUtcOffset = session.startUtcOffset,
            endUtcOffset = session.endUtcOffset ?: session.startUtcOffset,
            localeLanguage = locale().language,
            selectedEntryIndex = selectedEntryIndex,
        ),
    )
    Column(modifier = modifier.fillMaxWidth()) {
        Canvas(
            modifier = Modifier
                .fillMaxWidth()
                .height(if (fontScale >= 1.5f) 208.dp else 136.dp)
                .testTag("hypnogram")
                .semantics {
                    contentDescription = summary
                    stateDescription = selectedExact
                    customActions = listOf(
                        CustomAccessibilityAction(previousLabel) {
                            if (selectedEntryIndex > 0) {
                                selectedEntryIndex--
                                true
                            } else false
                        },
                        CustomAccessibilityAction(nextLabel) {
                            if (selectedEntryIndex < session.stages.lastIndex) {
                                selectedEntryIndex++
                                true
                            } else false
                        },
                    )
                }
                .onKeyEvent { event ->
                    if (event.type != KeyEventType.KeyDown) {
                        false
                    } else when (event.key) {
                        Key.DirectionLeft -> {
                            if (selectedEntryIndex > 0) selectedEntryIndex--
                            true
                        }
                        Key.DirectionRight -> {
                            if (selectedEntryIndex < session.stages.lastIndex) selectedEntryIndex++
                            true
                        }
                        else -> false
                    }
                }
                .focusable()
                .drawWithCache {
                    val input = renderInput.value
                    val cachedGeometry = input.geometry
                    val textSize = 11.sp.toPx()
                    val paint = android.graphics.Paint().apply {
                        color = input.labelColor.toArgb()
                        this.textSize = textSize
                        isAntiAlias = true
                    }
                    val labelCap = size.width * if (fontScale >= 1.5f) 0.45f else 0.34f
                    val fittedLabels = order.associateWith { type ->
                        val full = input.labels[type] ?: type
                        val short = input.shortLabels[type] ?: full
                        if (paint.measureText(full) <= labelCap) full else short
                    }
                    val measuredLabelWidth = fittedLabels.values.maxOf { paint.measureText(it) }
                    val labelWidth = (measuredLabelWidth + 8.dp.toPx())
                        .coerceAtMost(size.width * 0.45f)
                        .coerceAtLeast(48.dp.toPx())
                    val stackedAxisLabels = fontScale >= 1.5f
                    val axisHeight = if (stackedAxisLabels) 2 * (textSize + 8.dp.toPx()) else textSize + 10.dp.toPx()
                    val rowCount = if (cachedGeometry.segments.any { it.type == UNKNOWN_SLEEP_STAGE_TYPE }) 5 else 4
                    val rowHeight = ((size.height - axisHeight) / rowCount).coerceAtLeast(12.dp.toPx())
                    val barHeight = (rowHeight * 0.52f).coerceAtLeast(6.dp.toPx())
                    val plotRight = size.width - 4.dp.toPx()
                    val plotWidth = (plotRight - labelWidth).coerceAtLeast(1f)
                    val corner = CornerRadius(4.dp.toPx(), 4.dp.toPx())
                    val startLabel = timeText(Instant.ofEpochMilli(cachedGeometry.startMs).toString(), input.startUtcOffset)
                    val midLabel = timeText(Instant.ofEpochMilli((cachedGeometry.startMs + cachedGeometry.endMs) / 2).toString(), input.startUtcOffset)
                    val endLabel = timeText(Instant.ofEpochMilli(cachedGeometry.endMs).toString(), input.endUtcOffset)
                    val bars = cachedGeometry.segments.map { segment ->
                        val x = labelWidth + plotWidth * segment.startFraction
                        val width = (plotWidth * segment.widthFraction).coerceAtMost(plotRight - x).coerceAtLeast(0f)
                        val y = rowHeight * segment.row + (rowHeight - barHeight) / 2f
                        HypnogramBar(
                            index = segment.index,
                            x = x,
                            y = y,
                            width = width,
                            color = input.colors[segment.type] ?: input.colors.getValue(UNKNOWN_SLEEP_STAGE_TYPE),
                        )
                    }
                    onDrawBehind {
                        order.take(rowCount).forEachIndexed { index, type ->
                            val baseline = rowHeight * index + rowHeight * 0.68f
                            drawContext.canvas.nativeCanvas.drawText(fittedLabels[type] ?: type, 0f, baseline, paint)
                        }
                        bars.forEach { bar ->
                            if (bar.width > 0f) {
                                drawRoundRect(
                                    color = bar.color,
                                    topLeft = Offset(bar.x, bar.y),
                                    size = Size(bar.width, barHeight),
                                    cornerRadius = corner,
                                )
                                if (bar.index == input.selectedEntryIndex) {
                                    drawRoundRect(
                                        color = input.selectionColor,
                                        topLeft = Offset(bar.x - 1.dp.toPx(), bar.y - 1.dp.toPx()),
                                        size = Size(bar.width + 2.dp.toPx(), barHeight + 2.dp.toPx()),
                                        cornerRadius = corner,
                                        style = Stroke(width = 1.5.dp.toPx()),
                                    )
                                }
                            }
                        }
                        val axisBaseline = size.height - 4.dp.toPx()
                        val startWidth = paint.measureText(startLabel)
                        val endWidth = paint.measureText(endLabel)
                        val endX = plotRight - endWidth
                        val gap = 6.dp.toPx()
                        if (stackedAxisLabels) {
                            val startBaseline = size.height - axisHeight + textSize
                            drawContext.canvas.nativeCanvas.drawText(startLabel, labelWidth, startBaseline, paint)
                            drawContext.canvas.nativeCanvas.drawText(endLabel, endX.coerceAtLeast(labelWidth), axisBaseline, paint)
                        } else {
                            val endFits = endX - (labelWidth + startWidth) >= gap
                            drawContext.canvas.nativeCanvas.drawText(startLabel, labelWidth, axisBaseline, paint)
                            if (endFits) drawContext.canvas.nativeCanvas.drawText(endLabel, endX, axisBaseline, paint)
                            val midWidth = paint.measureText(midLabel)
                            val midX = labelWidth + (plotWidth - midWidth) / 2f
                            if (endFits && midX - (labelWidth + startWidth) >= gap && endX - (midX + midWidth) >= gap) {
                                drawContext.canvas.nativeCanvas.drawText(midLabel, midX, axisBaseline, paint)
                            }
                        }
                    }
                },
        ) {}
        Text(
            selectedExact,
            modifier = Modifier.padding(top = 6.dp).testTag("hypnogramSelectedStage"),
            fontSize = 12.sp,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

private data class HypnogramRenderInput(
    val geometry: HypnogramTimeline,
    val labels: Map<String, String>,
    val shortLabels: Map<String, String>,
    val colors: Map<String, Color>,
    val labelColor: Color,
    val selectionColor: Color,
    val startUtcOffset: String?,
    val endUtcOffset: String?,
    val localeLanguage: String,
    val selectedEntryIndex: Int,
)

private data class TrendRenderInput(
    val points: List<SeriesPoint>,
    val valid: List<Pair<Int, Double>>,
    val minValue: Double,
    val maxValue: Double,
    val lineColor: Color,
    val axisColor: Color,
    val gridColor: Color,
    val pointFill: Color,
    val localeLanguage: String,
    val selectedIndex: Int,
    val maxLabel: String,
    val minLabel: String,
    val startLabel: String,
    val endLabel: String,
    val leftInset: Float,
    val rightInset: Float,
    val topInset: Float,
    val bottomInset: Float,
    val textSize: Float,
    val strokeWidth: Float,
    val gridWidth: Float,
    val outerRadius: Float,
    val innerRadius: Float,
    val selectedOuterRadius: Float,
)

private data class HypnogramBar(
    val index: Int,
    val x: Float,
    val y: Float,
    val width: Float,
    val color: Color,
)

@Composable
fun HypnogramTable(session: SleepSession?, modifier: Modifier = Modifier) {
    if (session == null || session.stages.isEmpty()) return
    Column(modifier = modifier.fillMaxWidth().testTag("hypnogramTable")) {
        Text(stringResource(R.string.exact_values), fontWeight = FontWeight.Medium, fontSize = 13.sp)
        val largeText = LocalConfiguration.current.fontScale >= 1.5f
        session.stages.forEach { stage ->
            val timeRange = "${timeText(stage.startTime, session.startUtcOffset)}–${timeText(stage.endTime, session.endUtcOffset ?: session.startUtcOffset)}"
            val duration = stage.minutes?.let { "${numberText(it)} ${stringResource(R.string.unit_min)}" } ?: stringResource(R.string.no_data)
            if (largeText) {
                Column(modifier = Modifier.fillMaxWidth().padding(vertical = 5.dp)) {
                    Text(exactStageLabel(stage.type), fontSize = 12.sp, fontWeight = FontWeight.Medium)
                    Text(timeRange, fontSize = 12.sp)
                    Text(duration, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            } else {
                Row(modifier = Modifier.fillMaxWidth().padding(vertical = 5.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(exactStageLabel(stage.type), modifier = Modifier.weight(1f), fontSize = 12.sp)
                    Text(timeRange, fontSize = 12.sp)
                    Text(duration, fontSize = 12.sp)
                }
            }
        }
    }
}

@Composable
fun exactStageLabel(type: String): String = when (type.uppercase()) {
    "AWAKE" -> stringResource(R.string.stage_awake)
    "OUT_OF_BED" -> stringResource(R.string.stage_out_of_bed)
    "REM" -> stringResource(R.string.rem)
    "LIGHT" -> stringResource(R.string.light)
    "DEEP" -> stringResource(R.string.deep)
    UNKNOWN_SLEEP_STAGE_TYPE -> stringResource(R.string.stage_unknown)
    else -> "${stringResource(R.string.stage_unknown)} ($type)"
}
