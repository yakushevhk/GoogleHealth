#!/usr/bin/env python3
"""Verify force-stop process restoration and real rotation on the emulator."""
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
    dumped = adb("uiautomator dump /data/local/tmp/hc-process-restore.xml")
    if "dumped to" not in dumped.stdout:
        return ""
    return run("timeout 8 adb shell cat /data/local/tmp/hc-process-restore.xml", timeout=10).stdout


def nodes():
    try:
        root = ET.fromstring(dump_xml())
    except ET.ParseError:
        return []
    return [node for node in root.iter("node") if node.attrib.get("package") == PKG]


def bounds(node):
    match = re.match(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.attrib.get("bounds", ""))
    return tuple(map(int, match.groups())) if match else None


def tap_desc(desc):
    for node in nodes():
        if node.attrib.get("content-desc") == desc:
            box = bounds(node)
            if not box:
                return False
            x0, y0, x1, y1 = box
            adb(f"input tap {(x0 + x1) // 2} {(y0 + y1) // 2}")
            time.sleep(0.8)
            return True
    return False


def wait_text(text, timeout=8):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if text in dump_xml():
            return True
        time.sleep(0.4)
    return False


def launch(clear=False):
    if clear:
        adb("pm clear " + PKG + " >/dev/null 2>&1")
    adb("am force-stop " + PKG)
    time.sleep(0.4)
    adb("am start -n " + ACTIVITY + " >/dev/null")
    time.sleep(3)


def rotation():
    window = run("timeout 12 adb shell dumpsys window 2>/dev/null | grep mCurrentRotation | head -1", timeout=15).stdout
    match = re.search(r"ROTATION_(0|90|180|270)", window)
    return {"0": 0, "90": 1, "180": 2, "270": 3}.get(match.group(1), -1) if match else -1


def set_rotation(target):
    adb("settings put system accelerometer_rotation 0")
    adb(f"settings put system user_rotation {target}")
    deadline = time.time() + 8
    while time.time() < deadline:
        if rotation() == target:
            return True
        time.sleep(0.5)
    return False


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    args = parser.parse_args()
    outdir = Path(args.out)
    outdir.mkdir(parents=True, exist_ok=True)

    adb("wm size reset")
    adb("wm density reset")
    adb("settings put system font_scale 1.0")
    adb("cmd uimode night no >/dev/null")
    adb(f"cmd locale set-app-locales {PKG} --locales en >/dev/null 2>&1")
    set_rotation(0)
    launch(clear=True)

    result = {"checks": {}, "failures": []}
    result["checks"]["initial_loaded"] = wait_text("Recorded data", timeout=9)
    result["checks"]["previous_tap"] = tap_desc("Previous day")
    result["checks"]["jan1_visible_before_kill"] = wait_text("Jan 1, 2026", timeout=5)

    adb("am force-stop " + PKG)
    time.sleep(0.8)
    adb("am start -n " + ACTIVITY + " >/dev/null")
    time.sleep(3)
    result["checks"]["process_restore_loaded"] = wait_text("Recorded data", timeout=9)
    result["checks"]["process_restore_keeps_date"] = wait_text("Jan 1, 2026", timeout=5)
    run(f"adb exec-out screencap -p > '{outdir / 'process-restored.png'}'", timeout=12)

    result["checks"]["rotation_reached_landscape"] = set_rotation(1)
    time.sleep(1.0)
    xml = dump_xml()
    result["checks"]["rotation_keeps_today_content"] = "Recorded data" in xml and "Jan 1, 2026" in xml
    run(f"adb exec-out screencap -p > '{outdir / 'rotation-restored.png'}'", timeout=12)
    result["checks"]["rotation_returns_portrait"] = set_rotation(0)

    for key, value in result["checks"].items():
        if value is not True:
            result["failures"].append(f"{key}={value}")
    adb("settings put system accelerometer_rotation 0")
    adb("settings put system user_rotation 0")
    adb("pm clear " + PKG + " >/dev/null 2>&1")
    (outdir / "process-rotation-restore.json").write_text(json.dumps(result, indent=2))
    print(json.dumps(result, indent=2))
    if result["failures"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
