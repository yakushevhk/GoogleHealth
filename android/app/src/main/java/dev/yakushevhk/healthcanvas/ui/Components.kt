package dev.yakushevhk.healthcanvas.ui

import android.app.DatePickerDialog
import androidx.compose.foundation.Canvas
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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.yakushevhk.healthcanvas.R
import dev.yakushevhk.healthcanvas.data.RangeDays
import dev.yakushevhk.healthcanvas.data.SeriesPoint
import dev.yakushevhk.healthcanvas.data.SleepSession
import java.time.Instant
import java.time.LocalDate
import kotlin.math.max
import kotlin.math.min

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
fun DemoBadge(modifier: Modifier = Modifier) {
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(999.dp),
        color = MaterialTheme.colorScheme.primaryContainer,
    ) {
        Text(
            stringResource(R.string.synthetic_demo_badge),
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
    onShift: (Long) -> Unit,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    Row(
        modifier = modifier.fillMaxWidth().heightIn(min = 48.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(onClick = { onShift(-1) }, modifier = Modifier.size(48.dp).testTag("datePrevious")) {
            Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, contentDescription = stringResource(R.string.date_previous))
        }
        TextButton(
            onClick = {
                val parsed = runCatching { LocalDate.parse(date) }.getOrDefault(LocalDate.now())
                DatePickerDialog(context, { _, year, month, day ->
                    onSelect(LocalDate.of(year, month + 1, day).toString())
                }, parsed.year, parsed.monthValue - 1, parsed.dayOfMonth).show()
            },
            modifier = Modifier.weight(1f).heightIn(min = 48.dp).testTag("datePicker"),
        ) {
            Text(dateText(date), fontWeight = FontWeight.Medium)
        }
        IconButton(onClick = { onShift(1) }, modifier = Modifier.size(48.dp).testTag("dateNext")) {
            Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = stringResource(R.string.date_next))
        }
    }
}

@Composable
fun RangeSelector(selected: RangeDays, onSelect: (RangeDays) -> Unit, modifier: Modifier = Modifier) {
    Row(modifier = modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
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
                modifier = Modifier.weight(1f).heightIn(min = 48.dp).testTag("range${range.name}"),
            )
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
) {
    val valid = points.mapIndexedNotNull { index, point -> point.value?.let { index to it } }
    val axis = MaterialTheme.colorScheme.onSurfaceVariant
    val grid = MaterialTheme.colorScheme.outline
    val noData = stringResource(R.string.no_data)
    val exact = points.joinToString(separator = "; ") { "${shortDayLabel(it.date)}: ${it.value?.let { v -> numberText(v, digits) } ?: noData} $unit" }
    if (valid.isEmpty()) {
        EmptyState(stringResource(R.string.no_measurements), stringResource(R.string.empty_state_body), modifier)
        return
    }
    Canvas(
        modifier = modifier
            .fillMaxWidth()
            .height(140.dp)
            .testTag("trendChart")
            .semantics { contentDescription = exact },
    ) {
        val left = 44.dp.toPx()
        val right = 12.dp.toPx()
        val top = 12.dp.toPx()
        val bottom = 30.dp.toPx()
        val width = size.width - left - right
        val height = size.height - top - bottom
        val values = valid.map { it.second }
        var minValue = values.minOrNull() ?: 0.0
        var maxValue = values.maxOrNull() ?: 1.0
        if (minValue == maxValue) {
            if (minValue == 0.0) {
                maxValue = 1.0
            } else {
                val padding = kotlin.math.abs(minValue * 0.1).coerceAtLeast(1.0)
                minValue -= padding
                maxValue += padding
            }
        }
        fun x(index: Int): Float = left + if (points.size == 1) width / 2f else width * index / (points.size - 1).toFloat()
        fun y(value: Double): Float = top + (height * (1f - ((value - minValue) / (maxValue - minValue)).toFloat()))
        repeat(3) { line ->
            val yy = top + height * line / 2f
            drawLine(grid, androidx.compose.ui.geometry.Offset(left, yy), androidx.compose.ui.geometry.Offset(size.width - right, yy), 1.dp.toPx())
        }
        if (valid.size > 1) {
            val path = Path()
            valid.forEachIndexed { position, (index, value) ->
                if (position == 0) path.moveTo(x(index), y(value)) else path.lineTo(x(index), y(value))
            }
            drawPath(path, color, style = Stroke(width = 3.dp.toPx()))
        }
        valid.forEach { (index, value) ->
            drawCircle(Color.White, radius = 5.dp.toPx(), center = androidx.compose.ui.geometry.Offset(x(index), y(value)))
            drawCircle(color, radius = 3.dp.toPx(), center = androidx.compose.ui.geometry.Offset(x(index), y(value)))
        }
        val paint = android.graphics.Paint().apply {
            this.color = axis.toArgb()
            textSize = 10.dp.toPx()
            isAntiAlias = true
        }
        drawContext.canvas.nativeCanvas.drawText(numberText(maxValue, digits), 4.dp.toPx(), top + 4.dp.toPx(), paint)
        drawContext.canvas.nativeCanvas.drawText(numberText(minValue, digits), 4.dp.toPx(), top + height, paint)
        drawContext.canvas.nativeCanvas.drawText(shortDayLabel(points.first().date), left, size.height - 8.dp.toPx(), paint)
        val endLabel = shortDayLabel(points.last().date)
        drawContext.canvas.nativeCanvas.drawText(endLabel, size.width - right - paint.measureText(endLabel), size.height - 8.dp.toPx(), paint)
    }
}

@Composable
fun Hypnogram(session: SleepSession?, modifier: Modifier = Modifier) {
    if (session == null || session.stages.isEmpty()) {
        EmptyState(stringResource(R.string.no_data), stringResource(R.string.empty_state_body), modifier)
        return
    }
    val startMs = session.stages.mapNotNull { it.startTime?.let { t -> runCatching { Instant.parse(t).toEpochMilli() }.getOrNull() } }.minOrNull()
    val endMs = session.stages.mapNotNull { it.endTime?.let { t -> runCatching { Instant.parse(t).toEpochMilli() }.getOrNull() } }.maxOrNull()
    if (startMs == null || endMs == null || endMs <= startMs) {
        EmptyState(stringResource(R.string.no_data), stringResource(R.string.empty_state_body), modifier)
        return
    }
    val order = listOf("AWAKE", "REM", "LIGHT", "DEEP")
    val labels = mapOf(
        "AWAKE" to stringResource(R.string.stage_awake),
        "REM" to stringResource(R.string.rem),
        "LIGHT" to stringResource(R.string.light),
        "DEEP" to stringResource(R.string.deep),
    )
    val colors = mapOf(
        "AWAKE" to Color(0xFFB99E67),
        "REM" to Color(0xFF8FA6DB),
        "LIGHT" to Color(0xFFA79BD8),
        "DEEP" to Color(0xFF584889),
    )
    Column(modifier = modifier.fillMaxWidth().testTag("hypnogram")) {
        order.forEach { type ->
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.heightIn(min = 28.dp)) {
                Text(labels[type] ?: type, modifier = Modifier.width(70.dp), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Box(modifier = Modifier.weight(1f).height(18.dp)) {
                    session.stages.filter { it.type.equals(type, true) }.forEach { stage ->
                        val start = stage.startTime?.let { runCatching { Instant.parse(it).toEpochMilli() }.getOrNull() } ?: return@forEach
                        val end = stage.endTime?.let { runCatching { Instant.parse(it).toEpochMilli() }.getOrNull() } ?: return@forEach
                        val fractionStart = ((start - startMs).toFloat() / (endMs - startMs)).coerceIn(0f, 1f)
                        val fractionWidth = ((end - start).toFloat() / (endMs - startMs)).coerceAtLeast(0.006f)
                        BoxWithConstraintsScopeApply(fractionStart, fractionWidth, colors[type] ?: MaterialTheme.colorScheme.primary)
                    }
                }
            }
        }
        Row(modifier = Modifier.padding(start = 70.dp)) {
            Text(timeText(session.startTime), fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.weight(1f))
            Text(timeText(Instant.ofEpochMilli((startMs + endMs) / 2).toString()), fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.weight(1f))
            Text(timeText(session.endTime), fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun BoxWithConstraintsScopeApply(fractionStart: Float, fractionWidth: Float, color: Color) {
    BoxWithConstraints {
        val width = maxWidth
        Box(
            Modifier
                .offset(x = width * fractionStart)
                .width(width * fractionWidth)
                .height(14.dp)
                .background(color, RoundedCornerShape(4.dp)),
        )
    }
}

@Composable
fun HypnogramTable(session: SleepSession?, modifier: Modifier = Modifier) {
    if (session == null || session.stages.isEmpty()) return
    Column(modifier = modifier.fillMaxWidth().testTag("hypnogramTable")) {
        Text(stringResource(R.string.exact_values), fontWeight = FontWeight.Medium, fontSize = 13.sp)
        session.stages.forEach { stage ->
            Row(modifier = Modifier.fillMaxWidth().padding(vertical = 5.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(stageLabel(stage.type), modifier = Modifier.weight(1f), fontSize = 12.sp)
                Text("${timeText(stage.startTime)}–${timeText(stage.endTime)}", fontSize = 12.sp)
                Text(stage.minutes?.let { "${numberText(it)} ${stringResource(R.string.unit_min)}" } ?: stringResource(R.string.no_data), fontSize = 12.sp)
            }
        }
    }
}

@Composable
fun stageLabel(type: String): String = when (type.uppercase()) {
    "AWAKE", "OUT_OF_BED" -> stringResource(R.string.stage_awake)
    "REM" -> stringResource(R.string.rem)
    "LIGHT" -> stringResource(R.string.light)
    "DEEP" -> stringResource(R.string.deep)
    else -> type.lowercase().replaceFirstChar { it.uppercase() }
}
