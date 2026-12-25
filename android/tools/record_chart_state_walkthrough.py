#!/usr/bin/env python3
"""Record a short silent emulator walkthrough of chart interaction and latest-state recovery."""
import argparse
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
    adb("uiautomator dump /data/local/tmp/hc-record.xml >/dev/null 2>&1")
    return run("adb shell cat /data/local/tmp/hc-record.xml").stdout


def nodes():
    try:
        root = ET.fromstring(dump_xml())
    except ET.ParseError:
        return []
    return [node for node in root.iter("node") if node.attrib.get("package") == PKG]


def bounds(node):
    match = re.match(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.attrib.get("bounds", ""))
    return tuple(map(int, match.groups())) if match else None


def tap_box(box):
    x0, y0, x1, y1 = box
    adb(f"input tap {(x0 + x1) // 2} {(y0 + y1) // 2}")
    time.sleep(0.7)


def tap_matching(predicate):
    for node in nodes():
        if predicate(node) and bounds(node):
            tap_box(bounds(node))
            return True
    return False


def tap_desc(desc):
    return tap_matching(lambda node: node.attrib.get("content-desc") == desc)


def tap_text(text):
    return tap_matching(lambda node: node.attrib.get("text") == text)


def wait_text(text, timeout=7):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if text in dump_xml():
            return True
        time.sleep(0.3)
    return False


def chart_box():
    for node in nodes():
        desc = node.attrib.get("content-desc", "")
        if "measured" in desc and "Selected" in desc:
            return bounds(node)
    return None


def scroll(width=1024, height=2248, start=0.76, end=0.28):
    x = width // 2
    adb(f"input swipe {x} {int(height * start)} {x} {int(height * end)} 520")
    time.sleep(0.8)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    args = parser.parse_args()
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)

    apk = Path(__file__).resolve().parents[1] / "app/build/outputs/apk/debug/app-debug.apk"
    if apk.exists():
        install = run("adb install -r '" + str(apk) + "'", timeout=60)
        if install.returncode != 0:
            raise SystemExit("debug APK install failed: " + install.stderr.strip())

    adb("wm size 1024x2248")
    adb("wm density 420")
    adb("settings put system font_scale 1.0")
    adb("cmd uimode night no >/dev/null")
    adb("settings put system accelerometer_rotation 1")
    adb("settings put system user_rotation 0")
    adb("pm clear " + PKG + " >/dev/null 2>&1")
    time.sleep(0.6)
    adb("cmd locale set-app-locales dev.yakushevhk.healthcanvas.debug --locales en >/dev/null 2>&1")
    adb("am force-stop " + PKG)

    device_path = "/data/local/tmp/chart-state-walkthrough.mp4"
    adb("rm -f " + device_path + " >/dev/null 2>&1")
    recorder = subprocess.Popen(
        "adb shell screenrecord --time-limit 90 " + device_path,
        shell=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    time.sleep(1.0)
    adb("am start -n " + ACTIVITY + " >/dev/null")
    if not wait_text("Recorded data", timeout=8):
        recorder.terminate()
        raise SystemExit("synthetic app did not launch for recording")
    time.sleep(1.2)

    box = chart_box()
    if box:
        x0, y0, x1, y1 = box
        adb(f"input tap {x0 + int((x1 - x0) * 0.18)} {(y0 + y1) // 2}")
        time.sleep(0.8)
        adb(f"input swipe {x0 + int((x1 - x0) * 0.25)} {(y0 + y1) // 2} {x0 + int((x1 - x0) * 0.78)} {(y0 + y1) // 2} 700")
        time.sleep(0.8)
    for _ in range(5):
        if tap_text("Show exact values"):
            break
        scroll()
    time.sleep(1.0)

    tap_desc("Fitness")
    time.sleep(1.1)
    tap_text("Month")
    time.sleep(0.9)
    box = chart_box()
    if box:
        x0, y0, x1, y1 = box
        adb(f"input tap {x0 + int((x1 - x0) * 0.55)} {(y0 + y1) // 2}")
        time.sleep(0.7)

    tap_desc("Sleep")
    time.sleep(1.1)
    scroll()
    tap_desc("Health")
    time.sleep(1.1)
    tap_text("Weight")
    time.sleep(0.8)
    tap_text("Month")
    time.sleep(0.8)

    tap_desc("Settings")
    wait_text("Settings", timeout=5)
    scroll()
    # Rapid mode changes intentionally exercise latest-request wins: Normal is final.
    tap_text("Empty")
    tap_text("Error")
    tap_text("Normal")
    time.sleep(1.3)
    tap_desc("Today")
    wait_text("Recorded data", timeout=7)
    time.sleep(1.0)

    run("adb emu rotate >/dev/null 2>&1")
    time.sleep(1.8)
    run("adb emu rotate >/dev/null 2>&1")
    time.sleep(1.8)
    tap_desc("Sleep")
    time.sleep(1.0)
    tap_desc("Today")
    time.sleep(1.2)
    adb("am force-stop " + PKG)
    time.sleep(0.5)
    adb("am start -n " + ACTIVITY + " >/dev/null")
    wait_text("Recorded data", timeout=7)
    time.sleep(1.0)

    recorder.wait(timeout=96)
    adb("cp " + device_path + " /data/local/tmp/chart-state-walkthrough-final.mp4 >/dev/null 2>&1")
    result = run("adb pull /data/local/tmp/chart-state-walkthrough-final.mp4 '" + str(out) + "'", timeout=20)
    if result.returncode != 0 or not out.exists() or out.stat().st_size == 0:
        result = run("adb pull " + device_path + " '" + str(out) + "'", timeout=20)
    adb("wm size reset")
    adb("wm density reset")
    adb("settings put system font_scale 1.0")
    adb("cmd uimode night no >/dev/null")
    if not out.exists() or out.stat().st_size == 0:
        raise SystemExit("recording was not produced")
    print(f"recorded {out} ({out.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
