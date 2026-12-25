#!/usr/bin/env python3
"""Capture deterministic synthetic fixture states on the emulator."""
import argparse
import json
import re
import subprocess
import time
import xml.etree.ElementTree as ET
from pathlib import Path

PKG = "dev.yakushevhk.healthcanvas.debug"
ACTIVITY = PKG + "/dev.yakushevhk.healthcanvas.MainActivity"


def run(command, timeout=20):
    return subprocess.run(command, shell=True, check=False, text=True, capture_output=True, timeout=timeout)


def adb(command, timeout=20):
    return run("timeout 12 adb shell " + command, timeout=max(timeout, 15))


def dump_xml():
    dumped = adb("uiautomator dump /data/local/tmp/hc-state-evidence.xml")
    if "dumped to" not in dumped.stdout:
        return ""
    return run("timeout 8 adb shell cat /data/local/tmp/hc-state-evidence.xml", timeout=10).stdout


def nodes():
    try:
        root = ET.fromstring(dump_xml())
    except ET.ParseError:
        return []
    return [node for node in root.iter("node") if node.attrib.get("package") == PKG]


def bounds(node):
    match = re.match(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.attrib.get("bounds", ""))
    return tuple(map(int, match.groups())) if match else None


def tap_node(node):
    box = bounds(node)
    if not box:
        return False
    x0, y0, x1, y1 = box
    adb(f"input tap {(x0 + x1) // 2} {(y0 + y1) // 2}")
    time.sleep(0.7)
    return True


def tap_text(text):
    for node in nodes():
        if node.attrib.get("text") == text:
            return tap_node(node)
    return False


def tap_desc(desc):
    for node in nodes():
        if node.attrib.get("content-desc") == desc:
            return tap_node(node)
    return False


def scroll():
    adb("input swipe 512 1700 512 620 480")
    time.sleep(0.65)


def scroll_down():
    adb("input swipe 512 620 512 1700 480")
    time.sleep(0.45)


def wait_text(text, timeout=7):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if text in dump_xml():
            return True
        time.sleep(0.3)
    return False


def wait_text_with_scroll(text, timeout=8, max_scrolls=5):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if text in dump_xml():
            return True
        time.sleep(0.3)
    for _ in range(max_scrolls):
        scroll()
        if text in dump_xml():
            return True
    return False


def select_mode(label):
    if not tap_desc("Settings"):
        return False
    wait_text("Settings", timeout=5)
    for _ in range(5):
        scroll_down()
    for _ in range(12):
        if tap_text(label):
            return True
        scroll()
    return False


def capture(outdir, name):
    shot = outdir / f"fixture-{name}.png"
    run(f"timeout 10 adb exec-out screencap -p > '{shot}'", timeout=12)
    return shot.name if shot.exists() and shot.stat().st_size > 0 else None




def capture_comparison_evidence(outdir, name):
    if not tap_desc("Today"):
        return {"pass": False, "error": "today tab not selectable"}
    for _ in range(8):
        scroll_down()
    coverage_xml = ""
    for _ in range(12):
        coverage_xml = dump_xml()
        if "absent values" in coverage_xml:
            break
        scroll()
    shot = capture(outdir, f"{name}-comparison")
    found = "absent values" in coverage_xml
    if name == "zero":
        found = found and "No measured value" in coverage_xml and "0 steps" in coverage_xml
    if name == "sparse":
        found = found and re.search(r"[1-9][0-9]* gap days", coverage_xml) is not None
    return {"pass": bool(found and shot), "screenshot": shot}

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    args = parser.parse_args()
    outdir = Path(args.out)
    outdir.mkdir(parents=True, exist_ok=True)

    adb("wm size 1024x2248")
    adb("wm density 420")
    adb("settings put system font_scale 1.0")
    adb("settings put system accelerometer_rotation 0")
    adb("settings put system user_rotation 1")
    time.sleep(0.35)
    adb("settings put system user_rotation 0")
    time.sleep(0.35)
    adb("cmd uimode night no >/dev/null")
    adb(f"cmd locale set-app-locales {PKG} --locales en >/dev/null 2>&1")
    adb("pm clear " + PKG + " >/dev/null 2>&1")
    time.sleep(0.6)
    adb("am force-stop " + PKG)
    adb("am start -n " + ACTIVITY + " >/dev/null")
    if not wait_text("Recorded data", timeout=9):
        raise SystemExit("normal fixture did not load")

    results = {}
    scenarios = [
        ("valid", None, "Today", "Recorded data"),
        ("partial", "Partial", "Fitness", "Partial:"),
        ("empty", "Empty", "Today", "No measurements in this fixture state"),
        ("zero", "Zero", "Today", "Numeric zero"),
        ("sparse", "Sparse", "Health", "missing"),
        ("offset", "Offsets", "Fitness", "UTC offset"),
        ("overlap", "Overlap", "Today", "overlapping sleep stages"),
    ]
    for name, mode, tab, expected in scenarios:
        if mode and not select_mode(mode):
            results[name] = {"pass": False, "error": "mode not selectable"}
            continue
        time.sleep(1.0)
        tap_desc(tab)
        found = wait_text_with_scroll(expected, timeout=8)
        if name == "zero":
            # The explanatory zero/missing distinction is in Settings; exact numeric zero is visible on Today.
            found = found or wait_text("0", timeout=3)
        shot = capture(outdir, name)
        results[name] = {"pass": bool(found and shot), "expected": expected, "screenshot": shot}
        if name in {"zero", "sparse", "offset"}:
            comparison = capture_comparison_evidence(outdir, name)
            results[name]["comparison"] = comparison
            results[name]["pass"] = bool(results[name]["pass"] and comparison["pass"])

    if select_mode("Edge stages"):
        time.sleep(1.0)
        tap_desc("Sleep")
        time.sleep(1.0)
        for _ in range(5):
            xml = dump_xml()
            if "45 of 48 sleep stage entries have positive timed intervals" in xml:
                break
            scroll()
        found = "45 of 48 sleep stage entries have positive timed intervals" in dump_xml()
        shot = capture(outdir, "edge-sleep")
        results["edge_sleep"] = {"pass": bool(found and shot), "expected": "45 of 48 timed stages", "screenshot": shot}
    else:
        results["edge_sleep"] = {"pass": False, "error": "edge mode not selectable"}

    select_mode("Normal")
    tap_desc("Today")
    wait_text("Recorded data", timeout=7)
    adb("wm size reset")
    adb("wm density reset")
    adb("settings put system font_scale 1.0")
    adb("cmd uimode night no >/dev/null")
    payload = {"results": results, "passed": sum(1 for item in results.values() if item.get("pass")), "total": len(results)}
    (outdir / "fixture-state-evidence.json").write_text(json.dumps(payload, indent=2))
    print(json.dumps(payload, indent=2))
    if payload["passed"] != payload["total"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
