# Release validation evidence

Last validated locally: 2026-12-24 on the post-`21a1aca` release-hardening working tree. All data and credentials in these checks are synthetic. Live Google upstream remains unverified because this environment intentionally has no real OAuth credentials or personal health data.

## Validation matrix

| Area | Command/evidence | Result |
|---|---|---|
| Seven-language behavior | `python3 scripts/check-mock-conformance.py`; `docs/mock-conformance-report.json` | PASS — 7 implementations, 0 failures |
| Golden round trips | `demo/golden/*.json` | PASS — canonical JSON identical for applicable implementations |
| Stable/beta routing | loopback request evidence in mock conformance | PASS — stable `/v4`, beta `/v4beta` |
| Pagination | synthetic beta `speed` pages 1→2 | PASS — `nextPageToken` round trip across all 7 |
| Flexible date range | explicit cross-month `dailyRollUp` in full implementations | PASS — structured start/end dates and `windowSizeDays` observed |
| Sleep/timezone edge | loopback filter evidence | PASS — sleep uses civil end-time date bounds; physical activity intervals use UTC bounds |
| Retry/backoff | `python3 scripts/check-reliability.py`; `docs/reliability-report.json` | PASS — injected 429 + `Retry-After` succeeds in all 7 with bounded jittered backoff |
| OAuth recovery | same reliability report | PASS — injected 401 refreshes token and retries; invalid refresh and invalid/insufficient scope remain failures |
| Shutdown during backoff | same reliability report | PASS — all processes exit promptly while a long retry is pending |
| Write safety | mock conformance | PASS — writes reject without process opt-in; dry-run makes no upstream request; confirmed opt-in reaches only the memory-only synthetic mock |
| HTTP transport | `python3 scripts/smoke-http.py` | PASS — missing/wrong bearer rejected, evil Host rejected with 421, authenticated initialize accepted, no cookies set |
| Packaging | `python3 scripts/check-packaging.py`; `docs/packaging-report.json` | PASS — npm tarball clean-install smoke, Python wheel+sdist clean-venv install/import, Rust/Go release artifacts |
| Docker demo | `docker compose -f docker-compose.demo.yml up --build -d` | PASS — mock healthy, authenticated MCP initialize and `summary` succeed, dashboard API/home return 200 |
| Dashboard responsive/accessibility smoke | `AUDIT_EXTRA=1 node scripts/capture-dashboard-screenshots.mjs` | PASS — 320/390/768/1440 captures, no horizontal overflow, CLS ≤0.1, no unlabeled visible controls or positive tabindex |
| Local benchmark | `python3 scripts/benchmark-stdio.py 50`; `docs/benchmarks.md` | PASS — reproducible equal-condition synthetic stdio measurement recorded |
| Dependency scans | npm audit, Bun audit, pip-audit, govulncheck, cargo audit | PASS with one documented upstream `chrono` unmaintained warning and no fixed upgrade |
| Secret scan | definitive token/private-key patterns over working tree and git history | PASS — 0 definitive hits; heuristic scanner hits manually reviewed as placeholders/test constants |

## Docker Compose demo proof

The isolated compose stack builds three local services:

1. `mock-google-health` — loopback synthetic Google-shaped gateway.
2. `health-mcp` — authenticated Rust MCP HTTP transport.
3. `dashboard` — Astro dashboard backed by the same mock.

Observed local checks:

- `GET http://127.0.0.1:3000/health` → 200
- `POST /mcp` without bearer → 401
- `POST /mcp` with wrong bearer → 401
- authenticated initialize → 200 with MCP session
- authenticated `summary` for `2026-01-02` → 200 and synthetic fixture content
- `GET http://127.0.0.1:4321/api/healthz` → `{"status":"ok"}`
- `GET http://127.0.0.1:4321/api/summary?date=2026-01-02` → 35 summary keys, synthetic steps/sleep
- dashboard `/` → 200

## Dashboard captures

Safe synthetic screenshots are in `docs/assets/`:

- README captures: `dashboard-overview-desktop.png`, `dashboard-overview-mobile.png`, `dashboard-trends-desktop.png`, `dashboard-zones-desktop.png`, `dashboard-inspector-desktop.png`
- responsive audit captures: `audit-overview-320.png`, `audit-overview-768.png`, `audit-trends-mobile.png`, `audit-trends-768.png`, `audit-zones-mobile.png`, `audit-zones-768.png`, `audit-inspector-mobile.png`, `audit-inspector-768.png`

The capture harness uses deterministic fictional API fixtures, real production HTML/CSS/JS, browser console/network/runtime assertions, horizontal-overflow detection, CLS measurement, and basic accessible-name/tabindex checks. It does not use patient data.

## Security notes

- MCP HTTP mode requires `MCP_API_KEY`; missing/wrong bearer is rejected. The bearer key is static operator configuration rather than an expiring cookie/session credential, so “expired HTTP auth” is validated as upstream OAuth expiry/refresh plus rejection of invalid MCP bearer keys; there is no cookie expiration semantics to test.
- Loopback Host validation rejects a non-loopback Host with 421.
- HTTP MCP responses do not set cookies. The dashboard has no login/session cookie; cross-site browser mutations are guarded through Fetch Metadata/Origin checks.
- OAuth helper defaults to read-only scopes; write scopes require explicit operator intent.
- `.env.example` contains empty secret values only. Demo credentials are clearly fictional.
- Production Google endpoints remain the default. `GOOGLE_HEALTH_API_BASE` and `GOOGLE_OAUTH_TOKEN_URL` are operator-controlled local-contract-test overrides, not client input.

## Limitations

- Live Google upstream is not verified; no real OAuth credentials or personal data are used or requested.
- MCP SDK-native per-request cancellation propagation is not overclaimed. The verified cancellation boundary is prompt process shutdown during a long backoff plus client timeouts.
- The synthetic mock covers representative contract behavior, not every upstream error variant or every realistic payload for all 50 types.
- C/Zig/PHP remain intentional 15-core-tool partial implementations, even though their supported behavior participates in golden/reliability conformance.
- `cargo audit` reports `chrono` as unmaintained with no fixed upgrade available; no vulnerability is reported by the scan.
