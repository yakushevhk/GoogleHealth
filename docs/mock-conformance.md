# Isolated mock conformance and release smoke evidence

Last validated locally: 2026-12-24 against the working tree after `21a1aca`. Live Google upstream remains intentionally unverified because no real OAuth credentials or personal health data are used in this repository's validation.

## What the mock is — and is not

`scripts/mock-google-health.py` is a loopback-only synthetic gateway backed by `demo/synthetic-fixtures.json`. It implements the repository smoke surface: OAuth refresh-token exchange, static profile resources, list/get, stable and beta routes, pagination, rollup endpoints, memory-only synthetic writes, and test-only failure injection.

It is **not** a production Google emulator and must not be used as upstream for real deployments. Production defaults remain:

- API root: `https://health.googleapis.com`
- OAuth token endpoint: `https://oauth2.googleapis.com/token`

The optional `GOOGLE_HEALTH_API_BASE` and `GOOGLE_OAUTH_TOKEN_URL` overrides exist so operators and CI can prove request behavior without DNS interception, credential use, personal data, or upstream traffic.

## Golden conformance matrix

Command:

```bash
python3 scripts/check-mock-conformance.py
```

Validated result:

```text
mock conformance: PASS; implementations=7 cases=15 failures=0
```

Machine-readable output: `docs/mock-conformance-report.json`.

| Case | Rust | Go | TypeScript | Python | C | Zig | PHP |
|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| initialize + discovery count 50 | pass | pass | pass | pass | pass | pass | pass |
| daily summary golden round trip | pass | pass | pass | pass | pass | pass | pass |
| beta `speed` page 1 | pass | pass | pass | pass | pass | pass | pass |
| beta `speed` page 2 through `nextPageToken` | pass | pass | pass | pass | pass | pass | pass |
| beta `mindfulness-session` route | pass | pass | pass | pass | pass | pass | pass |
| explicit multi-day `dailyRollUp` range request | pass | pass | pass | pass | n/a | n/a | n/a |
| synthetic sleep get-by-ID | pass | pass | pass | pass | pass | pass | pass |
| profile/settings/identity/IRN/devices | pass | pass | pass | pass | pass | pass | pass |
| writes rejected without explicit opt-in | pass | pass | pass | pass | pass | pass | pass |
| write `dry_run` performs no upstream request | pass | pass | pass | pass | pass | pass | pass |
| confirmed opt-in write reaches only memory-only mock | pass | pass | pass | pass | pass | pass | pass |

Golden JSON files live in `demo/golden/`. Regenerate them only after an intentional contract change:

```bash
python3 scripts/check-mock-conformance.py --update-golden
python3 scripts/check-mock-conformance.py
```

The checker reports implementation, case, and a unified golden-vs-actual diff in `docs/mock-conformance-report.json` when mismatch occurs.

## Reliability/security checks represented

| Behavior | Evidence mechanism |
|---|---|
| OAuth refresh wiring | mock `/token` issues synthetic bearer tokens over loopback |
| invalid/expired bearer rejection | mock returns Google-shaped `401` for non-synthetic/invalid tokens |
| retry/backoff surface | mock supports test-only `429`/`503` injection with optional `Retry-After` |
| write safety | every implementation rejects a write without process opt-in plus confirmation; dry-run sends no upstream request; confirmed opt-in reaches only memory-only synthetic mock |
| beta routing | beta-only `speed` and `mindfulness-session` requests arrive under `/v4beta` |
| pagination | first page returns `nextPageToken`; second page returns the remaining synthetic row |
| sleep/timezone semantics | observed summary requests use `sleep.interval.civil_end_time` civil-date bounds |
| physical-time bounds | observed `activity-level` summary requests use UTC physical interval bounds |
| multi-day ranges | full implementations serialize structured `dailyRollUp` start/end date objects and `windowSizeDays` for an explicit cross-month range |
| secret safety | fixtures contain fictional IDs and synthetic placeholder credentials only |

Reliability behavior is verified separately by `python3 scripts/check-reliability.py`; machine-readable output is `docs/reliability-report.json`. That harness injects `429`/`Retry-After` and `401` failures for all seven implementations, confirms token refresh/retry, invalid-token/invalid-scope failure, local invalid-account rejection, and prompt process shutdown during a long backoff. MCP SDK-native per-request cancellation propagation is not claimed beyond what each SDK exposes.

## Fixed defects found by this harness

The first isolated cross-language run exposed real defects that metadata-only parity had missed:

- PHP beta helpers were missing, and the OAuth override variable name was corrupted; beta list/get and mock OAuth were therefore broken.
- Zig formatted signed dates with a leading `+`, causing a panic in daily summary date shifting.
- Zig hardcoded stale discovery totals (`39`) even though its registry already serialized 50 rows.
- C URL encoding dropped one-digit numeric query parameter values, so `pageSize=2` became `pageSize=` and pagination did not happen.
- PHP could not distinguish an empty JSON object from an empty array after associative decoding; the fixture now uses a non-empty realistic `metricsSummary` object to keep round-trip semantics unambiguous.
- TypeScript parsed `Retry-After` but accidentally failed to use it when sleeping after a retryable status.
- C and PHP did not expose/parse the `Retry-After` hint, and Zig's high-level `fetch` API returned only status; all three now honor capped integer hints, and C/Zig/PHP now add jitter to bounded backoff.
- The mock consumed POST/PATCH bodies for request evidence before write handlers tried to read them again, deadlocking synthetic write validation; bodies are now cached per request and reused safely.

These are now covered by golden behavior rather than only static metadata comparison.

## Limitations

- No live Google upstream verification: no real credential is present or requested.
- Mock responses cover representative contract paths, not every Google error variant or every one of the 50 types with type-specific realistic payloads.
- C/Zig/PHP remain intentional 15-tool partial implementations; passing rows above apply only to their supported core tools.
- Runtime writes accepted by the mock are memory-only synthetic echoes and are not evidence of real upstream write success.
