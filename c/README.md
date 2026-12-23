# Google Health MCP Server — C Implementation

Partial but functional C implementation of the Google Health MCP server: **39 data types, 15 core tools, exact metadata for that implemented subset, resources/prompts discovery, stdio, and a minimal guarded HTTP transport**.

The implementation uses only libcurl plus vendored cJSON. It is useful as a small native binary and as a reference for the MCP wire contract, but it is not a replacement for the full Rust/Go/TypeScript/Python servers.

## Implemented Surface

### Tools

`list_data_types`, `describe_data_type`, `list_data_points`, `get_data_point`, `get_profile`, `get_settings`, `get_identity`, `list_paired_devices`, `get_irn_profile`, `clear_cache`, `today`, `yesterday`, `summary`, `add_weight_sample`, `export_exercise_tcx`.

For those 15 tools, `tools/list` serves the canonical titles, annotations, descriptions, and JSON Schemas generated from `../spec/tools.json` instead of empty placeholder schemas.

Implemented argument behavior includes:

- `list_data_points`: manual filters, generated `start_time`/`end_time` filters, `page_size`, `page_token`, `raw`, simplification, and pagination hints
- `get_data_point`: bare IDs or full `users/.../dataPoints/...` resource names, plus `raw`
- `add_weight_sample`: validation, optional RFC3339 `timestamp`, `utc_offset`, and `dry_run`
- `export_exercise_tcx`: optional `partial_data`

### Daily summary behavior

`today`, `yesterday`, and `summary` implement the reference-compatible multi-metric fan-out sequentially rather than concurrently. The response shape is the same: available metrics are included, absent metrics are omitted, and per-metric upstream failures are reported in `_errors`.

### Remaining intentional gaps

- Rollups, reconcile/sync, generic create/patch/delete, batch delete, TCX-independent analytics, profile/settings updates, and the remaining 20 full-reference tools are not implemented.
- HTTP mode is a minimal POST-per-connection transport, not full MCP Streamable HTTP with sessions/SSE.

Use `../src`, `../go`, `../ts`, or `../py` when you need the full 35-tool surface.

## Prerequisites

- C compiler (`gcc` or `clang`)
- libcurl development headers
- `make`

Debian/Ubuntu example:

```bash
sudo apt-get install build-essential libcurl4-openssl-dev
```

## Quick Start

```bash
cd c
make
export GOOGLE_CLIENT_ID=...
export GOOGLE_CLIENT_SECRET=...
export GOOGLE_REFRESH_TOKEN=...
./google-health-mcp
```

The process speaks newline-delimited JSON-RPC 2.0 over stdio.

## HTTP Mode

```bash
export MCP_API_KEY=your-secret
./google-health-mcp --http    # HOST=127.0.0.1, PORT=3000 by default
```

POST one JSON-RPC request per connection to `http://127.0.0.1:3000/mcp` (or `/`) with `Authorization: Bearer $MCP_API_KEY`.

Security contract:

- `MCP_API_KEY` is mandatory; missing key exits with status 1.
- API-key comparison is constant-time.
- `/health` is unauthenticated but still Host-validated.
- Unexpected Host headers are rejected with `421` to reduce DNS-rebinding risk.
- `PUBLIC_HOST` can allow one reverse-proxied public hostname.
- Only IPv4 bind addresses are supported by this minimal socket implementation.

## Environment Variables

| Variable | Required | Default | Description |
|----------|:--------:|---------|-------------|
| `GOOGLE_CLIENT_ID` | yes | — | OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | yes | — | OAuth client secret |
| `GOOGLE_REFRESH_TOKEN` | yes | — | OAuth refresh token |
| `MCP_API_KEY` | HTTP only | — | bearer key for `/mcp` |
| `HOST` | no | `127.0.0.1` | IPv4 HTTP bind address |
| `PORT` | no | `3000` | HTTP bind port |
| `PUBLIC_HOST` | reverse proxy only | — | extra allowed public Host value |

## Structure

```
c/
├── Makefile
├── main.c                 # registry, tools, MCP dispatch, resources/prompts
├── auth.c                 # OAuth refresh, curl requests, bounded retry
├── auth.h                 # auth/client interface and ownership contract
├── http.c                 # minimal POST /mcp transport and auth middleware
├── tool_metadata.inc      # exact implemented-tool metadata generated from spec
├── protocol_metadata.inc  # exact resource/prompt metadata plus prompt bodies
├── cJSON.c / cJSON.h      # vendored cJSON (MIT, Dave Gamble)
└── README.md
```

## Implementation Invariants

- URL path segments and full data-point resource names are validated before interpolation.
- Generated filters respect the upstream distinction between interval, civil-time, daily, physical-time, sleep-end, and ECG clocks.
- Record-creating POSTs are not replayed after uncertain network/429/5xx outcomes; GET and fixed-resource PATCH are idempotently retried.
- A 401 causes token invalidation and bounded re-authentication rather than an infinite retry loop.
- Object tool payloads are exposed both as JSON text and MCP `structuredContent`; top-level `error` objects set `isError`.
- Memory ownership is explicit: handlers return malloc-owned strings that the protocol layer frees exactly once.

## Build and Validation

```bash
cd c
make clean && make
python3 ../scripts/check-parity.py   # from a full repository checkout/build
```

The generated metadata includes should be refreshed whenever the canonical Rust/spec surface intentionally changes.
