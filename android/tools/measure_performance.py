#!/usr/bin/env python3
"""Reproducible emulator-only performance capture for the synthetic debug APK.

The coordinates scale from the current display size. Results are contextual debug/emulator
measurements, not hardware performance claims.
"""

import argparse
import json
import re
import statistics
import subprocess
import time

PKG = "dev.yakushevhk.healthcanvas.debug"
ACTIVITY = f"{PKG}/dev.yakushevhk.healthcanvas.MainActivity"


def adb(*args: str) -> str:
    return subprocess.run(["adb", *args], check=True, text=True, capture_output=True).stdout


def shell(command: str) -> str:
    return adb("shell", command)


def launch() -> str:
    return shell(f"am start -W -n {ACTIVITY}")


def launch_time(pattern: str) -> int:
    output = launch()
    match = re.search(rf"{pattern}: (\d+)", output)
    if not match and pattern == "WaitTime":
        match = re.search(r"TotalTime: (\d+)", output)
    if not match:
        raise RuntimeError(f"missing {pattern}: {output}")
    return int(match.group(1))


def display_size() -> tuple[int, int]:
    match = re.search(r"(\d+)x(\d+)", shell("wm size"))
    if not match:
        return 1080, 2400
    return int(match.group(1)), int(match.group(2))


def tap(x: int, y: int) -> None:
    shell(f"input tap {x} {y}")
    time.sleep(0.42)


def swipe(x1: int, y1: int, x2: int, y2: int) -> None:
    shell(f"input swipe {x1} {y1} {x2} {y2} 420")
    time.sleep(0.5)


def reset_gfx() -> None:
    shell(f"dumpsys gfxinfo {PKG} reset")


def gfx_stats() -> dict:
    output = shell(f"dumpsys gfxinfo {PKG}")
    frames = re.search(r"Total frames rendered: (\d+)", output)
    janky = re.search(r"Janky frames: (\d+) \(([\d.]+)%\)", output)
    percentile = {
        key: (int(match.group(1)) if match else None)
        for key, match in (
            ("p50_ms", re.search(r"50th percentile: (\d+)ms", output)),
            ("p90_ms", re.search(r"90th percentile: (\d+)ms", output)),
            ("p95_ms", re.search(r"95th percentile: (\d+)ms", output)),
            ("p99_ms", re.search(r"99th percentile: (\d+)ms", output)),
        )
    }
    gpu = re.search(r"Total GPU memory usage:\s*\n\s*(\d+) bytes", output)
    mem = shell(f"dumpsys meminfo {PKG}")
    pss = re.search(r"TOTAL PSS:\s+(\d+)", mem)
    return {
        "frames": int(frames.group(1)) if frames else 0,
        "janky": int(janky.group(1)) if janky else 0,
        "janky_percent": float(janky.group(2)) if janky else 0.0,
        **percentile,
        "gpu_memory_bytes": int(gpu.group(1)) if gpu else None,
        "total_pss_kb": int(pss.group(1)) if pss else None,
    }


def median(values: list[int]) -> float:
    return statistics.median(values) if values else 0


def summarize(runs: list[dict]) -> dict:
    frames = sum(run["frames"] for run in runs)
    janky = sum(run["janky"] for run in runs)
    return {
        "runs": runs,
        "frames_total": frames,
        "janky_total": janky,
        "janky_percent_total": round((janky / frames * 100) if frames else 0, 2),
        "p50_ms": [run["p50_ms"] for run in runs],
        "p90_ms": [run["p90_ms"] for run in runs],
        "p95_ms": [run["p95_ms"] for run in runs],
        "p99_ms": [run["p99_ms"] for run in runs],
        "total_pss_kb": [run["total_pss_kb"] for run in runs],
        "gpu_memory_bytes": [run["gpu_memory_bytes"] for run in runs],
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("apk")
    parser.add_argument("output")
    args = parser.parse_args()

    adb("install", "-r", args.apk)
    shell(f"pm clear {PKG}")
    shell("input keyevent KEYCODE_WAKEUP")

    cold = []
    for _ in range(3):
        shell(f"am force-stop {PKG}")
        time.sleep(0.35)
        cold.append(launch_time("TotalTime"))
        time.sleep(1.2)

    warm = []
    for _ in range(3):
        shell("input keyevent KEYCODE_HOME")
        time.sleep(0.45)
        warm.append(launch_time("WaitTime"))
        time.sleep(0.65)

    width, height = display_size()
    nav_y = int(height * 0.91)
    nav_x = [int(width * part) for part in (0.125, 0.375, 0.625, 0.875)]
    center_x = width // 2
    scroll_high = int(height * 0.76)
    scroll_low = int(height * 0.34)

    # Ensure initial fixture load is outside the interaction measurement.
    launch()
    time.sleep(2.0)

    navigation_runs = []
    for _ in range(3):
        tap(nav_x[0], nav_y)
        reset_gfx()
        for _cycle in range(2):
            for x in nav_x[1:] + [nav_x[0]]:
                tap(x, nav_y)
        navigation_runs.append(gfx_stats())

    scroll_runs = []
    for _ in range(3):
        # Health has enough chart/detail content to remain scrollable for the whole
        # gesture sequence; measuring Today would mostly test overscroll idle time.
        tap(nav_x[3], nav_y)
        reset_gfx()
        for _pair in range(3):
            swipe(center_x, scroll_high, center_x, scroll_low)
            swipe(center_x, scroll_low, center_x, scroll_high)
        scroll_runs.append(gfx_stats())

    result = {
        "context": "Android 14 google_apis/x86_64 emulator, SwiftShader, debug APK; not a hardware performance claim",
        "display": f"{width}x{height}",
        "cold_total_ms": cold,
        "cold_total_median_ms": median(cold),
        "warm_wait_ms": warm,
        "warm_wait_median_ms": median(warm),
        "navigation": summarize(navigation_runs),
        "scroll": summarize(scroll_runs),
    }
    with open(args.output, "w", encoding="utf-8") as output:
        json.dump(result, output, indent=2)
        output.write("\n")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
