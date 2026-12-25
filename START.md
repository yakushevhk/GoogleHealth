# Google Health MCP — 5-minute quickstart

This guide is the single onboarding path for all seven implementations. It starts with the **fully isolated synthetic demo** so you can verify tool discovery, beta routing, pagination, OAuth refresh wiring, and dashboard rendering without a Google account or any real health data.

> Time expectation: about 5 minutes on a machine that already has the chosen language toolchain. A cold Docker/image/toolchain download can take longer. Live Google verification is optional and is **not** required for the demo.

## 1. Choose an implementation

| Implementation | Status | Fastest local command |
|---|---|---|
| Rust (`src/`) | **full: 35 tools / 50 types** | `cargo build --release` → `./target/release/google-health-mcp` |
| Go (`go/`) | **full: 35 tools / 50 types** | `cd go && go build -o google-health-mcp .` → `./google-health-mcp` |
| TypeScript/Bun (`ts/`) | **full: 35 tools / 50 types** | `cd ts && bun install` → `bun run src/index.ts` |
| Python 3.11+ (`py/`) | **full: 35 tools / 50 types** | `cd py && python3.11 -m venv .venv && .venv/bin/pip install -e .` → `.venv/bin/google-health-mcp` |
| C (`c/`) | **partial: 15 core tools / 50-type metadata** | `cd c && make` → `./google-health-mcp` |
| Zig (`zig/`) | **partial: 15 core tools / 50-type metadata** | `cd zig && zig build` → `./zig-out/bin/google-health-mcp` |
| PHP (`php/`) | **partial: 15 core tools / 50-type metadata** | `cd php && php main.php` |

C, Zig, and PHP are intentionally **not** presented as full implementations. Use Rust, Go, TypeScript, or Python for production parity.

## 2. Run the isolated synthetic demo (no real Google credentials)

Terminal 1 — start the local mock gateway:

```bash
python3 scripts/mock-google-health.py 4100 127.0.0.1
```

Terminal 2 — use copy-paste synthetic environment values:

```bash
export GOOGLE_CLIENT_ID=synthetic-demo-client
export GOOGLE_CLIENT_SECRET=synthetic-demo-secret
export GOOGLE_REFRESH_TOKEN=synthetic-demo-refresh
export GOOGLE_HEALTH_API_BASE=http://127.0.0.1:4100
export GOOGLE_OAUTH_TOKEN_URL=http://127.0.0.1:4100/token
export MCP_API_KEY=dev-only-demo-key
```

Build and start one full implementation in HTTP mode, for example Rust:

```bash
cargo build --release
HOST=127.0.0.1 PORT=3000 ./target/release/google-health-mcp --http
```

Equivalent server commands:

```bash
# Go
(cd go && go build -o google-health-mcp .)
(cd go && HOST=127.0.0.1 PORT=3000 ./google-health-mcp --http)

# TypeScript/Bun
(cd ts && bun install)
(cd ts && HOST=127.0.0.1 PORT=3000 bun run src/index.ts --http)

# Python
(cd py && python3.11 -m venv .venv && .venv/bin/pip install -e .)
(cd py && HOST=127.0.0.1 PORT=3000 .venv/bin/google-health-mcp --http)
```

Verify authenticated MCP HTTP discovery:

```bash
curl -fsS http://127.0.0.1:3000/health

curl -fsS http://127.0.0.1:3000/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H 'Authorization: Bearer dev-only-demo-key' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"quickstart","version":"1"}}}'
```

Invalid or missing bearer tokens must return `401`; unexpected Host headers must return `421`.

## 3. Verify the whole behavior contract

After building the implementations you want to compare, run:

```bash
python3 scripts/check-mock-conformance.py
```

Expected result:

```text
mock conformance: PASS; implementations=7 cases=15 failures=0
```

This uses only loopback HTTP and `demo/synthetic-fixtures.json`. It checks:

- MCP initialize and data-type discovery (`50` catalogued types)
- daily summary round trip against `demo/golden/summary-2026-01-02.json`
- stable v4 and beta v4beta routing
- beta pagination through `nextPageToken`
- get-by-ID round trip for a synthetic sleep record
- profile/settings/identity/IRN/devices resources
- default write rejection unless process opt-in and per-call confirmation are both present
- byte-equivalent canonical JSON across all applicable implementations

A machine-readable failure diff is written to `docs/mock-conformance-report.json` whenever a mismatch occurs.

## 4. Minimal MCP client configuration

### stdio — Rust/Go binary shape

```json
{
  "mcpServers": {
    "google-health": {
      "command": "/absolute/path/to/google-health-mcp",
      "env": {
        "GOOGLE_CLIENT_ID": "your-client-id",
        "GOOGLE_CLIENT_SECRET": "your-client-secret",
        "GOOGLE_REFRESH_TOKEN": "your-refresh-token"
      }
    }
  }
}
```

### stdio — TypeScript

```json
{
  "mcpServers": {
    "google-health": {
      "command": "bun",
      "args": ["run", "/absolute/path/to/GoogleHealth/ts/src/index.ts"],
      "env": {
        "GOOGLE_CLIENT_ID": "your-client-id",
        "GOOGLE_CLIENT_SECRET": "your-client-secret",
        "GOOGLE_REFRESH_TOKEN": "your-refresh-token"
      }
    }
  }
}
```

### stdio — Python

```json
{
  "mcpServers": {
    "google-health": {
      "command": "/absolute/path/to/GoogleHealth/py/.venv/bin/google-health-mcp",
      "env": {
        "GOOGLE_CLIENT_ID": "your-client-id",
        "GOOGLE_CLIENT_SECRET": "your-client-secret",
        "GOOGLE_REFRESH_TOKEN": "your-refresh-token"
      }
    }
  }
}
```

For the synthetic demo only, use the three `synthetic-demo-*` values plus:

```json
"GOOGLE_HEALTH_API_BASE": "http://127.0.0.1:4100",
"GOOGLE_OAUTH_TOKEN_URL": "http://127.0.0.1:4100/token"
```

Do not use those overrides with production data.

### HTTP mode

Start any full implementation with `--http` and a strong unique key:

```bash
export MCP_API_KEY="$(openssl rand -hex 32)"
HOST=127.0.0.1 PORT=3000 ./target/release/google-health-mcp --http
```

Clients that support remote MCP servers should use:

```text
URL: http://127.0.0.1:3000/mcp
Authorization: Bearer <the generated MCP_API_KEY>
Accept: application/json, text/event-stream
```

`MCP_API_KEY` is mandatory in HTTP mode. There is no default and no fallback.

## 5. Docker Compose synthetic demo

The Compose demo starts three containers on an isolated internal network:

1. synthetic Google Health mock gateway
2. authenticated Rust MCP HTTP server
3. Astro dashboard

```bash
docker compose -f docker-compose.demo.yml up --build
```

Open the dashboard at `http://127.0.0.1:4321` and use the consumer routes `/` (Today), `/fitness`, `/sleep`, and `/health`; advanced routes remain under Settings. The deterministic mock returns multi-day fictional activity, workout, sleep-stage, and vital series so charts and empty/zero states can be checked without a Google account. The MCP endpoint is `http://127.0.0.1:3000/mcp` with bearer key `demo-local-key-change-before-reuse` (a demo value, not a secret). No real OAuth or patient data is involved. Stop with:

```bash
docker compose -f docker-compose.demo.yml down
```

The normal `docker-compose.yml` remains the production-oriented source deployment and expects a real `.env`; do not use the demo overrides there.

## 6. Optional read-only live Google setup

Only after the synthetic path works:

```bash
cp .env.example .env
python3 oauth_health.py
```

The helper uses loopback OAuth with PKCE, state validation, token files mode `0600`, and **read-only scopes by default**. Follow the printed instructions and paste values into `.env`; never commit that file. Write scopes are not added unless you explicitly pass `--write`, and MCP writes remain disabled unless both `GOOGLE_HEALTH_ENABLE_WRITES=true` and per-call `confirm_write=true` are present.

Live upstream is not verified in CI because public CI must not contain user credentials or medical data. Treat live Google behavior as operator-verified, while synthetic contract/conformance behavior is reproducible locally and in CI.

## 7. Common checks

```bash
python3 scripts/check-parity.py                 # metadata/spec parity
python3 scripts/check-behavioral-parity.py      # write construction/validation parity
python3 scripts/check-mock-conformance.py       # loopback golden behavior parity
python3 scripts/smoke-http.py                   # full-implementation HTTP auth/Host smoke
```

If a conformance case fails, read `docs/mock-conformance-report.json` first: it names the implementation, case, and a compact golden-vs-actual diff.
