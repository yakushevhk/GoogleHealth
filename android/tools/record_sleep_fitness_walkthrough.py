#!/usr/bin/env python3
"""Record a short silent sleep/fitness correctness walkthrough on the emulator."""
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
    dumped = adb("uiautomator dump /data/local/tmp/hc-sleep-fitness-record.xml")
    if "dumped to" not in dumped.stdout:
        return ""
    return run("timeout 8 adb shell cat /data/local/tmp/hc-sleep-fitness-record.xml", timeout=10).stdout


def nodes():
    try:
        root = ET.fromstring(dump_xml())
    except ET.ParseError:
        return []
    return [node for node in root.iter("node") if node.attrib.get("package") == PKG]


def bounds(node):
    match = re.match(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.attrib.get("bounds", ""))
    return tuple(map(int, match.groups())) if match else None


def tap_matching(predicate):
    for node in nodes():
        box = bounds(node)
        if predicate(node) and box:
            x0, y0, x1, y1 = box
            adb(f"input tap {(x0 + x1) // 2} {(y0 + y1) // 2}")
            time.sleep(0.65)
            return True
    return False


def tap_text(text):
    return tap_matching(lambda node: node.attrib.get("text") == text)


def tap_desc(desc):
    return tap_matching(lambda node: node.attrib.get("content-desc") == desc)


def wait_text(text, timeout=7):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if text in dump_xml():
            return True
        time.sleep(0.3)
    return False


def scroll():
    adb("input swipe 512 1700 512 620 500")
    time.sleep(0.7)


def scroll_down():
    adb("input swipe 512 620 512 1700 500")
    time.sleep(0.45)


def tap_desc_until(desc, ready_text, timeout=5):
    for _ in range(3):
        if tap_desc(desc) and wait_text(ready_text, timeout=timeout):
            return True
    return False


def select_mode(label):
    tap_desc("Settings")
    wait_text("Settings", timeout=5)
    for _ in range(10):
        if tap_text(label):
            time.sleep(0.8)
            return True
        scroll()
    return False


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    args = parser.parse_args()
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    apk = Path(__file__).resolve().parents[1] / "app/build/outputs/apk/debug/app-debug.apk"
    if apk.exists():
        result = run("timeout 60 adb install -r '" + str(apk) + "'", timeout=65)
        if result.returncode != 0:
            raise SystemExit("debug APK install failed")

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

    device_path = "/data/local/tmp/sleep-fitness-walkthrough.mp4"
    adb("rm -f " + device_path + " >/dev/null 2>&1")
    recorder = subprocess.Popen(
        "adb shell screenrecord --time-limit 70 " + device_path,
        shell=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    time.sleep(0.9)
    adb("am start -n " + ACTIVITY + " >/dev/null")
    if not wait_text("Recorded data", timeout=8):
        recorder.terminate()
        raise SystemExit("synthetic app did not launch")

    tap_desc("Fitness")
    time.sleep(0.8)
    tap_text("Month")
    time.sleep(0.8)
    scroll()
    scroll()

    if select_mode("Edge stages"):
        tap_desc_until("Sleep", "Latest sleep stages")
        scroll()
        time.sleep(0.6)
        scroll()
        time.sleep(0.6)

    if select_mode("Overlap"):
        tap_desc_until("Today", "overlapping sleep stages", timeout=6)
        time.sleep(0.8)

    if select_mode("Normal"):
        tap_desc_until("Today", "Recorded data", timeout=7)
        time.sleep(0.6)

    adb("settings put system user_rotation 1")
    time.sleep(1.4)
    adb("settings put system user_rotation 0")
    time.sleep(1.4)
    adb("am force-stop " + PKG)
    time.sleep(0.5)
    adb("am start -n " + ACTIVITY + " >/dev/null")
    wait_text("Recorded data", timeout=7)
    time.sleep(0.8)

    recorder.wait(timeout=75)
    result = run("timeout 12 adb pull " + device_path + " '" + str(out) + "'", timeout=15)
    adb("wm size reset")
    adb("wm density reset")
    adb("settings put system font_scale 1.0")
    adb("settings put system accelerometer_rotation 0")
    adb("settings put system user_rotation 0")
    adb("cmd uimode night no >/dev/null")
    if result.returncode != 0 or not out.exists() or out.stat().st_size == 0:
        raise SystemExit("recording was not produced")
    print(f"recorded {out} ({out.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
