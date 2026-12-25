package dev.yakushevhk.healthcanvas.ui

import dev.yakushevhk.healthcanvas.data.UnitSystem
import dev.yakushevhk.healthcanvas.data.parseDateTimeMillis
import dev.yakushevhk.healthcanvas.data.parseUtcOffset
import java.text.DecimalFormat
import java.text.NumberFormat
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.pow
import kotlin.math.roundToInt

fun locale(): Locale = Locale.getDefault()

fun numberText(value: Number?, digits: Int = 0): String {
    if (value == null) return "—"
    val format = NumberFormat.getNumberInstance(locale()) as DecimalFormat
    format.maximumFractionDigits = digits
    format.minimumFractionDigits = digits
    return format.format(value)
}

fun compactNumberText(value: Number, digits: Int = 0): String {
    val number = value.toDouble()
    if (!number.isFinite()) return numberText(number, digits)
    val absValue = kotlin.math.abs(number)
    val format = NumberFormat.getNumberInstance(locale()) as DecimalFormat
    if (absValue >= 1_000_000_000_000.0) {
        val exponent = floor(log10(absValue)).toInt()
        val mantissa = number / 10.0.pow(exponent)
        format.maximumFractionDigits = 1
        format.minimumFractionDigits = 1
        return format.format(mantissa) + "e" + exponent
    }
    val (divisor, suffix) = when {
        absValue >= 1_000_000_000.0 -> 1_000_000_000.0 to "B"
        absValue >= 1_000_000.0 -> 1_000_000.0 to "M"
        absValue >= 100_000.0 -> 1_000.0 to "K"
        else -> return numberText(number, digits)
    }
    val scaled = number / divisor
    val fractionDigits = if (kotlin.math.abs(scaled) < 10.0) 1 else 0
    format.maximumFractionDigits = fractionDigits
    format.minimumFractionDigits = 0
    return format.format(scaled) + suffix
}

fun dateText(date: String, style: FormatStyle = FormatStyle.MEDIUM): String = runCatching {
    LocalDate.parse(date).format(DateTimeFormatter.ofLocalizedDate(style).withLocale(locale()))
}.getOrDefault(date)

fun shortDayLabel(date: String): String = runCatching {
    val parsed = LocalDate.parse(date)
    parsed.format(DateTimeFormatter.ofPattern(if (locale().language == "ru") "d MMM" else "MMM d", locale()))
}.getOrDefault(date)

/**
 * Formats a measurement instant in its recorded source offset when valid.
 * Missing offsets use the caller-visible device-zone fallback. Malformed
 * offsets are never used to infer a local instant; an already absolute instant
 * remains valid and is rendered in the fallback zone.
 */
fun timeText(
    instant: String?,
    utcOffset: String? = null,
    fallbackZone: ZoneId = ZoneId.systemDefault(),
): String {
    if (instant == null) return "—"
    val displayZone = parseUtcOffset(utcOffset) ?: fallbackZone
    val epochMillis = parseDateTimeMillis(instant, utcOffset, fallbackZone) ?: return "—"
    return runCatching {
        Instant.ofEpochMilli(epochMillis).atZone(displayZone)
            .format(DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT).withLocale(locale()))
    }.getOrDefault("—")
}

fun minutesText(minutes: Number?): String {
    if (minutes == null) return "—"
    val rounded = minutes.toDouble().roundToInt()
    val hours = rounded / 60
    val mins = rounded % 60
    return if (locale().language == "ru") {
        if (hours == 0) "${numberText(mins)} мин" else if (mins == 0) "${numberText(hours)} ч" else "${numberText(hours)} ч ${numberText(mins)} мин"
    } else {
        if (hours == 0) "${numberText(mins)} min" else if (mins == 0) "${numberText(hours)} h" else "${numberText(hours)} h ${numberText(mins)} min"
    }
}

fun distanceText(millimeters: Long?, units: UnitSystem): Pair<String, String>? {
    if (millimeters == null) return null
    return if (units == UnitSystem.METRIC) {
        numberText(millimeters / 1_000_000.0, 2) to if (locale().language == "ru") "км" else "km"
    } else {
        numberText(millimeters / 1_609_344.0, 2) to if (locale().language == "ru") "мили" else "mi"
    }
}

fun weightText(kilograms: Double?, units: UnitSystem): Pair<String, String>? {
    if (kilograms == null) return null
    return if (units == UnitSystem.METRIC) {
        numberText(kilograms, 1) to if (locale().language == "ru") "кг" else "kg"
    } else {
        numberText(kilograms * 2.2046226218, 1) to if (locale().language == "ru") "фунты" else "lb"
    }
}

fun durationFromIsoToMinutes(start: String?, end: String?, zone: ZoneId = ZoneId.systemDefault()): Int? {
    if (start == null || end == null) return null
    val s = parseDateTimeMillis(start, fallbackZone = zone)
    val e = parseDateTimeMillis(end, fallbackZone = zone)
    return if (s != null && e != null && e >= s) ((e - s) / 60000.0).roundToInt() else null
}
