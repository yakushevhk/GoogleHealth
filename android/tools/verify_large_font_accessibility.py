#!/usr/bin/env python3
"""Emulator smoke matrix for large-font compact navigation and scrolling."""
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
    320: (960, 2160, 480),
    390: (1024, 2248, 420),
}
TIME_RANGE_RE = re.compile(r"\d{1,2}:\d{2}.*?–.*?\d{1,2}:\d{2}")

LOCALES = {
    "en": {
        "today": "Today", "fitness": "Fitness", "sleep": "Sleep", "health": "Health",
        "settings": "Settings", "about": "About synthetic preview", "close": "Close",
        "details": "not medical or live health data", "badge": "Demo",
        "today_ready": "Recorded data", "show_exact": "Show exact values",
        "source_note": "never used for inference",
        "stages": ["Light", "Deep", "REM", "Awake"],
    },
    "ru": {
        "today": "Сегодня", "fitness": "Фитнес", "sleep": "Сон", "health": "Здоровье",
        "settings": "Настройки", "about": "О синтетическом просмотре", "close": "Закрыть",
        "details": "не являются медицинскими", "badge": "Демо",
        "today_ready": "Записанные данные", "show_exact": "Показать точные значения",
        "source_note": "никогда не используется",
        "stages": ["Лёгкий", "Глубокий", "БДГ", "Бодрствование"],
    },
}


def run(command, timeout=20):
    return subprocess.run(command, check=False, shell=True, text=True, capture_output=True, timeout=timeout)


def adb(command, timeout=20):
    return run("adb shell " + command, timeout=timeout)


def launch(clear=True):
    if clear:
        adb("pm clear " + PKG + " >/dev/null 2>&1")
    adb("am force-stop " + PKG)
    time.sleep(0.3)
    adb("am start -n " + ACTIVITY + " >/dev/null")
    time.sleep(4)


def dump_xml():
    adb("uiautomator dump /data/local/tmp/hc-large-font.xml >/dev/null 2>&1")
    return run("adb shell cat /data/local/tmp/hc-large-font.xml").stdout


def parse_xml():
    try:
        return ET.fromstring(dump_xml())
    except ET.ParseError:
        return None


def app_nodes(root=None):
    root = root if root is not None else parse_xml()
    if root is None:
        return []
    return [node for node in root.iter("node") if node.attrib.get("package") == PKG]


def bounds(node):
    match = re.match(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.attrib.get("bounds", ""))
    return tuple(map(int, match.groups())) if match else None


def tap_node(node):
    x0, y0, x1, y1 = bounds(node)
    adb(f"input tap {(x0 + x1) // 2} {(y0 + y1) // 2}")
    time.sleep(0.9)
    return True


def tap_matching(predicate):
    for node in app_nodes():
        if predicate(node):
            return tap_node(node)
    return False


def tap_desc(desc):
    return tap_matching(lambda node: node.attrib.get("content-desc") == desc)


def tap_text(text):
    return tap_matching(lambda node: node.attrib.get("text") == text)


def wait_text(text, timeout=8):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if text in dump_xml():
            return True
        time.sleep(0.45)
    return False


def current_rotation():
    try:
        return int(ET.fromstring(dump_xml()).attrib.get("rotation", "0"))
    except (ET.ParseError, TypeError, ValueError):
        return 0


def rotate_to(target, timeout=8):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if current_rotation() == target:
            return True
        run("adb emu rotate >/dev/null 2>&1")
        time.sleep(1.1)
    return current_rotation() == target


def nav_is_selected(desc):
    for node in app_nodes():
        if node.attrib.get("content-desc") == desc:
            return node.attrib.get("selected") == "true"
    return False


def wait_nav_selected(desc, timeout=5):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if nav_is_selected(desc):
            return True
        time.sleep(0.35)
    return False


def scroll_up(width, height):
    x = width // 2
    adb(f"input swipe {x} {int(height * 0.76)} {x} {int(height * 0.24)} 520")
    time.sleep(0.75)


def overflow_count(root, width):
    count = 0
    offenders = []
    for node in app_nodes(root):
        box = bounds(node)
        if not box:
            continue
        x0, _, x1, _ = box
        if x0 < -4 or x1 > width + 4:
            count += 1
            offenders.append({"text": node.attrib.get("text", ""), "desc": node.attrib.get("content-desc", ""), "bounds": node.attrib.get("bounds", "")})
    return count, offenders[:4]


def select_russian_if_needed(locale, width_px, height_px):
    if locale != "ru":
        return True
    if not tap_desc("Settings"):
        return False
    if not wait_text("Settings"):
        return False
    for _ in range(10):
        if tap_text("Русский"):
            return wait_text("Настройки")
        scroll_up(width_px, height_px)
    return False


def analyze_portrait(width_px, height_px, density, strings):
    root = parse_xml()
    result = {}
    nav_names = [strings[key] for key in ("today", "fitness", "sleep", "health")]
    nav_nodes = []
    for node in app_nodes(root):
        desc = node.attrib.get("content-desc", "")
        if desc in nav_names:
            box = bounds(node)
            if box:
                nav_nodes.append((desc, box, node.attrib.get("selected") == "true"))
    result["nav_nodes"] = len(nav_nodes)
    result["nav_selected_count"] = sum(1 for _, _, selected in nav_nodes if selected)
    widths_dp = [round((box[2] - box[0]) * 160 / density, 1) for _, box, _ in nav_nodes]
    heights_dp = [round((box[3] - box[1]) * 160 / density, 1) for _, box, _ in nav_nodes]
    result["nav_min_target_dp"] = min(widths_dp + heights_dp) if widths_dp and heights_dp else 0
    nav_top = min((box[1] for _, box, _ in nav_nodes), default=height_px)
    nav_text_nodes = 0
    for node in app_nodes(root):
        text = node.attrib.get("text", "")
        box = bounds(node)
        if text and box and box[1] >= nav_top:
            nav_text_nodes += 1
    result["compact_nav_visual_text_nodes"] = nav_text_nodes

    title_top = None
    for node in app_nodes(root):
        if node.attrib.get("text") == strings["today"]:
            box = bounds(node)
            if box:
                title_top = box[1]
                break
    screen_height_dp = height_px * 160 / density
    if title_top is not None:
        result["usable_viewport_ratio"] = round((nav_top - title_top) / height_px, 3)
        result["usable_viewport_dp"] = round((nav_top - title_top) * 160 / density, 1)
    result["screen_height_dp"] = round(screen_height_dp, 1)
    result["compact_badge_visible"] = strings["badge"] in dump_xml()
    result["overflow_nodes"], result["overflow_examples"] = overflow_count(root, width_px)

    control_descs = [strings["settings"], strings["about"], "Previous day", "Next day", "Предыдущий день", "Следующий день"]
    target_sizes = []
    for node in app_nodes(root):
        if node.attrib.get("content-desc") in control_descs:
            box = bounds(node)
            if box:
                target_sizes.extend([(box[2] - box[0]) * 160 / density, (box[3] - box[1]) * 160 / density])
    result["control_min_target_dp"] = round(min(target_sizes), 1) if target_sizes else 0
    return result


def verify_case(width_dp, locale, theme, outdir):
    width_px, height_px, density = SIZES[width_dp]
    strings = LOCALES[locale]
    adb(f"wm size {width_px}x{height_px}")
    adb(f"wm density {density}")
    adb("settings put system font_scale 2.0")
    adb("settings put system accelerometer_rotation 1")
    adb("settings put system user_rotation 0")
    rotate_to(0)
    adb("cmd uimode night " + ("yes" if theme == "dark" else "no") + " >/dev/null")
    adb(f"cmd locale set-app-locales {PKG} --locales en >/dev/null 2>&1")
    launch(clear=True)
    result = {"width_dp": width_dp, "locale": locale, "theme": theme, "checks": {}, "errors": []}
    stem = f"font2-{width_dp}dp-{locale}-{theme}"

    if not wait_text(LOCALES["en"]["today_ready"] if locale == "ru" else strings["today_ready"], timeout=10):
        result["errors"].append("initial content did not load")
        return result
    if locale == "ru" and not select_russian_if_needed(locale, width_px, height_px):
        result["errors"].append("russian locale selection failed")
        return result
    if width_dp == 320 and locale == "ru" and theme == "dark":
        shot = outdir / f"{stem}-settings.png"
        run(f"adb exec-out screencap -p > '{shot}'")
    if locale == "ru":
        tap_desc(strings["today"])
    if not wait_text(strings["today_ready"], timeout=8):
        result["errors"].append("today content did not localize/load")

    today_shot = outdir / f"{stem}-today.png"
    run(f"adb exec-out screencap -p > '{today_shot}'")
    portrait = analyze_portrait(width_px, height_px, density, strings)
    result["checks"].update(portrait)

    info_opened = tap_desc(strings["about"])
    info_copy = wait_text(strings["details"], timeout=4) if info_opened else False
    if info_copy:
        tap_text(strings["close"])
        time.sleep(0.4)
    result["checks"]["info_disclosure"] = bool(info_opened and info_copy)

    if not tap_desc(strings["sleep"]):
        result["errors"].append("sleep tab could not be selected")
        return result
    if not wait_text(strings["sleep"], timeout=6):
        result["errors"].append("sleep content did not load")
    row_ranges = set()
    stage_seen = set()
    reached_source_note = False

    def collect_visible_exact_rows():
        nonlocal reached_source_note
        root = parse_xml()
        if root is None:
            return
        for node in app_nodes(root):
            text = node.attrib.get("text", "")
            if TIME_RANGE_RE.search(text):
                row_ranges.add(text)
            if text in strings["stages"]:
                stage_seen.add(text)
            if strings["source_note"] in text:
                reached_source_note = True

    expanded = False
    for _ in range(8):
        collect_visible_exact_rows()
        if tap_text(strings["show_exact"]):
            expanded = True
            break
        scroll_up(width_px, height_px)
    result["checks"]["exact_values_expanded"] = expanded

    for _ in range(14):
        collect_visible_exact_rows()
        if reached_source_note:
            break
        scroll_up(width_px, height_px)
    sleep_shot = outdir / f"{stem}-sleep-bottom.png"
    run(f"adb exec-out screencap -p > '{sleep_shot}'")
    result["checks"]["exact_row_ranges_seen"] = len(row_ranges)
    result["checks"]["exact_stage_labels_seen"] = len(stage_seen)
    result["checks"]["source_note_reached"] = reached_source_note

    sleep_selected_before_rotation = nav_is_selected(strings["sleep"])
    rotated_landscape = rotate_to(1)
    result["checks"]["rotation_reached_landscape"] = rotated_landscape
    landscape_root = parse_xml()
    landscape_overflow, landscape_examples = overflow_count(landscape_root, height_px) if landscape_root is not None else (99, [])
    result["checks"]["rotation_keeps_sleep"] = nav_is_selected(strings["sleep"]) and sleep_selected_before_rotation
    result["checks"]["landscape_overflow_nodes"] = landscape_overflow
    result["checks"]["landscape_overflow_examples"] = landscape_examples
    if width_dp == 320 and locale == "en" and theme == "dark":
        run(f"adb exec-out screencap -p > '{outdir / (stem + '-landscape.png')}'")
    visited = []
    for key in ("fitness", "sleep", "health", "today"):
        if tap_desc(strings[key]) and wait_nav_selected(strings[key], timeout=5):
            visited.append(key)
    rotate_to(0)
    result["checks"]["all_tabs_landscape"] = len(visited) == 4
    result["checks"]["visited_landscape"] = visited
    return result


def evaluate(result):
    checks = result["checks"]
    failures = list(result["errors"])
    expectations = [
        ("nav_nodes", 4), ("nav_selected_count", 1),
    ]
    for key, expected in expectations:
        if checks.get(key) != expected:
            failures.append(f"{key}={checks.get(key)} expected {expected}")
    if checks.get("nav_min_target_dp", 0) < 48:
        failures.append(f"nav target {checks.get('nav_min_target_dp')}dp")
    if checks.get("control_min_target_dp", 0) < 48:
        failures.append(f"control target {checks.get('control_min_target_dp')}dp")
    if checks.get("usable_viewport_ratio", 0) < 0.55:
        failures.append(f"viewport ratio {checks.get('usable_viewport_ratio')}")
    if checks.get("overflow_nodes", 99) != 0:
        failures.append("portrait horizontal overflow")
    if checks.get("landscape_overflow_nodes", 99) != 0:
        failures.append("landscape horizontal overflow")
    for key in ("compact_badge_visible", "info_disclosure", "exact_values_expanded", "source_note_reached", "rotation_reached_landscape", "rotation_keeps_sleep", "all_tabs_landscape"):
        if checks.get(key) is not True:
            failures.append(f"{key} false")
    if checks.get("compact_nav_visual_text_nodes", 99) != 0:
        failures.append("compact navigation unexpectedly rendered clipped visual text labels")
    if checks.get("exact_stage_labels_seen", 0) < 4:
        failures.append(f"stage labels {checks.get('exact_stage_labels_seen')}/4")
    if checks.get("exact_row_ranges_seen", 0) < 7:
        failures.append(f"exact row ranges {checks.get('exact_row_ranges_seen')}/7")
    return failures


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    args = parser.parse_args()
    outdir = Path(args.out)
    outdir.mkdir(parents=True, exist_ok=True)
    results = []
    for width_dp in (320, 390):
        for locale in ("en", "ru"):
            for theme in ("light", "dark"):
                result = verify_case(width_dp, locale, theme, outdir)
                result["failures"] = evaluate(result)
                results.append(result)
                print(f"{width_dp}dp {locale} {theme}: " + ("PASS" if not result["failures"] else "FAIL " + "; ".join(result["failures"])), flush=True)
    rotate_to(0)
    adb("wm size reset")
    adb("wm density reset")
    adb("settings put system font_scale 1.0")
    adb("settings put system user_rotation 0")
    adb("settings put system accelerometer_rotation 1")
    adb("cmd uimode night no >/dev/null")
    payload = {"results": results, "passed": sum(not result["failures"] for result in results), "total": len(results)}
    (outdir / "large-font-accessibility.json").write_text(json.dumps(payload, ensure_ascii=False, indent=2))
    if payload["passed"] != payload["total"]:
        sys.exit(1)
    print(f"PASS large-font accessibility matrix {payload['passed']}/{payload['total']}")


if __name__ == "__main__":
    main()
