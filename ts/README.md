# Google Health MCP Server — TypeScript (Bun) Implementation

Full-parity TypeScript implementation of the Rust reference MCP server for the Google Health API v4: **35 tools, 50 data types, 4 resources, and 3 prompts**.

Use this implementation when you want the complete MCP surface inside a JavaScript/TypeScript runtime, close to the Astro dashboard or another Bun/Node toolchain.

## Quick Start

```bash
cd ts
cp ../.env.example .env   # or copy ts/.env.example when packaging this directory alone
bun install --frozen-lockfile

# stdio mode (Claude Desktop/ZCode/local MCP clients)
bun run start

# HTTP mode (remote clients; requires MCP_API_KEY)
bun run start:http
```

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

Never commit `.env` or real OAuth material. See [../START.md](../START.md) for the complete Google Cloud + OAuth setup flow.

## MCP Client Configuration

### stdio

```json
{
  "mcpServers": {
    "google-health": {
      "command": "bun",
      "args": ["run", "/absolute/path/to/ts/src/index.ts"],
      "env": {
        "GOOGLE_CLIENT_ID": "your-client-id",
        "GOOGLE_CLIENT_SECRET": "your-client-secret",
        "GOOGLE_REFRESH_TOKEN": "your-refresh-token"
      }
    }
  }
}
```

### Stateless Streamable HTTP

```bash
curl -X POST http://127.0.0.1:3000/mcp \
  -H "Authorization: Bearer $MCP_API_KEY" \
  -H "Content-Type: application/json" \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

HTTP mode is intentionally stateless: every POST receives a fresh MCP server and `StreamableHTTPServerTransport` with no session ID generator. One-request clients do not need an initialize/session round trip after authentication.

## Security Model

- `MCP_API_KEY` is mandatory in HTTP mode; missing key exits the process.
- Bearer comparison uses `crypto.timingSafeEqual` over UTF-8 bytes and compares lengths first.
- The `Bearer` scheme is accepted case-insensitively per HTTP semantics.
- `/health` is unauthenticated but still Host-validated.
- `/mcp` and `/health` reject unexpected Host headers with `421` to reduce DNS-rebinding risk.
- `PUBLIC_HOST` is available for reverse-proxy deployments.
- OAuth secrets and access tokens are never written to logs or tool responses.

## Architecture

```
ts/
├── src/
│   ├── index.ts      # process entry, MCP server factory, stdio/HTTP transports, auth middleware
│   ├── auth.ts       # OAuth refresh, single-flight behavior, retry/backoff, response cache
│   ├── tools.ts      # all 35 registrations, validation, analytics, summary fan-out
│   ├── types.ts      # 50-type metadata registry
│   └── tools.test.ts # helper/schema/result regression tests
├── package.json
├── tsconfig.json
└── bun.lock
```

### Runtime flow

1. `index.ts` loads OAuth credentials and constructs a server factory.
2. `tools/list` reads the same `tools` registry used for dispatch, so schema and execution cannot drift.
3. Tool handlers validate path segments and date/time inputs before constructing Google URLs.
4. `AuthState` performs OAuth refresh and bounded retry.
5. Reads return simplified/structured JSON; writes clear the process-local response cache.
6. Expensive daily summaries fan out with concurrency 10 and are cached for 120 seconds.

## Implementation Invariants

- Civil dates are represented as UTC-midnight `Date` objects so `toISOString()` cannot shift a date across local timezones.
- Physical sample times, civil interval times, daily dates, sleep end times, and ECG filters use different AIP-160 fields; `buildFilter` is intentionally explicit.
- Record-creating POSTs do not blindly retry after uncertain network/5xx outcomes.
- Rollups, batch deletes of fixed names, PATCHes, and GETs are treated as idempotent for bounded retry.
- `structuredContent` is emitted only for object results because the MCP schema does not permit arrays/scalars there.
- `data_type`, `data_point_id`, device IDs, and batch resource names are validated before URL interpolation.

## Development

```bash
bun install --frozen-lockfile
bun test
bunx tsc --noEmit
bun audit
```

Cross-language conformance from the repository root:

```bash
cargo build
python3 scripts/check-parity.py
```

The generated canonical reference lives in [../docs/tools.md](../docs/tools.md), [../docs/data-types.md](../docs/data-types.md), and [../docs/mcp-resources-prompts.md](../docs/mcp-resources-prompts.md). Update Rust first, then port changes here before regenerating spec/docs.

## Dependency Notes

- Runtime is **Bun**; TypeScript is typechecked with `tsc --noEmit`.
- MCP transport uses the official `@modelcontextprotocol/sdk`.
- There is no zod dependency: input schemas are explicit JSON Schema literals matching the Rust reference.
