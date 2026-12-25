package dev.yakushevhk.healthcanvas.ui

import kotlin.math.abs
import kotlin.math.roundToInt

/** Returns a finite plotting domain without inventing or clamping measured values.
 * The domain is presentation-only padding; exact values remain available outside the chart. */
fun trendValueDomain(values: List<Double>): Pair<Double, Double> {
    val finite = values.filter { it.isFinite() }
    var minValue = finite.minOrNull() ?: 0.0
    var maxValue = finite.maxOrNull() ?: 1.0
    if (minValue == maxValue) {
        if (minValue == 0.0) {
            maxValue = 1.0
        } else {
            val padding = (abs(minValue) * 0.1).coerceAtMost(Double.MAX_VALUE / 4.0)
            minValue = (minValue - padding).coerceAtLeast(0.0)
            maxValue = (maxValue + padding).coerceAtMost(Double.MAX_VALUE)
            if (maxValue <= minValue) {
                minValue = 0.0
                maxValue = finite.maxOrNull() ?: 1.0
            }
        }
    }
    if (!(maxValue > minValue)) {
        minValue = 0.0
        maxValue = 1.0
    }
    return minValue to maxValue
}

fun normalizeTrendValue(value: Double, minValue: Double, maxValue: Double): Float {
    if (!value.isFinite() || !minValue.isFinite() || !maxValue.isFinite() || maxValue <= minValue) return 0f
    val span = maxValue - minValue
    if (!span.isFinite() || span <= 0.0) return if (value >= maxValue) 1f else 0f
    return ((value - minValue) / span).toFloat().coerceIn(0f, 1f)
}

fun nearestSeriesIndex(x: Float, width: Float, leftInset: Float, rightInset: Float, count: Int): Int {
    if (count <= 1) return 0
    val plotWidth = (width - leftInset - rightInset).coerceAtLeast(1f)
    val fraction = ((x - leftInset) / plotWidth).coerceIn(0f, 1f)
    return (fraction * (count - 1)).roundToInt().coerceIn(0, count - 1)
}
