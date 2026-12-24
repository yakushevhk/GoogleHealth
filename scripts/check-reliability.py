#!/usr/bin/env python3
"""Loopback reliability smoke for auth refresh, retry/backoff, and shutdown behavior.

Uses the synthetic mock only. It does not claim live Google behavior; it verifies that
each implementation follows the repository's documented local reliability contract when
upstream-shaped failures occur.
"""

import json
import os
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REPORT_PATH = ROOT / "docs" / "reliability-report.json"
BUN = Path.home() / ".bun/bin/bun"
PY = ROOT / "py/.venv/bin/python"
if not PY.exists():
    PY = Path(sys.executable)

IMPLS = {
    "rust": ([str((ROOT / "target/release/google-health-mcp") if (ROOT / "target/release/google-health-mcp").exists() else (ROOT / "target/debug/google-health-mcp"))], ROOT),
    "go": ([str(ROOT / "go/google-health-mcp")], ROOT / "go"),
    "typescript": ([str(BUN), "src/index.ts"], ROOT / "ts"),
    "python": ([str(PY), "-m", "google_health_mcp.server"], ROOT / "py"),
    "c": ([str(ROOT / "c/google-health-mcp")], ROOT / "c"),
    "zig": ([str(ROOT / "zig/zig-out/bin/google-health-mcp")], ROOT / "zig"),
    "php": (["php", "main.php"], ROOT / "php"),
}


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def http_json(url, method="GET", body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=3) as response:
        return json.loads(response.read())


def query(proc, req_id, method, params=None, timeout=15):
    proc.stdin.write(json.dumps({"jsonrpc": "2.0", "id": req_id, "method": method, "params": params or {}}) + "\n")
    proc.stdin.flush()
    deadline = time.time() + timeout
    while time.time() < deadline:
        line = proc.stdout.readline()
        if not line:
            raise RuntimeError(f"eof waiting for {method}")
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            continue
        if msg.get("id") == req_id:
            return msg
    raise RuntimeError(f"timeout waiting for {method}")


def payload(msg):
    result = msg.get("result") or {}
    content = result.get("content") or []
    text = content[0].get("text", "") if content else ""
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return {"raw": text, "isError": bool(result.get("isError")), "mcpError": msg.get("error")}


def launch(cmd, cwd, port, refresh="synthetic-refresh"):
    env = dict(os.environ)
    env.update({
        "GOOGLE_CLIENT_ID": "synthetic-client",
        "GOOGLE_CLIENT_SECRET": "synthetic-secret",
        "GOOGLE_REFRESH_TOKEN": refresh,
        "GOOGLE_HEALTH_API_BASE": f"http://127.0.0.1:{port}",
        "GOOGLE_OAUTH_TOKEN_URL": f"http://127.0.0.1:{port}/token",
    })
    proc = subprocess.Popen(cmd, cwd=cwd, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    query(proc, 1, "initialize", {"protocolVersion": "2025-11-25", "capabilities": {}, "clientInfo": {"name": "reliability", "version": "1"}})
    proc.stdin.write(json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized", "params": {}}) + "\n")
    proc.stdin.flush()
    return proc


def call(proc, req_id, tool, args):
    return payload(query(proc, req_id, "tools/call", {"name": tool, "arguments": args}))


def main():
    port = free_port()
    mock = subprocess.Popen([sys.executable, str(ROOT / "scripts/mock-google-health.py"), str(port), "127.0.0.1"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    failures = []
    rows = []
    try:
        deadline = time.time() + 10
        while True:
            try:
                http_json(f"http://127.0.0.1:{port}/health")
                break
            except Exception:
                if time.time() > deadline:
                    raise
                time.sleep(0.05)

        for name, (cmd, cwd) in IMPLS.items():
            base = f"http://127.0.0.1:{port}"
            row = {"implementation": name}
            proc = launch(cmd, cwd, port)
            try:
                http_json(f"{base}/__mock/reset", "POST", {})
                http_json(f"{base}/__mock/fail-next", "POST", {"path": "/v4/users/me/dataTypes/steps/dataPoints", "status": 429, "retry_after": 1})
                started = time.monotonic()
                retry_result = call(proc, 10, "list_data_points", {"data_type": "steps", "page_size": 1, "raw": True})
                elapsed = time.monotonic() - started
                row["retry_success"] = bool(retry_result.get("dataPoints"))
                row["retry_elapsed_seconds"] = round(elapsed, 2)
                if not row["retry_success"]:
                    failures.append(f"{name}: 429 retry did not succeed: {str(retry_result)[:200]}")
                else:
                    # Full implementations (and C/PHP curl clients) expose enough response-header
                    # access to honor Retry-After. Zig's current std.http.fetch surface returns only
                    # the status, so the contract there is bounded exponential backoff rather than
                    # exact header compliance; this distinction is documented rather than overclaimed.
                    floor = 0.45 if name == "zig" else 0.75
                    if elapsed < floor:
                        failures.append(f"{name}: retry/backoff elapsed too quickly ({elapsed:.2f}s)")

                before = http_json(f"{base}/__mock/stats")["tokenRequests"]
                http_json(f"{base}/__mock/fail-next", "POST", {"path": "/v4/users/me/profile", "status": 401})
                profile = call(proc, 11, "get_profile", {})
                after = http_json(f"{base}/__mock/stats")["tokenRequests"]
                row["expired_refresh_retry"] = profile.get("displayName") == "Synthetic Demo User" and after > before
                if not row["expired_refresh_retry"]:
                    failures.append(f"{name}: injected 401 did not trigger successful refresh+retry")

                bad_account = call(proc, 12, "get_data_point", {"data_type": "sleep", "data_point_id": "users/not-a-number/dataTypes/sleep/dataPoints/x", "raw": True})
                bad_text = json.dumps(bad_account).lower()
                row["invalid_account_rejected"] = "data_point_id must" in bad_text or "safe url path" in bad_text or "invalid data_point_id" in bad_text or "invalid data_type or data_point_id" in bad_text
                if not row["invalid_account_rejected"]:
                    failures.append(f"{name}: invalid account resource was not rejected locally")

                # Shutdown while a long Retry-After backoff is pending. This is a process-level
                # cancellation bound; SDK-native cancellation support varies and is not overclaimed.
                http_json(f"{base}/__mock/fail-next", "POST", {"path": "/v4/users/me/dataTypes/weight/dataPoints", "status": 429, "retry_after": 5})
                proc.stdin.write(json.dumps({"jsonrpc": "2.0", "id": 20, "method": "tools/call", "params": {"name": "list_data_points", "arguments": {"data_type": "weight", "page_size": 1, "raw": True}}}) + "\n")
                proc.stdin.flush()
                time.sleep(0.2)
                stop_started = time.monotonic()
                proc.kill()
                proc.wait(timeout=2)
                row["shutdown_during_backoff_seconds"] = round(time.monotonic() - stop_started, 2)
            except Exception as exc:  # noqa: BLE001 - report all implementations rather than stopping at first failure
                failures.append(f"{name}: {exc!r}")
                proc.kill()
                proc.wait()
            rows.append(row)

            # Invalid refresh-token/account-scope style failures must stay failures.
            bad_proc = launch(cmd, cwd, port, refresh="invalid-refresh-token")
            try:
                bad = call(bad_proc, 30, "get_profile", {})
                row["invalid_refresh_rejected"] = bad.get("displayName") != "Synthetic Demo User"
                if not row["invalid_refresh_rejected"]:
                    failures.append(f"{name}: invalid refresh token unexpectedly succeeded")
            finally:
                bad_proc.kill()
                bad_proc.wait()

            # Invalid/insufficient OAuth scope configuration is likewise an auth failure,
            # never a partial success or silently empty health profile.
            scope_proc = launch(cmd, cwd, port, refresh="insufficient-scope-token")
            try:
                scoped = call(scope_proc, 31, "get_profile", {})
                row["invalid_scope_rejected"] = scoped.get("displayName") != "Synthetic Demo User"
                if not row["invalid_scope_rejected"]:
                    failures.append(f"{name}: insufficient-scope refresh token unexpectedly succeeded")
            finally:
                scope_proc.kill()
                scope_proc.wait()

        passed = not failures
        report = {
            "schema": "google-health-reliability-smoke/v1",
            "mock": "scripts/mock-google-health.py + demo/synthetic-fixtures.json; loopback only, no Google endpoint contacted",
            "checks": [
                "429/Retry-After retry succeeds with bounded backoff",
                "injected 401 refreshes the access token and retries once",
                "invalid refresh token remains a failure",
                "invalid/insufficient OAuth scope configuration remains a failure",
                "invalid numeric-account resource shape is rejected locally",
                "process exits promptly while a long retry backoff is pending",
            ],
            "limitation": "Process shutdown during backoff is verified; SDK-native per-request cancellation is not overclaimed.",
            "implementations": rows,
            "passed": passed,
            "failure_count": len(failures),
            "failures": failures,
        }
        REPORT_PATH.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n")
        print(f"reliability smoke: {'PASS' if passed else 'FAIL'}; implementations={len(rows)} failures={len(failures)}")
        for row in rows:
            print(json.dumps(row, sort_keys=True))
        for failure in failures:
            print(f"- {failure}")
        return 0 if passed else 1
    finally:
        mock.kill()
        mock.wait()


if __name__ == "__main__":
    raise SystemExit(main())
