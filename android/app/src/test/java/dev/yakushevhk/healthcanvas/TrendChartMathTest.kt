package dev.yakushevhk.healthcanvas

import dev.yakushevhk.healthcanvas.ui.compactNumberText
import dev.yakushevhk.healthcanvas.ui.nearestSeriesIndex
import dev.yakushevhk.healthcanvas.ui.normalizeTrendValue
import dev.yakushevhk.healthcanvas.ui.trendValueDomain
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class TrendChartMathTest {
    @Test
    fun zeroConstantSeriesHasUsableFiniteDomain() {
        val (min, max) = trendValueDomain(listOf(0.0))
        assertEquals(0.0, min, 0.0)
        assertEquals(1.0, max, 0.0)
        assertEquals(0.0f, normalizeTrendValue(0.0, min, max), 0.0f)
    }

    @Test
    fun positiveConstantSeriesUsesFinitePresentationPadding() {
        val (min, max) = trendValueDomain(listOf(100.0))
        assertTrue(min < 100.0)
        assertTrue(max > 100.0)
        assertTrue(min.isFinite())
        assertTrue(max.isFinite())
    }

    @Test
    fun extremeFiniteValuesDoNotProduceNaNOrInfiniteCoordinates() {
        val values = listOf(0.0, 1e308)
        val (min, max) = trendValueDomain(values)
        assertTrue(min.isFinite())
        assertTrue(max.isFinite())
        assertEquals(0.0f, normalizeTrendValue(0.0, min, max), 0.0f)
        assertEquals(1.0f, normalizeTrendValue(1e308, min, max), 0.0f)
    }


    @Test
    fun extremeCompactAxisLabelStaysShort() {
        val label = compactNumberText(1e308)
        assertTrue(label.endsWith("e308"))
        assertTrue(label.length <= 8)
    }

    @Test
    fun nearestCivilDayClampsHorizontalScrubToEndpoints() {
        assertEquals(0, nearestSeriesIndex(-20f, 300f, 40f, 10f, 7))
        assertEquals(6, nearestSeriesIndex(400f, 300f, 40f, 10f, 7))
        assertEquals(3, nearestSeriesIndex(165f, 300f, 40f, 10f, 7))
        assertEquals(0, nearestSeriesIndex(100f, 300f, 40f, 10f, 1))
    }
}
