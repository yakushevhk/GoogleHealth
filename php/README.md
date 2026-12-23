# Google Health MCP Server — PHP Implementation

Partial but functional PHP implementation of the Google Health MCP server: **39 data types, 15 core tools, exact metadata for that implemented subset, resources/prompts discovery, OAuth2, retry/backoff, stdio, and a minimal guarded HTTP transport**.

The implementation uses PHP CLI plus `ext-curl`. It is useful as a compact scripting-language reference, but it is not a replacement for the full Rust/Go/TypeScript/Python servers.

## Implemented Surface

### Tools

`list_data_types`, `describe_data_type`, `list_data_points`, `get_data_point`, `get_profile`, `get_settings`, `get_identity`, `list_paired_devices`, `get_irn_profile`, `clear_cache`, `today`, `yesterday`, `summary`, `add_weight_sample`, `export_exercise_tcx`.

For those 15 tools, `tools/list` serves canonical titles, annotations, descriptions, and JSON Schemas generated from `../spec/tools.json` instead of empty placeholder schemas.

Implemented argument behavior includes:

- `list_data_points`: manual filters, generated `start_time`/`end_time` filters, `page_size`, `page_token`, `raw`, simplification, and pagination hints
- `get_data_point`: bare IDs or full `users/.../dataPoints/...` resource names, plus `raw`
- `add_weight_sample`: validation, optional RFC3339 `timestamp`, `utc_offset`, and `dry_run`
- `export_exercise_tcx`: optional `partial_data`

### Resources and prompts

- Resources: `health://profile`, `health://settings`, `health://devices`
- Resource template: `health://summary/{date}`
- Prompts: `health_weekly_review`, `sleep_quality_analysis`, `workout_summary`

### Daily summary behavior

`today`, `yesterday`, and `summary` implement the reference-compatible multi-metric fan-out sequentially rather than concurrently. The response shape is the same: available metrics are included, absent metrics are omitted, and per-metric upstream failures are reported in `_errors`.

### Remaining intentional gaps

- Rollups, reconcile/sync, generic create/patch/delete, batch delete, profile/settings updates, and the remaining 20 full-reference tools are not implemented.
- HTTP mode is a minimal POST-per-connection transport, not full MCP Streamable HTTP with sessions/SSE.

Use `../src`, `../go`, `../ts`, or `../py` when you need the full 35-tool surface.

## Requirements

- PHP **8.0+** CLI
- `ext-curl` for HTTPS calls to Google OAuth and the Health API

## Quick Start

```bash
cd php
export GOOGLE_CLIENT_ID=...
export GOOGLE_CLIENT_SECRET=...
export GOOGLE_REFRESH_TOKEN=...
php main.php
```

The process speaks newline-delimited JSON-RPC 2.0 over stdio.

Without `GOOGLE_*` variables the server still answers `initialize`, `tools/list`, discovery methods, and registry-only tools; API-backed tools return an explicit `not configured` error instead of crashing. This is intentional because it makes protocol/parity checks possible without secrets.

## HTTP Mode

```bash
export MCP_API_KEY=your-secret
php main.php --http    # HOST=127.0.0.1, PORT=3000 by default
```

POST one JSON-RPC request per connection to `http://127.0.0.1:3000/mcp` (or `/`) with `Authorization: Bearer $MCP_API_KEY`.

Security contract:

- `MCP_API_KEY` is mandatory; missing key exits with an error.
- API-key comparison is constant-time (`hash_equals`).
- `/health` is unauthenticated but still Host-validated.
- Unexpected Host headers are rejected with `421` to reduce DNS-rebinding risk.
- `PUBLIC_HOST` can allow one reverse-proxied public hostname.

## Environment Variables

| Variable | Required | Default | Description |
|----------|:--------:|---------|-------------|
| `GOOGLE_CLIENT_ID` | API tools | — | OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | API tools | — | OAuth client secret |
| `GOOGLE_REFRESH_TOKEN` | API tools | — | OAuth refresh token |
| `MCP_API_KEY` | HTTP only | — | bearer key for `/mcp` |
| `HOST` | no | `127.0.0.1` | HTTP bind address |
| `PORT` | no | `3000` | HTTP bind port |
| `PUBLIC_HOST` | reverse proxy only | — | extra allowed public Host value |

## Structure

```
php/
├── main.php       # registry, auth, tools, MCP dispatch, HTTP transport
└── metadata.php   # exact implemented-tool/resource/prompt metadata generated from spec
```

## Implementation Invariants

- URL path segments and full data-point resource names are validated before interpolation.
- Generated filters respect upstream interval, civil-time, daily, physical-time, sleep-end, and ECG time semantics.
- Record-creating POSTs are not replayed after uncertain network/429/5xx outcomes; GETs are idempotently retried.
- A 401 invalidates the cached token and performs bounded re-authentication rather than an infinite retry loop.
- Object tool payloads are exposed both as JSON text and MCP `structuredContent`; top-level `error` objects set `isError`.
- JSON schemas and nested empty objects are decoded as PHP objects where necessary so re-encoding does not turn `{}` into `[]`.

## Validation

```bash
php -l php/main.php && php -l php/metadata.php
python3 scripts/check-parity.py   # from a full repository checkout/build
```

The generated `metadata.php` should be refreshed whenever the canonical Rust/spec surface intentionally changes.
