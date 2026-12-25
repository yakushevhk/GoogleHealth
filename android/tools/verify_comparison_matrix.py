#!/usr/bin/env python3
"""Focused 2/7/30-day comparison-card emulator matrix."""
import argparse
import json
import time
from pathlib import Path

from verify_large_font_accessibility import (
    LOCALES,
    SIZES,
    adb,
    app_nodes,
    launch,
    nav_is_selected,
    overflow_count,
    parse_xml,
    rotate_to,
    run,
    scroll_up,
    select_russian_if_needed,
    tap_desc,
    wait_nav_selected,
    wait_text,
)


def visible_comparison_state(strings):
    root = parse_xml()
    if root is None:
        return False, set(), set()
    coverage = set()
    sources = set()
    title = False
    for node in app_nodes(root):
        text = node.attrib.get("text", "")
        if text == strings["comparison_title"]:
            title = True
        if text.startswith(strings["comparison_source"]):
            sources.add(text)
        if strings["comparison_coverage"] in text:
            coverage.add(text)
    return title, sources, coverage


def verify_case(width_dp, locale, theme, outdir):
    width_px, height_px, density = SIZES[width_dp]
    strings = LOCALES[locale]
    adb(f"wm size {width_px}x{height_px}")
    adb(f"wm density {density}")
    adb("settings put system font_scale 2.0")
    adb("settings put system accelerometer_rotation 0")
    adb("settings put system user_rotation 0")
    rotate_to(0)
    adb("cmd uimode night " + ("yes" if theme == "dark" else "no") + " >/dev/null")
    adb("cmd locale set-app-locales dev.yakushevhk.healthcanvas.debug --locales en >/dev/null 2>&1")
    time.sleep(0.4)
    launch(clear=True)

    result = {"width_dp": width_dp, "locale": locale, "theme": theme, "checks": {}, "errors": []}
    ready_text = LOCALES["en"]["today_ready"] if locale == "ru" else strings["today_ready"]
    ready = wait_text(ready_text, timeout=10)
    if not ready:
        time.sleep(1.5)
        ready = wait_text(ready_text, timeout=6)
    if not ready:
        launch(clear=False)
        ready = wait_text(ready_text, timeout=8)
    if not ready:
        result["errors"].append("initial content did not load")
        return result
    if locale == "ru" and not select_russian_if_needed(locale, width_px, height_px):
        result["errors"].append("russian locale selection failed")
        return result
    if locale == "ru":
        tap_desc(strings["today"])
    if not wait_text(strings["today_ready"], timeout=8):
        result["errors"].append("today content did not load")
        return result

    title = False
    sources = set()
    coverage = set()
    for _ in range(12):
        scan_title, scan_sources, scan_coverage = visible_comparison_state(strings)
        title = title or scan_title
        sources.update(scan_sources)
        coverage.update(scan_coverage)
        if title and sources and len(coverage) >= 3:
            break
        scroll_up(width_px, height_px)

    visited = []
    for key in ("fitness", "sleep", "health", "today"):
        if tap_desc(strings[key]) and wait_nav_selected(strings[key], timeout=5):
            visited.append(key)
    time.sleep(0.8)
    title_after_nav, sources_after_nav, coverage_after_nav = visible_comparison_state(strings)
    title = title or title_after_nav
    sources.update(sources_after_nav)
    coverage.update(coverage_after_nav)

    stem = f"comparison-{width_dp}dp-{locale}-{theme}"
    shot = outdir / f"{stem}.png"
    run(f"adb exec-out screencap -p > '{shot}'", timeout=12)
    root = parse_xml()
    portrait_overflow, portrait_examples = overflow_count(root, width_px) if root is not None else (99, [])

    rotated = rotate_to(1)
    time.sleep(0.8)
    landscape_root = parse_xml()
    landscape_overflow, landscape_examples = overflow_count(landscape_root, height_px) if landscape_root is not None else (99, [])
    landscape_today = nav_is_selected(strings["today"])
    rotate_to(0)

    result["checks"] = {
        "comparison_title_seen": title,
        "comparison_sources_seen": len(sources),
        "comparison_coverage_rows_seen": len(coverage),
        "navigation_roundtrip_tabs": visited,
        "comparison_visible_after_navigation": bool(sources_after_nav or coverage_after_nav),
        "screenshot_written": shot.exists() and shot.stat().st_size > 0,
        "portrait_overflow_nodes": portrait_overflow,
        "portrait_overflow_examples": portrait_examples,
        "rotation_reached_landscape": rotated,
        "rotation_keeps_today": landscape_today,
        "landscape_overflow_nodes": landscape_overflow,
        "landscape_overflow_examples": landscape_examples,
    }
    return result


def evaluate(result):
    checks = result["checks"]
    failures = list(result["errors"])
    if checks.get("comparison_title_seen") is not True:
        failures.append("comparison title missing")
    if checks.get("comparison_sources_seen", 0) < 1:
        failures.append("comparison source missing")
    if checks.get("comparison_coverage_rows_seen", 0) < 3:
        failures.append(f"coverage rows {checks.get('comparison_coverage_rows_seen')}/3")
    if len(checks.get("navigation_roundtrip_tabs", [])) != 4:
        failures.append(f"navigation tabs {len(checks.get('navigation_roundtrip_tabs', []))}/4")
    if checks.get("comparison_visible_after_navigation") is not True:
        failures.append("comparison state lost after navigation roundtrip")
    if checks.get("screenshot_written") is not True:
        failures.append("screenshot missing")
    if checks.get("portrait_overflow_nodes", 99) != 0:
        failures.append("portrait horizontal overflow")
    if checks.get("landscape_overflow_nodes", 99) != 0:
        failures.append("landscape horizontal overflow")
    if checks.get("rotation_reached_landscape") is not True or checks.get("rotation_keeps_today") is not True:
        failures.append("rotation/restoration failed")
    return failures


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("--case", help="optional width_dp:locale:theme filter")
    args = parser.parse_args()
    outdir = Path(args.out)
    outdir.mkdir(parents=True, exist_ok=True)
    results = []
    for width_dp in (320, 390):
        for locale in ("en", "ru"):
            for theme in ("light", "dark"):
                if args.case and args.case != f"{width_dp}:{locale}:{theme}":
                    continue
                result = verify_case(width_dp, locale, theme, outdir)
                result["failures"] = evaluate(result)
                results.append(result)
                print(f"{width_dp}dp {locale} {theme}: " + ("PASS" if not result["failures"] else "FAIL " + "; ".join(result["failures"])), flush=True)
    rotate_to(0)
    adb("wm size reset")
    adb("wm density reset")
    adb("settings put system font_scale 1.0")
    adb("cmd uimode night no >/dev/null")
    adb("pm clear dev.yakushevhk.healthcanvas.debug >/dev/null 2>&1")
    payload = {"results": results, "passed": sum(not result["failures"] for result in results), "total": len(results)}
    (outdir / "comparison-matrix.json").write_text(json.dumps(payload, ensure_ascii=False, indent=2))
    if payload["passed"] != payload["total"]:
        raise SystemExit(1)
    print(f"PASS comparison matrix {payload['passed']}/{payload['total']}")


if __name__ == "__main__":
    main()
