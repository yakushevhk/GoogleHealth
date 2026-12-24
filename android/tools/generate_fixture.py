#!/usr/bin/env python3
"""Generate the bundled Android synthetic demo fixture from repository fixtures.

This intentionally imports the validated mock implementation instead of copying its
series logic. Output is semantic demo data for the native preview; it is fictional,
contains no credentials, and is not a live-upstream snapshot.
"""
import importlib.util
import json
from copy import deepcopy
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MODULE_PATH = ROOT / "scripts/mock-google-health.py"
OUT = ROOT / "android/app/src/main/assets/synthetic-demo.json"
spec = importlib.util.spec_from_file_location("mock_google_health", MODULE_PATH)
mock = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mock)

BASE = date(2026, 1, 2)


def nested_number(value, *path):
    cur = value
    for key in path:
        if not isinstance(cur, dict) or key not in cur:
            return None
        cur = cur[key]
    return cur if isinstance(cur, (int, float)) else None



def weight_kilograms(grams):
    return None if grams is None else round(grams / 1000, 2)

def rollup_number(field, day, *path):
    return nested_number(mock.scaled_fixture_value(field, day), *path)


sleep_sessions = mock.synthetic_sleep_series()
exercise_sessions = mock.synthetic_exercise_series()
sleep_by_end = {s["sleep"]["interval"]["civilEndTime"]: s for s in sleep_sessions}
exercise_by_date = {}
for item in exercise_sessions:
    exercise_by_date.setdefault(item["exercise"]["interval"]["civilStartTime"], []).append(item)

# Extend the deterministic week to a 30-day synthetic month using the mock's own
# series_factor/scaling rules. Sparse workout/sleep availability intentionally
# demonstrates partial/missing states instead of inventing completeness.
days = []
for offset in range(-29, 1):
    day = BASE + timedelta(days=offset)
    iso = day.isoformat()
    sleep_item = sleep_by_end.get(iso)
    sleep = None
    if sleep_item:
        src = sleep_item["sleep"]
        stages = []
        for stage in src.get("stages", []):
            stages.append({
                "type": stage.get("type") or stage.get("stage"),
                "startTime": stage.get("startTime"),
                "endTime": stage.get("endTime"),
                "minutes": stage.get("minutes"),
            })
        sleep = {
            "startTime": src["interval"].get("startTime"),
            "endTime": src["interval"].get("endTime"),
            "startUtcOffset": src["interval"].get("startUtcOffset"),
            "endUtcOffset": src["interval"].get("endUtcOffset"),
            "minutesAsleep": src.get("summary", {}).get("minutesAsleep"),
            "minutesAwake": src.get("summary", {}).get("minutesAwake"),
            "minutesInSleepPeriod": src.get("summary", {}).get("minutesInSleepPeriod"),
            "stages": stages,
        }
    exercises = []
    for item in exercise_by_date.get(iso, []):
        src = item["exercise"]
        exercises.append({
            "date": iso,
            "type": src.get("exerciseType"),
            "name": src.get("displayName"),
            "startTime": src["interval"].get("startTime"),
            "endTime": src["interval"].get("endTime"),
            "startUtcOffset": src["interval"].get("startUtcOffset"),
            "endUtcOffset": src["interval"].get("endUtcOffset"),
            "activeDuration": src.get("activeDuration"),
            "metrics": deepcopy(src.get("metricsSummary") or {}),
        })
    days.append({
        "date": iso,
        "steps": rollup_number("steps", day),
        "distanceMillimeters": rollup_number("distance", day, "millimeters"),
        "activeCaloriesKcal": rollup_number("activeEnergyBurned", day, "energy", "kcal"),
        "totalCaloriesKcal": rollup_number("totalCalories", day, "energy", "kcal"),
        "heartRateAverageBpm": rollup_number("heartRate", day, "average"),
        "heartRateMinBpm": rollup_number("heartRate", day, "min"),
        "heartRateMaxBpm": rollup_number("heartRate", day, "max"),
        "restingHeartRateBpm": rollup_number("dailyRestingHeartRate", day, "beatsPerMinute"),
        "hrvRmssdMs": rollup_number("dailyHeartRateVariability", day, "rmssdMillis"),
        "oxygenSaturationPercent": rollup_number("dailyOxygenSaturation", day, "averagePercentage"),
        "respiratoryRateBreathsPerMinute": rollup_number("dailyRespiratoryRate", day, "breathsPerMinute"),
        "weightKilograms": weight_kilograms(rollup_number("weight", day, "grams")),
        "sleep": sleep,
        "exercise": exercises,
    })

fixture = {
    "schemaVersion": 1,
    "synthetic": True,
    "generatedFrom": "demo/synthetic-fixtures.json via scripts/mock-google-health.py deterministic series",
    "baseDate": BASE.isoformat(),
    "source": {
        "label": "Google Health API · synthetic fixture",
        "pairedDevice": mock.FIXTURES["pairedDevices"]["pairedDevices"][0].get("displayName"),
        "lastSyncTime": mock.FIXTURES["pairedDevices"]["pairedDevices"][0].get("lastSyncTime"),
        "attributionNotice": "Paired-device sync metadata does not prove the source of an individual measurement.",
    },
    "days": days,
}
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps(fixture, indent=2, ensure_ascii=False) + "\n")
print(f"wrote {OUT} days={len(days)}")
