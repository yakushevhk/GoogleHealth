#!/usr/bin/env python3
"""Seven-language behavioral conformance against the isolated synthetic mock gateway.

Unlike ``check-behavioral-parity.py`` (dry-run construction only), this harness performs
real loopback HTTP traffic. It verifies discovery, a representative daily summary,
stable/beta routing, pagination, static resources, and get-by-ID round trips against
checked-in golden JSON. No Google endpoint is contacted and every fixture is fictional.
"""

import argparse
import difflib
import json
import os
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BUN = Path.home() / ".bun/bin/bun"
PY = ROOT / "py/.venv/bin/python"
if not PY.exists():
    PY = Path(sys.executable)
GOLDEN_DIR = ROOT / "demo" / "golden"
REPORT_PATH = ROOT / "docs" / "mock-conformance-report.json"

IMPLS = {
    "rust": ([str((ROOT / "target/release/google-health-mcp") if (ROOT / "target/release/google-health-mcp").exists() else (ROOT / "target/debug/google-health-mcp"))], ROOT),
    "go": ([str(ROOT / "go/google-health-mcp")], ROOT / "go"),
    "typescript": ([str(BUN), "src/index.ts"], ROOT / "ts"),
    "python": ([str(PY), "-m", "google_health_mcp.server"], ROOT / "py"),
    "c": ([str(ROOT / "c/google-health-mcp")], ROOT / "c"),
    "zig": ([str(ROOT / "zig/zig-out/bin/google-health-mcp")], ROOT / "zig"),
    "php": (["php", "main.php"], ROOT / "php"),
}

CASES = [
    ("summary", "summary", {"date": "2026-01-02"}, "summary-2026-01-02.json"),
    ("speed_page_1", "list_data_points", {"data_type": "speed", "page_size": 2, "raw": True}, "speed-page-1.json"),
    ("mindfulness_beta", "list_data_points", {"data_type": "mindfulness-session", "page_size": 5, "raw": True}, "mindfulness-beta.json"),
    ("sleep_get", "get_data_point", {"data_type": "sleep", "data_point_id": "synthetic-sleep-1", "raw": True}, "sleep-get.json"),
    ("profile", "get_profile", {}, "profile.json"),
    ("settings", "get_settings", {}, "settings.json"),
    ("identity", "get_identity", {}, "identity.json"),
    ("irn_profile", "get_irn_profile", {}, "irn-profile.json"),
    ("paired_devices", "list_paired_devices", {}, "paired-devices.json"),
]


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def wait_for_mock(port: int, proc: subprocess.Popen):
    deadline = time.time() + 10
    while time.time() < deadline:
        if proc.poll() is not None:
            raise RuntimeError(f"mock gateway exited with {proc.returncode}")
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=0.5) as response:
                if response.status == 200:
                    return
        except OSError:
            time.sleep(0.05)
    raise RuntimeError("mock gateway did not become ready")


def control_json(port: int, path: str, method="GET", body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(f"http://127.0.0.1:{port}{path}", data=data, method=method, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=3) as response:
        return json.loads(response.read())


def query(proc, req_id, method, params=None, timeout=30):
    req = {"jsonrpc": "2.0", "id": req_id, "method": method, "params": params or {}}
    proc.stdin.write(json.dumps(req) + "\n")
    proc.stdin.flush()
    deadline = time.time() + timeout
    while time.time() < deadline:
        line = proc.stdout.readline()
        if not line:
            raise RuntimeError(f"process exited while waiting for {method}")
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            continue
        if msg.get("id") == req_id:
            return msg
    raise RuntimeError(f"timeout waiting for {method}")


def launch(cmd, cwd, port, writes_enabled=False):
    env = dict(os.environ)
    env.update({
        "GOOGLE_CLIENT_ID": "synthetic-client",
        "GOOGLE_CLIENT_SECRET": "synthetic-secret",
        "GOOGLE_REFRESH_TOKEN": "synthetic-refresh",
        "GOOGLE_HEALTH_API_BASE": f"http://127.0.0.1:{port}",
        "GOOGLE_OAUTH_TOKEN_URL": f"http://127.0.0.1:{port}/token",
    })
    if writes_enabled:
        env["GOOGLE_HEALTH_ENABLE_WRITES"] = "true"
    else:
        env.pop("GOOGLE_HEALTH_ENABLE_WRITES", None)
    proc = subprocess.Popen(cmd, cwd=cwd, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    query(proc, 1, "initialize", {"protocolVersion": "2025-11-25", "capabilities": {}, "clientInfo": {"name": "mock-conformance", "version": "1"}})
    proc.stdin.write(json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized", "params": {}}) + "\n")
    proc.stdin.flush()
    return proc


def payload(msg):
    if msg.get("error"):
        return {"mcp_error": msg["error"]}
    result = msg.get("result") or {}
    content = result.get("content") or []
    text = content[0].get("text", "") if content else ""
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return {"raw": text, "isError": bool(result.get("isError"))}


def call(proc, req_id, name, arguments):
    return payload(query(proc, req_id, "tools/call", {"name": name, "arguments": arguments}))


def canonical(value) -> str:
    return json.dumps(value, indent=2, sort_keys=True, ensure_ascii=False) + "\n"


def load_golden(filename):
    path = GOLDEN_DIR / filename
    if not path.exists():
        return None
    return json.loads(path.read_text())


def write_golden(filename, value):
    (GOLDEN_DIR / filename).write_text(canonical(value))


def brief_diff(expected, actual, limit=5000):
    expected_text = canonical(expected).splitlines()
    actual_text = canonical(actual).splitlines()
    diff = "\n".join(difflib.unified_diff(expected_text, actual_text, fromfile="golden", tofile="actual", lineterm=""))
    return diff[:limit]


def validate_observed_requests(stats, expect_range=False):
    """Validate time semantics, beta routing, and pagination from loopback request evidence."""
    paths = [r.get("path", "") for r in stats.get("apiRequests", [])]
    sleep = [p for p in paths if "/dataTypes/sleep/dataPoints?" in p]
    activity = [p for p in paths if "/dataTypes/activity-level/dataPoints?" in p]
    speed = [p for p in paths if "/dataTypes/speed/dataPoints?" in p]
    mindfulness = [p for p in paths if "/dataTypes/mindfulness-session/dataPoints?" in p]
    rollup_entries = [r for r in stats.get("apiRequests", []) if r.get("method") == "POST" and r.get("path", "").endswith("/dataTypes/steps/dataPoints:dailyRollUp") and r.get("body")]
    return {
        "sleep_civil_end_filter": any("sleep.interval.civil_end_time" in p for p in sleep),
        "activity_utc_physical_bounds": any("activity_level.interval.start_time" in p and "T00%3A00%3A00Z" in p for p in activity),
        "speed_beta_routing": bool(speed) and all(p.startswith("/v4beta/") for p in speed),
        "mindfulness_beta_routing": bool(mindfulness) and all(p.startswith("/v4beta/") for p in mindfulness),
        "speed_pagination_token": any("pageToken=2" in p for p in speed),
        "stable_v4_routing": any(p.startswith("/v4/users/me/dataTypes/steps/") for p in paths),
        "daily_range_request_body": (not expect_range) or any(
            (r.get("body") or {}).get("range", {}).get("start", {}).get("date") == {"year": 2025, "month": 12, "day": 31}
            and (r.get("body") or {}).get("range", {}).get("end", {}).get("date") == {"year": 2026, "month": 1, "day": 2}
            and (r.get("body") or {}).get("windowSizeDays") == 1
            for r in rollup_entries
        ),
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--update-golden", action="store_true", help="regenerate golden JSON from the Rust reference implementation")
    parser.add_argument("--implementation", choices=sorted(IMPLS), help="run only one implementation")
    args = parser.parse_args()

    port = free_port()
    mock = subprocess.Popen(
        [sys.executable, str(ROOT / "scripts/mock-google-health.py"), str(port), "127.0.0.1"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    failures = []
    results = {}
    try:
        wait_for_mock(port, mock)
        names = [args.implementation] if args.implementation else list(IMPLS)
        for name in names:
            cmd, cwd = IMPLS[name]
            control_json(port, "/__mock/reset", "POST", {})
            proc = launch(cmd, cwd, port)
            implementation_result = {"discovery_count": None, "cases": {}, "write_gate": None, "write_safety": {}, "query_checks": {}}
            try:
                discovery = call(proc, 2, "list_data_types", {})
                implementation_result["discovery_count"] = discovery.get("count") or discovery.get("total")
                for index, (case, tool, arguments, golden_name) in enumerate(CASES, start=10):
                    value = call(proc, index, tool, arguments)
                    if case == "speed_page_1":
                        token = value.get("nextPageToken")
                        page2 = call(proc, 90, "list_data_points", {"data_type": "speed", "page_size": 2, "page_token": token, "raw": True}) if token else {"missing_nextPageToken": True}
                        implementation_result["cases"]["speed_page_2"] = page2
                    implementation_result["cases"][case] = value
                if name in {"rust", "go", "typescript", "python"}:
                    implementation_result["cases"]["steps_daily_range"] = call(proc, 91, "daily_rollup_data_points", {"data_type": "steps", "start_date": "2025-12-31", "end_date": "2026-01-02", "window_size_days": 1, "raw": True})
                rejection = call(proc, 95, "add_weight_sample", {"weight_kg": 70, "timestamp": "2026-01-01T08:00:00Z"})
                implementation_result["write_gate"] = rejection
                implementation_result["query_checks"] = validate_observed_requests(control_json(port, "/__mock/stats"), expect_range=name in {"rust", "go", "typescript", "python"})
            except Exception as exc:  # noqa: BLE001 - failure belongs in the machine-readable report
                failures.append({"implementation": name, "case": "process", "error": repr(exc)})
            finally:
                proc.kill()
                proc.wait()

            # A separate process is required because write enablement is process-level
            # configuration. The dry run must not reach the mock; the confirmed write may
            # reach only the memory-only synthetic endpoint.
            write_proc = launch(cmd, cwd, port, writes_enabled=True)
            try:
                control_json(port, "/__mock/reset", "POST", {})
                dry = call(write_proc, 20, "add_weight_sample", {"weight_kg": 70, "timestamp": "2026-01-01T08:00:00Z", "dry_run": True})
                after_dry = control_json(port, "/__mock/stats")["createdCount"]
                real = call(write_proc, 21, "add_weight_sample", {"weight_kg": 70, "timestamp": "2026-01-01T08:00:00Z", "confirm_write": True})
                after_real = control_json(port, "/__mock/stats")["createdCount"]
                implementation_result["write_safety"] = {
                    "dry_run_no_upstream_write": after_dry == 0 and "error" not in json.dumps(dry).lower(),
                    "confirmed_write_reaches_only_mock": after_real == 1 and "error" not in json.dumps(real).lower(),
                }
            except Exception as exc:  # noqa: BLE001
                failures.append({"implementation": name, "case": "write_safety", "error": repr(exc)})
            finally:
                write_proc.kill()
                write_proc.wait()
            results[name] = implementation_result

        if args.update_golden:
            rust = results.get("rust")
            if not rust:
                raise RuntimeError("--update-golden requires the Rust implementation")
            for case, _tool, _arguments, golden_name in CASES:
                write_golden(golden_name, rust["cases"][case])
            write_golden("speed-page-2.json", rust["cases"]["speed_page_2"])
            write_golden("steps-daily-range.json", rust["cases"]["steps_daily_range"])

        for name, implementation_result in results.items():
            count = implementation_result.get("discovery_count")
            if count != 50:
                failures.append({"implementation": name, "case": "discovery", "error": f"expected 50 data types, got {count!r}"})
            write_text = json.dumps(implementation_result.get("write_gate") or {})
            if "GOOGLE_HEALTH_ENABLE_WRITES" not in write_text:
                failures.append({"implementation": name, "case": "write_gate", "error": write_text[:500]})
            for check, passed in (implementation_result.get("write_safety") or {}).items():
                if not passed:
                    failures.append({"implementation": name, "case": f"write_safety/{check}", "error": "synthetic write-safety contract failed"})
            for check, passed in (implementation_result.get("query_checks") or {}).items():
                if not passed:
                    failures.append({"implementation": name, "case": f"request_semantics/{check}", "error": "loopback request evidence did not match the documented contract"})
            for case, _tool, _arguments, golden_name in CASES:
                expected = load_golden(golden_name)
                actual = implementation_result["cases"].get(case)
                if expected is None:
                    failures.append({"implementation": name, "case": case, "error": f"missing golden {golden_name}"})
                elif actual != expected:
                    failures.append({"implementation": name, "case": case, "error": brief_diff(expected, actual)})
            expected_page2 = load_golden("speed-page-2.json")
            actual_page2 = implementation_result["cases"].get("speed_page_2")
            if expected_page2 is not None and actual_page2 != expected_page2:
                failures.append({"implementation": name, "case": "speed_page_2", "error": brief_diff(expected_page2, actual_page2)})
            if name in {"rust", "go", "typescript", "python"}:
                expected_range = load_golden("steps-daily-range.json")
                actual_range = implementation_result["cases"].get("steps_daily_range")
                if expected_range is not None and actual_range != expected_range:
                    failures.append({"implementation": name, "case": "steps_daily_range", "error": brief_diff(expected_range, actual_range)})

        # Cross-implementation equality is explicit even though goldens already imply it:
        # this catches accidentally stale or implementation-specific golden regeneration.
        for case, _tool, _arguments, _golden_name in CASES + [("speed_page_2", "", "", ""), ("steps_daily_range", "", "", "")]:
            values = {name: canonical(result["cases"].get(case)) for name, result in results.items() if case in result["cases"]}
            if len(set(values.values())) > 1:
                failures.append({"implementation": "cross-language", "case": case, "error": "implementations produced different canonical JSON", "implementations": sorted(values)})

        report = {
            "schema": "google-health-mock-conformance/v1",
            "mock": "scripts/mock-google-health.py + demo/synthetic-fixtures.json; loopback only, no Google endpoint contacted",
            "implementations": sorted(results),
            "cases": [case for case, *_ in CASES] + ["speed_page_2", "steps_daily_range", "discovery", "write_gate", "request_semantics", "write_safety"],
            "passed": not failures,
            "failure_count": len(failures),
            "failures": failures,
        }
        REPORT_PATH.write_text(canonical(report))
        print(f"mock conformance: {'PASS' if not failures else 'FAIL'}; implementations={len(results)} cases={len(report['cases'])} failures={len(failures)}")
        if failures:
            for failure in failures[:10]:
                print(f"- {failure['implementation']} / {failure['case']}: {failure['error'].splitlines()[0] if failure.get('error') else 'mismatch'}")
            return 1
        return 0
    finally:
        mock.kill()
        mock.wait()


if __name__ == "__main__":
    raise SystemExit(main())
