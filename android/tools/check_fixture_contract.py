#!/usr/bin/env python3
"""Validate the bundled Android synthetic fixture against the app's offline contract."""
import json
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "app/src/main/assets/synthetic-demo.json"
MANIFEST = ROOT / "app/src/main/AndroidManifest.xml"

def instant(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00"))  # noqa: FURB162 - Python 3.10 compatibility

errors = []
data = json.loads(FIXTURE.read_text())
if data.get("schemaVersion") != 1:
    errors.append("schemaVersion must be 1")
if data.get("synthetic") is not True:
    errors.append("fixture must be explicitly synthetic")
days = data.get("days", [])
if len(days) != 30:
    errors.append(f"expected 30 deterministic days, got {len(days)}")
dates = [day.get("date") for day in days]
if len(set(dates)) != len(dates) or dates != sorted(dates):
    errors.append("day dates must be unique and sorted")
if dates and dates[-1] != data.get("baseDate"):
    errors.append("baseDate must be the final fixture day")

numeric_fields = [
    "steps", "distanceMillimeters", "activeCaloriesKcal", "totalCaloriesKcal",
    "heartRateAverageBpm", "heartRateMinBpm", "heartRateMaxBpm",
    "restingHeartRateBpm", "hrvRmssdMs", "oxygenSaturationPercent",
    "respiratoryRateBreathsPerMinute", "weightKilograms",
]
for day in days:
    day_date = day.get("date", "<missing>")
    for field in numeric_fields:
        value = day.get(field)
        if value is not None and value < 0:
            errors.append(f"{day_date}: {field} must not be negative")
    sleep = day.get("sleep")
    if sleep:
        if not sleep.get("startTime") or not sleep.get("endTime"):
            errors.append(f"{day_date}: timed sleep session requires start/end timestamps")
        else:
            start = instant(sleep["startTime"])
            end = instant(sleep["endTime"])
            if end <= start:
                errors.append(f"{day_date}: sleep end must be after start")
            if end.date().isoformat() != day_date:
                errors.append(f"{day_date}: sleep must be attributed by civil end date")
        for stage in sleep.get("stages", []):
            if not stage.get("startTime") or not stage.get("endTime"):
                errors.append(f"{day_date}: sleep stage missing recorded timestamps")
                continue
            if instant(stage["endTime"]) <= instant(stage["startTime"]):
                errors.append(f"{day_date}: sleep stage end must be after start")
    for session in day.get("exercise", []):
        if session.get("date") != day_date:
            errors.append(f"{day_date}: exercise date attribution mismatch")
        if (
            session.get("startTime")
            and session.get("endTime")
            and instant(session["endTime"]) <= instant(session["startTime"])
        ):
            errors.append(f"{day_date}: exercise end must be after start")

manifest = MANIFEST.read_text()
if "android.permission.INTERNET" in manifest:
    errors.append("demo manifest must not request INTERNET")
if 'android:allowBackup="false"' not in manifest:
    errors.append("demo manifest must disable backup")

if errors:
    for error in errors:
        print(f"FAIL {error}")
    sys.exit(1)
print(f"PASS android fixture contract: days={len(days)} exercises={sum(len(day.get('exercise', [])) for day in days)} sleep_sessions={sum(1 for day in days if day.get('sleep'))}")
