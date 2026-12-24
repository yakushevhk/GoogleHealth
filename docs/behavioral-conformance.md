# Synthetic Behavioral Conformance

**Measured:** 2026-12-24  
**Command:** `python3 scripts/check-behavioral-parity.py`  
**Upstream:** not contacted; synthetic dry-run/error paths only

The conformance harness launches the Rust, Go, TypeScript, and Python servers over stdio with placeholder OAuth values. It verifies representative behavior that must not depend on a live Google account:

| Check | Rust | Go | TypeScript | Python |
|---|:---:|:---:|:---:|:---:|
| Hydration dry-run body identical | pass | pass | pass | pass |
| Nutrition dry-run body identical | pass | pass | pass | pass |
| Exercise dry-run body identical | pass | pass | pass | pass |
| Writes rejected by default without process opt-in | pass | pass | pass | pass |
| 14-day heart-rate rollup boundary rejected | pass | pass | pass | pass |
| Short data-source-family rejected | pass | pass | pass | pass |
| Documented data-source-family list exclusion rejected | pass | pass | pass | pass |

For the C/Zig/PHP core subsets, the same harness verifies that their implemented `add_weight_sample` helper rejects writes by default while preserving `dry_run` previews: all three pass.

The exact compared payloads use fixed synthetic timestamps and fictional food/hydration values. This is intentionally narrower than live upstream verification: it proves local validation and cross-language construction parity, not Google's production acceptance of those requests. The script is run in CI after the metadata parity check.
