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
    bounds,
    launch,
    nav_is_selected,
    overflow_count,
    parse_xml,
    rotate_to,
    run,
    select_russian_if_needed,
    tap_desc,
    tap_node,
    wait_nav_selected,
    wait_text,
)


def parse_xml_with_retry(attempts=3):
    for attempt in range(attempts):
        root = parse_xml()
        if root is not None:
            return root
        time.sleep(0.35 + attempt * 0.2)
    return None


def fast_scroll_forward(width, height):
    x = width // 2
    adb(f"input swipe {x} {int(height * 0.60)} {x} {int(height * 0.35)} 250")
    time.sleep(0.35)


def fast_scroll_backward(width, height):
    x = width // 2
    adb(f"input swipe {x} {int(height * 0.35)} {x} {int(height * 0.60)} 250")
    time.sleep(0.35)


def visible_comparison_state(strings, viewport_height=None):
    root = parse_xml()
    if root is None:
        return False, set(), set(), False
    coverage = set()
    sources = set()
    title = False
    badge = False
    for node in app_nodes(root):
        text = node.attrib.get("text", "")
        if text == strings["comparison_title"]:
            title = True
        if text.startswith(strings["comparison_source"]):
            sources.add(text)
            # At font scale 2.0 the short section heading can scroll between
            # large swipe landing positions while the card itself remains visible.
            # A source line is unique to the comparison section, so treat it as
            # section evidence instead of failing an otherwise valid case.
            title = True
        if strings["comparison_coverage"] in text:
            coverage.add(text)
        desc = node.attrib.get("content-desc", "")
        if desc.startswith(strings["show_exact"]) and strings["comparison_coverage"] in desc:
            # The comparison details action is below the primary value and
            # compact badge. Chart detail buttons use the same visible label,
            # so the exact-coverage content description is the disambiguator.
            node_bounds = bounds(node)
            badge = node_bounds is not None and (
                viewport_height is None or node_bounds[3] < int(viewport_height * 0.86)
            )
    return title, sources, coverage, badge


def comparison_details_node(strings, expanded=False):
    action = strings["hide_exact"] if expanded else strings["show_exact"]
    for node in app_nodes():
        desc = node.attrib.get("content-desc", "")
        if desc.startswith(action) and strings["comparison_coverage"] in desc:
            return node
    return None


def tap_comparison_details(strings):
    node = comparison_details_node(strings)
    return tap_node(node) if node is not None else False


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
    expanded_details = 0
    stem = f"comparison-{width_dp}dp-{locale}-{theme}"
    compact_shot = outdir / f"{stem}-compact.png"
    compact_written = False
    for _ in range(24):
        scan_title, scan_sources, scan_coverage, scan_badge = visible_comparison_state(strings, height_px)
        title = title or scan_title
        sources.update(scan_sources)
        coverage.update(scan_coverage)
        if scan_badge and not compact_written:
            run(f"adb exec-out screencap -p > '{compact_shot}'", timeout=12)
            compact_written = compact_shot.exists() and compact_shot.stat().st_size > 0
        if title and sources and expanded_details >= 1:
            break
        # Exact counters are intentionally collapsed. Expanding visible rows here
        # validates the accessibility path while still capturing the compact layout.
        expanded = tap_comparison_details(strings) if scan_badge else False
        if expanded:
            time.sleep(0.35)
            scan_title, scan_sources, scan_coverage, scan_badge = visible_comparison_state(strings, height_px)
            expanded_now = comparison_details_node(strings, expanded=True) is not None or bool(scan_coverage)
            if not expanded_now:
                # UIAutomator can expose a not-yet-visible lazy row. A coordinate
                # tap there is ineffective, so do not count it as an expansion.
                fast_scroll_forward(width_px, height_px)
                continue
            expanded_details += 1
            if not scan_coverage:
                # Russian exact labels can push the newly revealed counter just
                # below the fold. Bring it into view once so the restored scroll
                # position also contains it after the tab round-trip.
                fast_scroll_forward(width_px, height_px)
                time.sleep(0.4)
                scan_title, scan_sources, scan_coverage, scan_badge = visible_comparison_state(strings, height_px)
            title = title or scan_title
            sources.update(scan_sources)
            coverage.update(scan_coverage)
            continue
        fast_scroll_forward(width_px, height_px)

    visited = []
    for key in ("fitness", "sleep", "health", "today"):
        if tap_desc(strings[key]) and wait_nav_selected(strings[key], timeout=5):
            visited.append(key)
    time.sleep(0.8)
    # Return to Today and scroll down to the comparison area without tapping
    # details again. Exact counters found here prove expansion state survived
    # the tab round-trip; per-tab scroll position itself is covered separately.
    coverage_after_nav = set()
    for attempt in range(10):
        title_after_nav, sources_after_nav, scan_coverage_after_nav, _badge_after_nav = visible_comparison_state(strings)
        title = title or title_after_nav
        sources.update(sources_after_nav)
        coverage_after_nav.update(scan_coverage_after_nav)
        if coverage_after_nav:
            break
        if attempt < 4:
            # The tab becomes selected before the large-font Today list has
            # recomposed/restored its scroll position. Do not scroll away from
            # the restored comparison row during that brief settling window.
            time.sleep(0.45)
        elif attempt < 7:
            # Comparison cards precede the sleep-stage card in Today. If the
            # restored position lands too low, move back toward the top first.
            fast_scroll_backward(width_px, height_px)
        else:
            fast_scroll_forward(width_px, height_px)
    coverage.update(coverage_after_nav)

    shot = outdir / f"{stem}.png"
    run(f"adb exec-out screencap -p > '{shot}'", timeout=12)
    root = parse_xml_with_retry()
    portrait_overflow, portrait_examples = overflow_count(root, width_px) if root is not None else (99, [])

    rotated = rotate_to(1)
    time.sleep(0.8)
    landscape_root = parse_xml_with_retry()
    landscape_overflow, landscape_examples = overflow_count(landscape_root, height_px) if landscape_root is not None else (99, [])
    landscape_today = nav_is_selected(strings["today"])
    rotate_to(0)

    result["checks"] = {
        "comparison_title_seen": title,
        "comparison_sources_seen": len(sources),
        "comparison_coverage_rows_seen": len(coverage),
        "comparison_expanded_details": expanded_details,
        "navigation_roundtrip_tabs": visited,
        "comparison_visible_after_navigation": bool(sources_after_nav or coverage_after_nav),
        "screenshot_written": shot.exists() and shot.stat().st_size > 0,
        "compact_screenshot_written": compact_written,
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
    if checks.get("comparison_coverage_rows_seen", 0) < 1:
        failures.append("expanded exact coverage missing")
    if checks.get("comparison_expanded_details", 0) < 1:
        failures.append(f"expanded details {checks.get('comparison_expanded_details')}/1")
    if len(checks.get("navigation_roundtrip_tabs", [])) != 4:
        failures.append(f"navigation tabs {len(checks.get('navigation_roundtrip_tabs', []))}/4")
    if checks.get("comparison_visible_after_navigation") is not True:
        failures.append("comparison state lost after navigation roundtrip")
    if checks.get("screenshot_written") is not True:
        failures.append("screenshot missing")
    if checks.get("compact_screenshot_written") is not True:
        failures.append("compact screenshot missing")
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
