#!/usr/bin/env python3
"""Responsive chart-interaction and state smoke matrix for the synthetic Android preview."""
import argparse
import json
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path

PKG = "dev.yakushevhk.healthcanvas.debug"
ACTIVITY = PKG + "/dev.yakushevhk.healthcanvas.MainActivity"

SIZES = {
    "320-portrait": (960, 2160, 480),
    "390-portrait": (1024, 2248, 420),
    "tablet-landscape": (1920, 1200, 240),
}

STRINGS = {
    "en": {
        "today": "Today", "fitness": "Fitness", "sleep": "Sleep", "health": "Health", "settings": "Settings",
        "ready": "Recorded data", "measured": "measured", "show_exact": "Show exact values",
        "hide_exact": "Hide exact values", "next": "Next day", "previous": "Previous day",
    },
    "ru": {
        "today": "Сегодня", "fitness": "Фитнес", "sleep": "Сон", "health": "Здоровье", "settings": "Настройки",
        "ready": "Записанные данные", "measured": "измерено", "show_exact": "Показать точные значения",
        "hide_exact": "Скрыть точные значения", "next": "Следующий день", "previous": "Предыдущий день",
    },
}


def run(command, timeout=20):
    return subprocess.run(command, shell=True, check=False, text=True, capture_output=True, timeout=timeout)


def adb(command, timeout=20):
    return run("timeout 12 adb shell " + command, timeout=max(timeout, 15))


def launch(clear=True, locale=None):
    if clear:
        adb("pm clear " + PKG + " >/dev/null 2>&1")
        time.sleep(0.6)
    if locale:
        adb(f"cmd locale set-app-locales {PKG} --locales {locale} >/dev/null 2>&1")
    adb("am force-stop " + PKG)
    time.sleep(0.25)
    adb("am start -n " + ACTIVITY + " >/dev/null")
    time.sleep(1.7)


def dump_xml():
    dumped = adb("uiautomator dump /data/local/tmp/hc-chart-matrix.xml")
    if "dumped to" not in dumped.stdout:
        return ""
    return run("timeout 8 adb shell cat /data/local/tmp/hc-chart-matrix.xml", timeout=10).stdout


def parse_xml():
    try:
        return ET.fromstring(dump_xml())
    except ET.ParseError:
        return None


def nodes(root=None):
    root = root if root is not None else parse_xml()
    if root is None:
        return []
    return [node for node in root.iter("node") if node.attrib.get("package") == PKG]


def bounds(node):
    match = re.match(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.attrib.get("bounds", ""))
    return tuple(map(int, match.groups())) if match else None


def wait_text(text, timeout=7):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if text in dump_xml():
            return True
        time.sleep(0.3)
    return False


def tap_node(node):
    box = bounds(node)
    if not box:
        return False
    x0, y0, x1, y1 = box
    adb(f"input tap {(x0 + x1) // 2} {(y0 + y1) // 2}")
    time.sleep(0.32)
    return True


def tap_desc(desc):
    for node in nodes():
        if node.attrib.get("content-desc") == desc:
            return tap_node(node)
    return False


def find_desc(desc):
    for node in nodes():
        if node.attrib.get("content-desc") == desc:
            return node
    return None


def scroll_up(width, height, x_fraction=0.5, start_fraction=0.76, end_fraction=0.25):
    x = int(width * x_fraction)
    adb(f"input swipe {x} {int(height * start_fraction)} {x} {int(height * end_fraction)} 430")
    time.sleep(0.32)



def select_russian_if_needed(locale, width_px, height_px):
    if locale != "ru":
        return True
    if not tap_desc("Settings"):
        return False
    if not wait_text("Settings", timeout=5):
        return False
    for _ in range(10):
        if tap_text("Русский"):
            return wait_text("Настройки", timeout=5)
        scroll_up(width_px, height_px)
    return False


def tap_text(text):
    for node in nodes():
        if node.attrib.get("text") == text:
            return tap_node(node)
    return False

def chart_node(strings):
    for node in nodes():
        desc = node.attrib.get("content-desc", "")
        lowered = desc.lower()
        has_measurement_summary = strings["measured"].lower() in lowered
        has_selection = "Selected" in desc or "Выбрано" in desc
        if has_measurement_summary and has_selection:
            return node
    return None


def verify_case(size_name, locale, theme, font_scale, outdir, capture=False):
    width, height, density = SIZES[size_name]
    strings = STRINGS[locale]
    adb(f"wm size {width}x{height}")
    adb(f"wm density {density}")
    adb(f"settings put system font_scale {font_scale}")
    adb("cmd uimode night " + ("yes" if theme == "dark" else "no") + " >/dev/null")
    adb(f"cmd locale set-app-locales {PKG} --locales {locale} >/dev/null 2>&1")
    adb("settings put system accelerometer_rotation 0")
    adb("settings put system user_rotation 1 >/dev/null 2>&1")
    time.sleep(0.25)
    adb("settings put system user_rotation 0 >/dev/null 2>&1")
    time.sleep(0.25)
    launch(clear=True, locale=locale)
    locale_selected = select_russian_if_needed(locale, width, height)
    if locale_selected and locale == "ru":
        tap_desc(strings["today"])
        time.sleep(0.5)

    result = {
        "size": size_name, "locale": locale, "theme": theme, "font_scale": font_scale,
        "checks": {}, "errors": [],
    }
    stem = f"{size_name}-{locale}-{theme}-font{str(font_scale).replace('.', '_')}"

    result["checks"]["locale_selected"] = locale_selected
    result["checks"]["today_loaded"] = wait_text(strings["ready"], timeout=8)
    visited = []
    for key in ("fitness", "sleep", "health"):
        if tap_desc(strings[key]):
            visited.append(key)
        time.sleep(0.18)
    if tap_desc(strings["settings"]):
        visited.append("settings")
    wait_text(strings["settings"], timeout=4)
    if tap_desc(strings["today"]):
        visited.append("today")
    wait_text(strings["ready"], timeout=5)
    result["checks"]["visited"] = visited
    result["checks"]["all_tabs_and_settings"] = all(key in visited for key in ("today", "fitness", "sleep", "health", "settings"))

    chart = chart_node(strings)
    result["checks"]["chart_semantics_present"] = chart is not None
    chart_changed = False
    vertical_scroll_moves_chart = False
    if chart is not None:
        before_desc = chart.attrib.get("content-desc", "")
        box = bounds(chart)
        if box:
            x0, y0, x1, y1 = box
            tap_x = x0 + int((x1 - x0) * 0.18)
            tap_y = min((y0 + y1) // 2, int(height * 0.78))
            adb(f"input tap {tap_x} {tap_y}")
            time.sleep(0.45)
            after = chart_node(strings)
            after_desc = after.attrib.get("content-desc", "") if after is not None else ""
            chart_changed = bool(after_desc and after_desc != before_desc)
            if capture:
                shot = outdir / f"chart-state-{stem}.png"
                run(f"adb exec-out screencap -p > '{shot}'")

            current = chart_node(strings)
            current_box = bounds(current) if current is not None else None
            before_y = current_box[1] if current_box else None
            if current_box:
                cx = (current_box[0] + current_box[2]) // 2
                start_y = min((current_box[1] + current_box[3]) // 2, int(height * 0.78))
                end_y = max(120, start_y - int(height * 0.28))
                adb(f"input swipe {cx} {start_y} {cx} {end_y} 450")
                time.sleep(0.45)
                moved = chart_node(strings)
                if moved is None:
                    vertical_scroll_moves_chart = True
                else:
                    moved_box = bounds(moved)
                    vertical_scroll_moves_chart = bool(before_y is not None and moved_box and moved_box[1] < before_y - 20)
    result["checks"]["chart_tap_changes_selection"] = chart_changed
    result["checks"]["vertical_scroll_not_stolen"] = vertical_scroll_moves_chart

    expanded = False
    for _ in range(6):
        for node in nodes():
            if node.attrib.get("text") == strings["show_exact"]:
                expanded = tap_node(node)
                break
        if expanded:
            break
        scroll_up(width, height)
    result["checks"]["exact_values_expand"] = expanded and wait_text(strings["hide_exact"], timeout=4)

    next_node = find_desc(strings["next"])
    previous_node = find_desc(strings["previous"])
    initially_at_max = next_node is not None and next_node.attrib.get("enabled") == "false"
    boundary_roundtrip = False
    if previous_node is not None and tap_node(previous_node):
        next_after_previous = find_desc(strings["next"])
        if next_after_previous is not None and next_after_previous.attrib.get("enabled") == "true":
            boundary_roundtrip = tap_node(next_after_previous)
    result["checks"]["date_starts_at_max"] = initially_at_max
    result["checks"]["date_boundary_roundtrip"] = boundary_roundtrip

    root = parse_xml()
    overflow = 0
    if root is not None:
        for node in nodes(root):
            box = bounds(node)
            if box and (box[0] < -4 or box[2] > width + 4):
                overflow += 1
    result["checks"]["overflow_nodes"] = overflow

    return result


def evaluate(result):
    checks = result["checks"]
    failures = list(result["errors"])
    for key in ("locale_selected", "today_loaded", "all_tabs_and_settings", "chart_semantics_present", "chart_tap_changes_selection", "vertical_scroll_not_stolen", "exact_values_expand", "date_starts_at_max", "date_boundary_roundtrip"):
        if checks.get(key) is not True:
            failures.append(key + " false")
    if checks.get("overflow_nodes", 99) != 0:
        failures.append("horizontal overflow")
    return failures


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("--quick", action="store_true", help="run one representative case")
    args = parser.parse_args()
    outdir = Path(args.out)
    outdir.mkdir(parents=True, exist_ok=True)

    if args.quick:
        cases = [("390-portrait", "en", "light", 1.0)]
    else:
        # Representative crossing of every requested axis: phone widths, tablet landscape,
        # EN/RU, light/dark, and font scales 1.0/2.0. The separate large-font
        # accessibility matrix exhaustively covers 320/390 x EN/RU x light/dark at 2.0.
        cases = [
            ("320-portrait", "en", "light", 1.0),
            ("320-portrait", "ru", "dark", 2.0),
            ("390-portrait", "en", "dark", 1.0),
            ("390-portrait", "ru", "light", 2.0),
            ("tablet-landscape", "en", "light", 1.0),
            ("tablet-landscape", "ru", "dark", 2.0),
        ]
    capture_cases = set(cases)
    results = []
    for case in cases:
        result = verify_case(*case, outdir=outdir, capture=case in capture_cases)
        result["failures"] = evaluate(result)
        results.append(result)
        print(f"{case[0]} {case[1]} {case[2]} font{case[3]}: " + ("PASS" if not result["failures"] else "FAIL " + "; ".join(result["failures"])), flush=True)
        partial = {"results": results, "passed": sum(not item["failures"] for item in results), "total": len(results)}
        (outdir / "chart-state-matrix.partial.json").write_text(json.dumps(partial, ensure_ascii=False, indent=2))

    adb("wm size reset")
    adb("wm density reset")
    adb("settings put system font_scale 1.0")
    adb("settings put system accelerometer_rotation 0")
    adb("settings put system user_rotation 0")
    adb("pm clear " + PKG + " >/dev/null 2>&1")
    adb("cmd uimode night no >/dev/null")
    payload = {"results": results, "passed": sum(not item["failures"] for item in results), "total": len(results)}
    (outdir / "chart-state-matrix.json").write_text(json.dumps(payload, ensure_ascii=False, indent=2))
    if payload["passed"] != payload["total"]:
        sys.exit(1)
    print(f"PASS chart/state responsive matrix {payload['passed']}/{payload['total']}")


if __name__ == "__main__":
    main()
