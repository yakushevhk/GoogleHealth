#!/usr/bin/env python3
"""Reproducible local MCP stdio benchmark for static tools/list handling.

This benchmark intentionally uses synthetic OAuth placeholder credentials and never
contacts Google. It measures same-process JSON-RPC request/response latency after
one warmup call, so startup, compiler, and upstream network time are excluded.
Results are machine-local and are not a claim about real Google API latency.
"""

import json
import os
import statistics
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BUN = Path.home() / ".bun/bin/bun"
PY = ROOT / "py/.venv/bin/python"
GO = os.environ.get("GO_BIN", "/usr/local/go/bin/go")

IMPLEMENTATIONS = {
    "rust": ([str(ROOT / "target/release/google-health-mcp")], ROOT),
    "go": ([str(ROOT / "go/google-health-mcp")], ROOT / "go"),
    "typescript": ([str(BUN), "src/index.ts"], ROOT / "ts"),
    "python": ([str(PY), "-m", "google_health_mcp.server"], ROOT / "py"),
    "c": ([str(ROOT / "c/google-health-mcp")], ROOT / "c"),
    "zig": ([str(ROOT / "zig/zig-out/bin/google-health-mcp")], ROOT / "zig"),
    "php": (["php", "main.php"], ROOT / "php"),
}


def rpc(proc, req_id, method, params=None):
    req = {"jsonrpc": "2.0", "id": req_id, "method": method, "params": params or {}}
    proc.stdin.write(json.dumps(req) + "\n")
    proc.stdin.flush()
    while True:
        line = proc.stdout.readline()
        if not line:
            raise RuntimeError("server exited without a response")
        msg = json.loads(line)
        if msg.get("id") == req_id:
            return msg


def start_server(name):
    cmd, cwd = IMPLEMENTATIONS[name]
    env = {
        **os.environ,
        "GOOGLE_CLIENT_ID": "benchmark-synthetic",
        "GOOGLE_CLIENT_SECRET": "benchmark-synthetic",
        "GOOGLE_REFRESH_TOKEN": "benchmark-synthetic",
    }
    proc = subprocess.Popen(
        cmd,
        cwd=cwd,
        env=env,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        text=True,
    )
    rpc(proc, 1, "initialize", {
        "protocolVersion": "2025-11-25",
        "capabilities": {},
        "clientInfo": {"name": "stdio-benchmark", "version": "1.0"},
    })
    proc.stdin.write(json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized", "params": {}}) + "\n")
    proc.stdin.flush()
    rpc(proc, 2, "tools/list")  # warm up lazy registries/allocators
    return proc


def percentile(ordered, q):
    return ordered[min(len(ordered) - 1, int((len(ordered) - 1) * q))]


def measure_round_robin(names, iterations):
    """Measure all implementations in rotating order across the same time window.

    Sequential per-language blocks can accidentally attribute unrelated machine
    noise to whichever implementation happens to run during that block. Rotating
    the order every round keeps the comparison conditions materially closer.
    """
    processes = {}
    samples = {name: [] for name in names}
    try:
        for name in names:
            processes[name] = start_server(name)
        request_id = 100
        for round_index in range(iterations):
            offset = round_index % len(names)
            ordered_names = names[offset:] + names[:offset]
            for name in ordered_names:
                request_id += 1
                start = time.perf_counter_ns()
                msg = rpc(processes[name], request_id, "tools/list")
                elapsed_ms = (time.perf_counter_ns() - start) / 1_000_000
                if "result" not in msg or not msg["result"].get("tools"):
                    raise RuntimeError("tools/list did not return tools")
                samples[name].append(elapsed_ms)
    finally:
        for proc in processes.values():
            proc.kill()
        for proc in processes.values():
            proc.wait()

    results = []
    for name in names:
        values = samples[name]
        ordered = sorted(values)
        results.append({
            "implementation": name,
            "iterations": iterations,
            "mean_ms": round(statistics.fmean(values), 3),
            "p50_ms": round(percentile(ordered, 0.50), 3),
            "p95_ms": round(percentile(ordered, 0.95), 3),
            "min_ms": round(min(values), 3),
            "max_ms": round(max(values), 3),
        })
    return results


def main():
    iterations = int(sys.argv[1]) if len(sys.argv) > 1 else 50
    names = sys.argv[2:] or list(IMPLEMENTATIONS)
    for name in names:
        if name not in IMPLEMENTATIONS:
            raise SystemExit(f"unknown implementation: {name}")
        if not Path(IMPLEMENTATIONS[name][0][0]).exists() and IMPLEMENTATIONS[name][0][0].startswith(str(ROOT)):
            raise SystemExit(f"binary missing for {name}: build it before benchmarking")
    results = measure_round_robin(names, iterations)
    print(json.dumps({
        "benchmark": "local stdio tools/list round-trip, warm processes, rotating round-robin order, synthetic credentials, no upstream network",
        "iterations": iterations,
        "results": results,
    }, indent=2))


if __name__ == "__main__":
    main()
