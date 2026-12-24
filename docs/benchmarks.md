# Reproducible Local Benchmarks

**Measured:** 2026-12-24 on the audit VM (`Linux devin-box`, x86_64, 8 vCPU, Intel Xeon processor).  
**Baseline commit before the working tree:** `dc8d5ee`; measurements were run on the post-remediation working tree.  
**Command:** `python3 scripts/benchmark-stdio.py 50`

## Method and limits

Each server is started once with synthetic placeholder OAuth values. The benchmark starts all servers, sends MCP `initialize` plus one warmup `tools/list` to each, then 50 `tools/list` JSON-RPC calls over warm stdio processes. Implementations rotate order each round, so every implementation is measured across the same time window rather than in one potentially noisy sequential block. No Google request is made. This measures local protocol serialization and process handling only; it is **not** a measurement of real Google Health API latency, OAuth latency, dashboard rendering, or end-user-perceived upstream performance.

Because all implementations execute the same static request under the same local conditions, the numbers are useful for spotting protocol overhead regressions. They are not a cross-language quality ranking: partial C/Zig/PHP implementations serialize 15 tools, while full Rust/Go/TypeScript/Python implementations serialize 35 larger canonical tool schemas.

## Results

| Implementation | Mean ms | p50 ms | p95 ms | Min ms | Max ms |
|---|---:|---:|---:|---:|---:|
| rust | 0.987 | 0.725 | 1.389 | 0.587 | 8.355 |
| go | 1.037 | 0.899 | 1.809 | 0.638 | 3.603 |
| typescript | 0.791 | 0.604 | 1.553 | 0.391 | 4.008 |
| python | 2.799 | 2.075 | 4.713 | 1.825 | 12.482 |
| c | 0.307 | 0.224 | 0.615 | 0.182 | 1.259 |
| zig | 0.261 | 0.225 | 0.481 | 0.182 | 0.624 |
| php | 0.224 | 0.188 | 0.492 | 0.142 | 0.570 |

Raw output for this run was produced by `scripts/benchmark-stdio.py`; rerun the command to reproduce or compare a future revision.
