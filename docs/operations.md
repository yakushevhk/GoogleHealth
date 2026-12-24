# Operations Guide

This guide is the production runbook for running any Google Health MCP implementation safely. For first-time Google Cloud and OAuth setup, start with [START.md](../START.md).

## Configuration contract

| Variable | Required | Purpose | Notes |
|----------|:--------:|---------|-------|
| `GOOGLE_CLIENT_ID` | yes | Google OAuth client ID | never commit it |
| `GOOGLE_CLIENT_SECRET` | yes | Google OAuth client secret | never commit it |
| `GOOGLE_REFRESH_TOKEN` | yes | offline refresh token | rotate if exposed |
| `MCP_API_KEY` | HTTP mode only | bearer key for `/mcp` | required; process exits if missing |
| `HOST` | no | bind address | default `127.0.0.1` |
| `PORT` | no | bind port | default `3000` |
| `PUBLIC_HOST` | reverse proxy only | additional exact Host value | needed when nginx forwards a public hostname |

Use `.env` locally (it is gitignored) or a real secret manager in production. `.env.example` intentionally contains empty placeholders only.

## stdio production use

stdio is the preferred mode for local MCP clients. The client owns process lifetime and no network listener is exposed. Configure the client with the absolute binary/command path and the three Google OAuth variables. Do not set `MCP_API_KEY` for stdio-only deployments.

## HTTP production use

HTTP mode is appropriate when a remote MCP client or trusted internal service needs network access.

Minimum production rules:

1. Bind to `127.0.0.1` unless the service is inside a private network boundary.
2. Put TLS termination and request-size limiting in a reverse proxy.
3. Set a long random `MCP_API_KEY` and send it as `Authorization: Bearer ...`.
4. When proxying a public hostname, set `PUBLIC_HOST` exactly to that hostname or deliberately configure the proxy Host header. Host mismatch returns `421` by design.
5. Keep `/health` unauthenticated; it returns only liveness and no health data.
6. Treat logs as sensitive: do not log bearer tokens, OAuth secrets, refresh tokens, or raw health payloads.

## Reverse proxy outline

```nginx
location /mcp {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    client_max_body_size 1m;
}
```

With this configuration, set `PUBLIC_HOST=your-domain.example` in the MCP service environment. The server accepts only configured loopback Host values and that public host.

## Docker and compose

```bash
cp .env.example .env  # edit credentials and MCP_API_KEY first
docker compose up -d
curl http://127.0.0.1:3000/health
curl http://127.0.0.1:4321/api/health
```

The root image packages the Rust MCP server. `astrojs/Dockerfile` packages the dashboard and prunes dev dependencies. CI builds both images, but image publishing is release-workflow behavior rather than an automatic latest tag for every branch.

## Reliability behavior

- OAuth access tokens are cached until expiry and refreshed behind a single-flight gate.
- A 401 response triggers one token refresh and one retry.
- 429, 5xx, and network failures use bounded exponential backoff with random jitter for idempotent operations; integer `Retry-After` hints are honored up to a bounded cap.
- Record-creating POSTs are not blindly replayed after uncertain failures because a replay can duplicate health records.
- Real writes require process opt-in (`GOOGLE_HEALTH_ENABLE_WRITES=true`) and per-call `confirm_write=true`; `dry_run=true` is the safe preview path. Successful writes clear the in-memory response cache.
- Daily summary fan-out is bounded; individual metric failures are collected in `_errors` instead of hiding partial data.

## Security checklist

- `.env`, `health_token.json`, and raw API responses must remain local and gitignored.
- Never expose the MCP port directly to the public internet without a proxy boundary.
- Prefer separate OAuth credentials for development and production.
- Rotate `MCP_API_KEY` and Google OAuth secrets if a host, log stream, or screenshot may have exposed them.
- Keep the dashboard `noindex` unless you deliberately understand the privacy impact of exposing health data.
- Run the security suite before release:
  ```bash
  cargo audit
  (cd go && govulncheck ./...)
  (cd ts && bun audit)
  (cd py && pip-audit --skip-editable)
  (cd astrojs && npm audit)
  ```

## Troubleshooting

| Symptom | Likely cause | Action |
|---------|--------------|--------|
| process exits immediately in `--http` | missing `MCP_API_KEY` | set a random bearer key |
| `401` from `/mcp` | missing/wrong bearer key | compare exact key, including whitespace |
| `421` response | Host header not allowed | set `PUBLIC_HOST` or proxy Host deliberately |
| Google API `401` | expired/revoked OAuth token | rerun `oauth_health.py` or refresh OAuth consent |
| Google API `403` | API/scope/test-user missing | follow START.md and error `next_steps` |
| empty steps/distance values in `list_data_points` | upstream interval behavior | use `daily_rollup_data_points` or `get_trends` |
| `_errors` in summary | one metric endpoint failed | inspect per-metric error; summary is partial by design |
| pagination stops early | `nextPageToken` not passed | pass `page_token` from prior response |

## Release verification matrix

A production-ready change should pass:

```bash
cargo test && cargo fmt --check && cargo clippy --all-targets -- -D warnings
(cd go && test -z "$(gofmt -l .)" && go vet ./... && go test ./... && go build ./...)
(cd ts && bun install --frozen-lockfile && bun test && bunx tsc --noEmit)
(cd py && python3.11 -m unittest discover -s tests)
python3.11 -m ruff check py/ oauth_health.py scripts/
(cd astrojs && npm run check && npm test && npm run build)
(cd c && make)
(cd zig && zig fmt --check src/*.zig build.zig && zig build -Doptimize=ReleaseSmall)
php -l php/main.php && php -l php/metadata.php
cargo build && python3 scripts/check-parity.py
```

CI runs this matrix plus Docker builds and dependency vulnerability scans.
