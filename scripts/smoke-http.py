#!/usr/bin/env python3
"""HTTP transport security smoke test for the four full implementations.

Uses synthetic OAuth placeholders only. It verifies liveness, loopback Host validation,
bearer-key enforcement, and one authenticated Streamable HTTP MCP request without contacting Google.
"""

import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BUN = Path.home() / ".bun/bin/bun"
PY = ROOT / "py/.venv/bin/python"
if not PY.exists():
    PY = Path(sys.executable)

RUST_BIN = ROOT / "target/release/google-health-mcp"
if not RUST_BIN.exists():
    RUST_BIN = ROOT / "target/debug/google-health-mcp"

IMPLS = {
    "rust": ([str(RUST_BIN), "--http"], ROOT),
    "go": ([str(ROOT / "go/google-health-mcp"), "--http"], ROOT / "go"),
    "typescript": ([str(BUN), "src/index.ts", "--http"], ROOT / "ts"),
    "python": ([str(PY), "-m", "google_health_mcp.server", "--http"], ROOT / "py"),
}


def request(url, method="GET", body=None, headers=None, with_headers=False):
    req = urllib.request.Request(url, data=body, method=method, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=5) as response:
            result = (response.status, response.read().decode(errors="replace"))
            return (*result, dict(response.headers)) if with_headers else result
    except urllib.error.HTTPError as e:
        result = (e.code, e.read().decode(errors="replace"))
        return (*result, dict(e.headers)) if with_headers else result
    except urllib.error.URLError:
        return (0, "", {}) if with_headers else (0, "")


def check(name, port):
    base = f"http://127.0.0.1:{port}"
    results = []
    health_status, _health_body, health_headers = request(f"{base}/health", with_headers=True)
    results.append(("health", health_status == 200))
    results.append(("health sets no cookies", not any(k.lower() == "set-cookie" for k in health_headers)))
    results.append(("evil host rejected", request(base + "/health", headers={"Host": "evil.example"})[0] == 421))
    payload = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-11-25", "capabilities": {}, "clientInfo": {"name": "smoke", "version": "1"}}}).encode()
    results.append(("missing bearer rejected", request(f"{base}/mcp", "POST", payload, {"Content-Type": "application/json"})[0] == 401))
    results.append(("wrong bearer rejected", request(f"{base}/mcp", "POST", payload, {"Content-Type": "application/json", "Authorization": "Bearer wrong"})[0] == 401))
    status, body = request(f"{base}/mcp", "POST", payload, {
        "Content-Type": "application/json",
        "Accept": "application/json, text/event-stream",
        "Authorization": "Bearer smoke-secret",
    })
    results.append(("authenticated initialize accepted", status in {200, 202} and "error" not in body[:1000].lower()))
    _st, _body, auth_headers = request(f"{base}/mcp", "POST", payload, {
        "Content-Type": "application/json",
        "Accept": "application/json, text/event-stream",
        "Authorization": "Bearer smoke-secret",
    }, with_headers=True)
    results.append(("authenticated MCP response sets no cookies", not any(k.lower() == "set-cookie" for k in auth_headers)))
    return results


def main():
    failures = []
    for offset, (name, (cmd, cwd)) in enumerate(IMPLS.items()):
        port = 3910 + offset
        env = {
            **os.environ,
            "GOOGLE_CLIENT_ID": "http-smoke-synthetic",
            "GOOGLE_CLIENT_SECRET": "http-smoke-synthetic",
            "GOOGLE_REFRESH_TOKEN": "http-smoke-synthetic",
            "MCP_API_KEY": "smoke-secret",
            "PORT": str(port),
            "HOST": "127.0.0.1",
        }
        proc = subprocess.Popen(cmd, cwd=cwd, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            ready = False
            for _ in range(80):
                if proc.poll() is not None:
                    break
                if request(f"http://127.0.0.1:{port}/health")[0] == 200:
                    ready = True
                    break
                time.sleep(0.1)
            if not ready:
                failures.append((name, "server did not become healthy"))
                continue
            for label, ok in check(name, port):
                print(f"{name}: {label}: {'pass' if ok else 'FAIL'}")
                if not ok:
                    failures.append((name, label))
        finally:
            proc.kill()
            proc.wait()
    if failures:
        print("HTTP smoke failed:", failures, file=sys.stderr)
        return 1
    print("HTTP transport smoke passed for rust/go/typescript/python")
    return 0


if __name__ == "__main__":
    sys.exit(main())
