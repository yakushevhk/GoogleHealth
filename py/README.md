# Google Health MCP Server — Python Implementation

Full-parity Python implementation of the Rust reference MCP server for the Google Health API v4: **35 tools, 39 data types, 4 resources, and 3 prompts**.

Use this implementation when the surrounding automation, notebooks, or deployment environment is Python-native. It uses the official Python MCP SDK and an async `httpx` client.

## Quick Start

```bash
cd py
python3 -m venv .venv
.venv/bin/pip install -e .

# stdio mode (Claude Desktop/ZCode/local MCP clients)
.venv/bin/python -m google_health_mcp.server

# HTTP mode (remote clients; requires MCP_API_KEY)
.venv/bin/python -m google_health_mcp.server --http
```

The project targets **Python 3.11+**.

## Environment Variables

| Variable | Required | Default | Description |
|----------|:--------:|---------|-------------|
| `GOOGLE_CLIENT_ID` | yes | — | OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | yes | — | OAuth client secret |
| `GOOGLE_REFRESH_TOKEN` | yes | — | OAuth refresh token |
| `MCP_API_KEY` | HTTP only | — | bearer key for `/mcp`; mandatory with `--http` |
| `HOST` | no | `127.0.0.1` | HTTP bind address |
| `PORT` | no | `3000` | HTTP bind port |
| `PUBLIC_HOST` | reverse proxy only | — | extra allowed public Host value |

`.env` is loaded automatically with `python-dotenv`; never commit real values. See [../START.md](../START.md) for Google Cloud and OAuth setup.

## MCP Client Configuration

### stdio

```json
{
  "mcpServers": {
    "google-health": {
      "command": "/absolute/path/to/py/.venv/bin/python",
      "args": ["-m", "google_health_mcp.server"],
      "env": {
        "GOOGLE_CLIENT_ID": "your-client-id",
        "GOOGLE_CLIENT_SECRET": "your-client-secret",
        "GOOGLE_REFRESH_TOKEN": "your-refresh-token"
      }
    }
  }
}
```

### Streamable HTTP

```bash
curl -X POST http://127.0.0.1:3000/mcp \
  -H "Authorization: Bearer $MCP_API_KEY" \
  -H "Content-Type: application/json" \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

HTTP serving is delegated to the MCP SDK's Streamable HTTP Starlette app. The repository adds middleware around it for API-key and Host validation, plus a separate unauthenticated `/health` endpoint.

## Security Model

- `MCP_API_KEY` is mandatory in HTTP mode; missing key exits the process.
- Bearer comparison uses `hmac.compare_digest` on UTF-8 bytes.
- The `Bearer` scheme is accepted case-insensitively per HTTP semantics.
- `/health` is unauthenticated but still Host-validated.
- Other routes reject unexpected Host headers with `421` to reduce DNS-rebinding risk.
- `PUBLIC_HOST` is available for reverse-proxy deployments.
- OAuth secrets and access tokens are never written to logs or tool responses.

## Architecture

```
py/
├── google_health_mcp/
│   ├── server.py   # MCP registration, stdio/HTTP entry point, API-key middleware
│   ├── auth.py     # OAuth refresh, single-flight behavior, retry/backoff, response cache
│   ├── tools.py    # all 35 handlers, validation, analytics, summary fan-out
│   └── types.py    # 39-type metadata registry
├── tests/
├── pyproject.toml
└── uv.lock
```

### Runtime flow

1. `server.py` loads OAuth credentials and registers every tool from one `TOOL_SPECS` table.
2. `_call_tool` dispatches through `TOOL_HANDLERS` and converts Python dictionaries into `CallToolResult`.
3. Handlers validate path segments and date/time inputs before constructing Google URLs.
4. `AuthState` performs OAuth refresh and bounded retry.
5. Reads return simplified JSON; writes clear the process-local cache.
6. Daily summaries use `asyncio.gather`-style concurrency and cache results for 120 seconds.

## Implementation Invariants

- Civil-date payloads use calendar dates (`date`/`timedelta`) rather than timezone-sensitive timestamp arithmetic.
- Physical sample times, civil interval times, daily dates, sleep end times, and ECG filters use different AIP-160 fields; `_build_filter` is intentionally explicit.
- Record-creating POSTs do not blindly retry after uncertain network/5xx outcomes.
- Rollups, fixed batch deletes, PATCHes, and GETs are treated as idempotent for bounded retry.
- `data_type`, `data_point_id`, device IDs, and batch resource names are validated before URL interpolation.
- Destructive `delete_by_filter` is deliberately two-phase: page through matching names first, then batch-delete bounded chunks.
- Optional schema fields are represented as nullable JSON Schema types to match the Rust reference exactly.

## Development

```bash
python3 -m venv .venv
.venv/bin/pip install -e . ruff pip-audit
.venv/bin/python -m unittest discover -s tests
.venv/bin/ruff check py/ ../oauth_health.py ../scripts/  # from repository root, or adjust paths
.venv/bin/pip-audit --skip-editable
```

From the repository root, the usual validation is:

```bash
cd py && .venv/bin/python -m unittest discover -s tests
py/.venv/bin/ruff check py/ oauth_health.py scripts/
python3 scripts/check-parity.py
```

The generated canonical reference lives in [../docs/tools.md](../docs/tools.md), [../docs/data-types.md](../docs/data-types.md), and [../docs/mcp-resources-prompts.md](../docs/mcp-resources-prompts.md). Update Rust first, then port behavior here before regenerating spec/docs.
