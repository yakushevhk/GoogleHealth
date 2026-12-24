# Reproducible Local Benchmarks

**Measured:** 2026-12-24 on the audit VM (`Linux devin-box`, x86_64, 8 vCPU, Intel Xeon processor).  
**Baseline commit before the working tree:** `21a1aca`; measurements were run on the release-hardening working tree.
**Command:** `python3 scripts/benchmark-stdio.py 50`

## Method and limits

Each server is started once with synthetic placeholder OAuth values. The benchmark starts all servers, sends MCP `initialize` plus one warmup `tools/list` to each, then 50 `tools/list` JSON-RPC calls over warm stdio processes. Implementations rotate order each round, so every implementation is measured across the same time window rather than in one potentially noisy sequential block. No Google request is made. This measures local protocol serialization and process handling only; it is **not** a measurement of real Google Health API latency, OAuth latency, dashboard rendering, or end-user-perceived upstream performance.

Because all implementations execute the same static request under the same local conditions, the numbers are useful for spotting protocol overhead regressions. They are not a cross-language quality ranking: partial C/Zig/PHP implementations serialize 15 tools, while full Rust/Go/TypeScript/Python implementations serialize 35 larger canonical tool schemas.

## Results

| Implementation | Mean ms | p50 ms | p95 ms | Min ms | Max ms |
|---|---:|---:|---:|---:|---:|
| rust | 1.458 | 0.759 | 3.955 | 0.568 | 10.719 |
| go | 1.299 | 1.040 | 1.966 | 0.705 | 7.697 |
| typescript | 0.968 | 0.657 | 1.794 | 0.439 | 8.981 |
| python | 2.810 | 2.154 | 4.226 | 1.800 | 14.022 |
| c | 0.598 | 0.209 | 2.095 | 0.170 | 8.666 |
| zig | 0.421 | 0.374 | 0.695 | 0.297 | 0.901 |
| php | 0.280 | 0.188 | 0.388 | 0.144 | 2.393 |

Raw output for this run is checked in as `benchmark-latest.json` and was produced by `scripts/benchmark-stdio.py`; rerun the command to reproduce or compare a future revision.
