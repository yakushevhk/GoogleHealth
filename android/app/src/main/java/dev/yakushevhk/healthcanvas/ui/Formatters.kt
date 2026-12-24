package dev.yakushevhk.healthcanvas.ui

import dev.yakushevhk.healthcanvas.data.UnitSystem
import java.text.DecimalFormat
import java.text.NumberFormat
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale
import kotlin.math.roundToInt

fun locale(): Locale = Locale.getDefault()

fun numberText(value: Number?, digits: Int = 0): String {
    if (value == null) return "—"
    val format = NumberFormat.getNumberInstance(locale()) as DecimalFormat
    format.maximumFractionDigits = digits
    format.minimumFractionDigits = digits
    return format.format(value)
}

fun dateText(date: String, style: FormatStyle = FormatStyle.MEDIUM): String = runCatching {
    LocalDate.parse(date).format(DateTimeFormatter.ofLocalizedDate(style).withLocale(locale()))
}.getOrDefault(date)

fun shortDayLabel(date: String): String = runCatching {
    val parsed = LocalDate.parse(date)
    parsed.format(DateTimeFormatter.ofPattern(if (locale().language == "ru") "d MMM" else "MMM d", locale()))
}.getOrDefault(date)

fun timeText(instant: String?, zone: ZoneId = ZoneId.systemDefault()): String {
    if (instant == null) return "—"
    return runCatching {
        val time = Instant.parse(instant).atZone(zone)
        time.format(DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT).withLocale(locale()))
    }.getOrDefault("—")
}

fun minutesText(minutes: Number?): String {
    if (minutes == null) return "—"
    val rounded = minutes.toInt()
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
    val s = runCatching { Instant.parse(start).toEpochMilli() }.getOrNull()
    val e = runCatching { Instant.parse(end).toEpochMilli() }.getOrNull()
    return if (s != null && e != null && e >= s) ((e - s) / 60000.0).roundToInt() else null
}
