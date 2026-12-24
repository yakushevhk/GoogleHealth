#!/usr/bin/env python3
"""Synthetic behavioral conformance smoke for full implementations.

Uses dry_run/write-rejection paths only: no Google credentials and no upstream network.
It verifies that Rust, Go, TypeScript, and Python construct equivalent validated write
payloads and expose the same safety validation semantics for representative cases;
C/Zig/PHP are checked for their implemented write helper.
"""

import json
import os
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BUN = Path.home() / ".bun/bin/bun"
PY = ROOT / "py/.venv/bin/python"
if not PY.exists():
    PY = Path(sys.executable)

IMPLS = {
    "rust": ([str((ROOT / "target/release/google-health-mcp") if (ROOT / "target/release/google-health-mcp").exists() else (ROOT / "target/debug/google-health-mcp"))], ROOT),
    "go": ([str(ROOT / "go/google-health-mcp")], ROOT / "go"),
    "typescript": ([str(BUN), "src/index.ts"], ROOT / "ts"),
    "python": ([str(PY), "-m", "google_health_mcp.server"], ROOT / "py"),
}

HYDRATION_ARGS = {
    "amount_milliliters": 250,
    "start_time": "2026-01-01T08:00:00Z",
    "end_time": "2026-01-01T08:01:00Z",
    "utc_offset": "0s",
    "dry_run": True,
}
NUTRITION_ARGS = {
    "meal_type": "lunch",
    "food_display_name": "Synthetic salad",
    "energy_kcal": 450,
    "total_fat_grams": 12,
    "total_carbohydrate_grams": 50,
    "serving": {
        "amount": 1,
        "foodMeasurementUnit": "users/me/dataTypes/food-measurement-unit/dataPoints/synthetic-unit",
    },
    "start_time": "2026-01-01T12:00:00Z",
    "end_time": "2026-01-01T12:30:00Z",
    "utc_offset": "0s",
    "dry_run": True,
}

EXERCISE_ARGS = {
    "exercise_type": "strength_training",
    "start_time": "2026-01-01T18:00:00Z",
    "end_time": "2026-01-01T18:45:00Z",
    "utc_offset": "0s",
    "dry_run": True,
}

PARTIAL_IMPLS = {
    "c": ([str(ROOT / "c/google-health-mcp")], ROOT / "c"),
    "zig": ([str(ROOT / "zig/zig-out/bin/google-health-mcp")], ROOT / "zig"),
    "php": (["php", "main.php"], ROOT / "php"),
}


def query(proc, req_id, method, params=None):
    req = {"jsonrpc": "2.0", "id": req_id, "method": method, "params": params or {}}
    proc.stdin.write(json.dumps(req) + "\n")
    proc.stdin.flush()
    deadline = time.time() + 20
    while time.time() < deadline:
        line = proc.stdout.readline()
        if not line:
            break
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            continue
        if msg.get("id") == req_id:
            return msg
    raise RuntimeError(f"timeout waiting for {method}")


def launch_cmd(cmd, cwd):
    env = {
        **os.environ,
        "GOOGLE_CLIENT_ID": "behavioral-synthetic",
        "GOOGLE_CLIENT_SECRET": "behavioral-synthetic",
        "GOOGLE_REFRESH_TOKEN": "behavioral-synthetic",
    }
    env.pop("GOOGLE_HEALTH_ENABLE_WRITES", None)
    proc = subprocess.Popen(cmd, cwd=cwd, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    query(proc, 1, "initialize", {"protocolVersion": "2025-11-25", "capabilities": {}, "clientInfo": {"name": "behavioral-parity", "version": "1"}})
    proc.stdin.write(json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized", "params": {}}) + "\n")
    proc.stdin.flush()
    return proc


def call(proc, req_id, name, arguments):
    return query(proc, req_id, "tools/call", {"name": name, "arguments": arguments})


def payload(msg):
    if msg.get("error"):
        return {"error": msg["error"].get("message", "MCP error")}
    result = msg.get("result") or {}
    content = result.get("content") or []
    text = content[0].get("text", "") if content else ""
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        if result.get("isError"):
            return {"error": text.removeprefix("ERROR: ")}
        return {"raw": text, "isError": bool(result.get("isError"))}


def error_text(value):
    if isinstance(value, dict):
        return str(value.get("error") or value.get("raw") or "")
    return str(value)


def main():
    bodies = {"hydration": {}, "nutrition": {}, "exercise": {}}
    validations = {}
    for index, name in enumerate(IMPLS):
        proc = launch_cmd(*IMPLS[name])
        try:
            hydration = payload(call(proc, 10, "add_hydration_log", HYDRATION_ARGS))
            nutrition = payload(call(proc, 11, "add_nutrition_log", NUTRITION_ARGS))
            exercise = payload(call(proc, 16, "add_exercise_session", EXERCISE_ARGS))
            rejection = payload(call(proc, 12, "add_weight_sample", {"weight_kg": 70, "timestamp": "2026-01-01T08:00:00Z"}))
            bad_rollup = payload(call(proc, 13, "daily_rollup_data_points", {
                "data_type": "heart-rate", "start_date": "2026-01-01", "end_date": "2026-01-20",
            }))
            short_family = payload(call(proc, 14, "list_data_points", {
                "data_type": "steps", "data_source_family": "google-sources",
            }))
            excluded_family = payload(call(proc, 15, "list_data_points", {
                "data_type": "food", "data_source_family": "users/me/dataSourceFamilies/self-sources",
            }))
            bodies["hydration"][name] = hydration.get("body")
            bodies["nutrition"][name] = nutrition.get("body")
            bodies["exercise"][name] = exercise.get("body")
            validations[name] = {
                "write_rejected": "GOOGLE_HEALTH_ENABLE_WRITES" in error_text(rejection),
                "range_rejected": "14-day maximum" in error_text(bad_rollup),
                "short_family_rejected": "full resource URI" in error_text(short_family),
                "excluded_family_rejected": "not supported" in error_text(excluded_family),
            }
        finally:
            proc.kill()
            proc.wait()

    partial_validations = {}
    for name, command in PARTIAL_IMPLS.items():
        proc = launch_cmd(*command)
        try:
            rejection = payload(call(proc, 20, "add_weight_sample", {"weight_kg": 70, "timestamp": "2026-01-01T08:00:00Z"}))
            dry = payload(call(proc, 21, "add_weight_sample", {"weight_kg": 70, "timestamp": "2026-01-01T08:00:00Z", "dry_run": True}))
            partial_validations[name] = {
                "write_rejected": "GOOGLE_HEALTH_ENABLE_WRITES" in error_text(rejection),
                "dry_run_available": isinstance(dry, dict) and dry.get("dry_run") is True and "weightGrams" in json.dumps(dry),
            }
        finally:
            proc.kill()
            proc.wait()

    checks = []
    for case, by_impl in bodies.items():
        values = list(by_impl.values())
        checks.append({"check": f"{case} dry-run body identical", "pass": bool(values[0]) and all(v == values[0] for v in values)})
    checks.append({"check": "default write rejection semantics", "pass": all(v["write_rejected"] for v in validations.values())})
    checks.append({"check": "14-day rollup boundary semantics", "pass": all(v["range_rejected"] for v in validations.values())})
    checks.append({"check": "data-source-family URI validation", "pass": all(v["short_family_rejected"] for v in validations.values())})
    checks.append({"check": "data-source-family list exclusions", "pass": all(v["excluded_family_rejected"] for v in validations.values())})
    checks.append({"check": "partial implementations reject writes by default", "pass": all(v["write_rejected"] for v in partial_validations.values())})
    checks.append({"check": "partial implementation dry-runs remain available", "pass": all(v["dry_run_available"] for v in partial_validations.values())})
    report = {"upstream": "not contacted; synthetic dry-run/error paths only", "implementations": list(IMPLS), "checks": checks, "validations": validations, "partial_validations": partial_validations}
    print(json.dumps(report, indent=2))
    return 0 if all(c["pass"] for c in checks) else 1


if __name__ == "__main__":
    sys.exit(main())
