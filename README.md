<p align="center">
  <img src="docs/assets/logo.svg" alt="Google Health MCP logo" width="96" height="96" />
</p>

<h1 align="center">Google Health MCP Server</h1>

[![CI](https://github.com/yakushevhk/GoogleHealth/actions/workflows/ci.yml/badge.svg)](https://github.com/yakushevhk/GoogleHealth/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Rust](https://img.shields.io/badge/Rust-0.2.0-orange)](src/)
[![Go](https://img.shields.io/badge/Go-0.2.0-00ADD8)](go/)
[![TypeScript](https://img.shields.io/badge/TypeScript-0.2.0-3178C6)](ts/)
[![Python](https://img.shields.io/badge/Python-0.2.0-3776AB)](py/)

Full access to the **Google Health API v4/v4beta** via MCP. **35 tools**, 4 resources, 3 prompts, 50 data types, built-in response cache with TTL.

---

## Table of Contents

- [Implementations](#implementations)
- [Quick Start](#quick-start)
- [Environment Variables](#environment-variables)
- [Web Dashboard](#web-dashboard)
- [Android preview](android/README.md)
- [MCP Client Configuration](#mcp-client-configuration)
- [Tools (35)](#tools-35)
- [Data Types (50)](#data-types-50)
- [Filter Syntax](#filter-syntax)
- [Resources & Prompts](#resources-4)
- [Docker](#docker)
- [Documentation](#documentation)
- [License](#license)

---

## Implementations

| Language | Folder | Surface | Status |
|----------|--------|---------|--------|
| **Rust** | `src/` | 35 tools / 50 types | production (reference) |
| **Go** | `go/` | 35 tools / 50 types | production |
| **TypeScript (Bun)** | `ts/` | 35 tools / 50 types | production |
| **Python** | `py/` | 35 tools / 50 types | production |
| **C** | `c/` | 15 core tools / 50-type metadata | maintained core subset |
| **Zig** | `zig/` | 15 core tools / 50-type metadata | maintained core subset |
| **PHP** | `php/` | 15 core tools / 50-type metadata | maintained core subset |

Rust, Go, TypeScript, and Python implementations have full parity: 35 tools, 50 data types, auth logic, and critical algorithms. C, Zig, and PHP are partial implementations (same 15-tool core set).

## Quick Start

> **Use the unified 5-minute guide in [START.md](START.md).** It covers Rust, Go, TypeScript, and Python full implementations, clearly scoped 15-tool C/Zig/PHP subsets, stdio/HTTP client config, optional read-only OAuth, and the no-credential synthetic demo.

Fastest safe verification path — no Google account and no real health data:

```bash
# Terminal 1: isolated loopback synthetic gateway
python3 scripts/mock-google-health.py 4100 127.0.0.1

# Terminal 2: after building one or more implementations
python3 scripts/check-mock-conformance.py
```

Expected conformance result: `PASS; implementations=7 cases=15 failures=0`. The harness verifies golden JSON round trips, beta routing, pagination, resources, and write gates across all applicable implementations without contacting Google.

Production-oriented live setup still requires Google OAuth credentials (read-only by default):

```bash
cp .env.example .env
python3 oauth_health.py   # loopback OAuth helper; writes tokens locally with mode 0600
```

Then build/run the implementation of your choice (exact commands are in [START.md](START.md)):

```bash
cargo build --release && ./target/release/google-health-mcp             # Rust full
cd go && go build -o google-health-mcp . && ./google-health-mcp         # Go full
cd ts && bun install && bun run src/index.ts                            # TypeScript full
cd py && python3.11 -m venv .venv && .venv/bin/pip install -e .         # Python full
```

C, Zig, and PHP are useful maintained subsets, but they expose only the documented 15 core tools rather than the full 35-tool surface.

## Environment Variables

| Variable | Required | Description |
|----------|:--------:|-------------|
| `GOOGLE_CLIENT_ID` | Yes | OAuth Client ID from Google Cloud Console |
| `GOOGLE_CLIENT_SECRET` | Yes | OAuth Client Secret |
| `GOOGLE_REFRESH_TOKEN` | Yes | Refresh token (obtained via `oauth_health.py`) |
| `MCP_API_KEY` | — | API key for HTTP mode authentication (required for `--http`) |
| `GOOGLE_HEALTH_ENABLE_WRITES` | — | Must be `true` before real MCP writes are accepted; write calls also require `confirm_write=true` |
| `HOST` | — | Bind address (default: `127.0.0.1`) |
| `PORT` | — | Bind port (default: `3000`) |
| `PUBLIC_HOST` | — | Additional allowed Host header for reverse-proxy setups in HTTP mode |
| `GOOGLE_HEALTH_API_BASE` | — | API root override for isolated local mock/contract tests only; default `https://health.googleapis.com` |
| `GOOGLE_OAUTH_TOKEN_URL` | — | OAuth token endpoint override for the same isolated tests only; default `https://oauth2.googleapis.com/token` |

## Web Dashboard

Astro 7 dashboard in [`astrojs/`](astrojs/) with a consumer-oriented **Health Canvas** interface: Today, Fitness, Sleep, Health, settings/privacy, source freshness, timed sleep stages, exact-value accessible charts, metric drill-in, flexible day/week/month ranges, explicit empty/error/setup/loading states, light/dark system theme, keyboard-accessible controls, chart data-table alternatives, manual write entry, English/Russian consumer chrome and primary data labels, privacy mode, and responsive 320–1440px layouts. Existing advanced routes remain available for trends, heart-rate zones, RAW API inspection and the legacy dense overview.

An optional offline native Android preview lives in [`android/`](android/README.md). It is a Kotlin/Jetpack Compose synthetic demo for lifecycle, navigation, accessibility, and privacy-boundary validation; it has no `INTERNET` permission and is not a production or live-health-data client.

<p align="center">
  <img src="docs/assets/dashboard-today-desktop.png" alt="Health Canvas Today dashboard with synthetic data" width="88%" />
</p>

| Fitness | Sleep | Health |
|---------|-------|--------|
| <img src="docs/assets/dashboard-fitness-desktop.png" alt="Fitness workouts dashboard with synthetic data" width="100%" /> | <img src="docs/assets/dashboard-sleep-desktop.png" alt="Sleep hypnogram dashboard with synthetic data" width="100%" /> | <img src="docs/assets/dashboard-health-desktop.png" alt="Health vitals dashboard with synthetic data" width="100%" /> |

<p align="center">
  <img src="docs/assets/dashboard-today-mobile.png" alt="Health Canvas mobile Today dashboard with synthetic data" width="320" />
</p>

| Before/after | States | Advanced views |
|--------------|--------|----------------|
| [Contact sheet](docs/assets/dashboard-before-after-contact-sheet.png) · [Silent walkthrough](docs/assets/health-canvas-walkthrough.mp4) | [Empty](docs/assets/dashboard-empty-state.png) · [Setup](docs/assets/dashboard-setup-state.png) · [Loading](docs/assets/dashboard-loading-state.png) · [Error](docs/assets/dashboard-error-state.png) · [Zero](docs/assets/dashboard-zero-state.png) · [Dark](docs/assets/dashboard-today-dark.png) | [Trends](docs/assets/dashboard-trends-desktop.png) · [HR zones](docs/assets/dashboard-zones-desktop.png) · [RAW inspector](docs/assets/dashboard-inspector-desktop.png) |

Documentation screenshots use clearly fictional synthetic health data generated by the local mock gateway; they are not patient data and not live-upstream proof. Redesign validation evidence is in [docs/redesign-validation.md](docs/redesign-validation.md).

```bash
cd astrojs
npm ci
npm run check
npm test
npm run build
PORT=4321 node server.mjs
```

## MCP Client Configuration

### Claude Desktop / ZCode — Rust (recommended)

```json
{
  "mcpServers": {
    "google-health": {
      "command": "/path/to/target/release/google-health-mcp",
      "env": {
        "GOOGLE_CLIENT_ID": "your-client-id",
        "GOOGLE_CLIENT_SECRET": "your-client-secret",
        "GOOGLE_REFRESH_TOKEN": "your-refresh-token"
      }
    }
  }
}
```

### Claude Desktop / ZCode — Python

```json
{
  "mcpServers": {
    "google-health": {
      "command": "google-health-mcp",
      "env": {
        "GOOGLE_CLIENT_ID": "your-client-id",
        "GOOGLE_CLIENT_SECRET": "your-client-secret",
        "GOOGLE_REFRESH_TOKEN": "your-refresh-token"
      }
    }
  }
}
```

### Claude Desktop / ZCode — TypeScript (Bun)

```json
{
  "mcpServers": {
    "google-health": {
      "command": "bun",
      "args": ["run", "/path/to/ts/src/index.ts"],
      "env": {
        "GOOGLE_CLIENT_ID": "your-client-id",
        "GOOGLE_CLIENT_SECRET": "your-client-secret",
        "GOOGLE_REFRESH_TOKEN": "your-refresh-token"
      }
    }
  }
}
```

### Claude Desktop / ZCode — Go

```json
{
  "mcpServers": {
    "google-health": {
      "command": "/path/to/go/google-health-mcp",
      "env": {
        "GOOGLE_CLIENT_ID": "your-client-id",
        "GOOGLE_CLIENT_SECRET": "your-client-secret",
        "GOOGLE_REFRESH_TOKEN": "your-refresh-token"
      }
    }
  }
}
```

### HTTP (any language, remote)

```json
{
  "mcpServers": {
    "google-health": {
      "url": "http://127.0.0.1:3000/mcp",
      "headers": {
        "Authorization": "Bearer your-api-key"
      }
    }
  }
}
```

## Tools (35)

### Summaries & Analytics

| Tool | Description |
|------|-------------|
| `summary` | Full health summary for any date (`date`: YYYY-MM-DD). ~34 metrics in parallel, cached 120s |
| `today` | Summary for today |
| `yesterday` | Summary for yesterday |
| `compare_health_periods` | Compare two date ranges (13 metrics with deltas) |
| `get_hrv_recovery_trend` | HRV and resting HR trend with personalized readiness |
| `get_temperature_summary` | Core body temperature and sleep temperature derivations |
| `get_trends` | Daily time series for any dailyRollUp-compatible metric |
| `clear_cache` | Force-clear the 120s response cache |

### Data & Sync

| Tool | Description |
|------|-------------|
| `list_data_points` | List with AIP-160 filters |
| `get_data_point` | Get one data point by ID |
| `reconcile_data_points` | Dedup/merge (read-only GET) |
| `sync_data_points` | Delta sync since `since_time` |
| `rollup_data_points` | Aggregate into time buckets |
| `daily_rollup_data_points` | Aggregate into daily civil-time buckets |

### Write & Delete

Writes are disabled by default. Set `GOOGLE_HEALTH_ENABLE_WRITES=true` and pass `confirm_write=true` for a real mutation, or `dry_run=true` to preview the exact request without contacting upstream mutating endpoints.

| Tool | Description |
|------|-------------|
| `create_data_point` | Generic create (JSON body) |
| `add_weight_sample` | Weight in kg |
| `add_hydration_log` | Hydration event with amount in milliliters |
| `add_sleep_session` | Sleep session (start/end) |
| `add_exercise_session` | Exercise session (type/start/end) |
| `add_nutrition_log` | Meal event with food/display name, raw FoodServing passthrough, energy, and nutrients |
| `patch_data_point` | Update an existing data point |
| `delete_data_point` | Delete one data point |
| `batch_delete_data_points` | Delete multiple (max 10,000) |
| `delete_by_filter` | Delete all matching a filter (destructive) |

### Export

| Tool | Description |
|------|-------------|
| `export_exercise_tcx` | Export exercise as TCX XML |

### Profile & Devices

| Tool | Description |
|------|-------------|
| `get_profile` / `update_profile` | User profile |
| `get_settings` / `update_settings` | Units and preferences |
| `get_identity` | Identity information |
| `get_irn_profile` | Irregular Rhythm Notification profile |
| `list_paired_devices` / `get_paired_device` | Paired devices |

### Discovery

| Tool | Description |
|------|-------------|
| `list_data_types` | All 50 data types with metadata |
| `describe_data_type` | Filter syntax, limits, gotchas for a type |

## Data Types (50)

### Interval (filter: `{type}.interval.start_time`)
`steps`, `active-energy-burned`, `distance`, `active-minutes`, `active-zone-minutes`, `activity-level`, `altitude`, `sedentary-period`, `swim-lengths-data`, `time-in-heart-rate-zone`, `heart-rate-notification` (v4beta), `mindfulness-session` (v4beta)

### Sample (filter: `{type}.sample_time.physical_time`)
`heart-rate`, `weight`, `height`, `body-fat`, `blood-glucose`, `core-body-temperature`, `heart-rate-variability`, `oxygen-saturation`, `respiratory-rate-sleep-summary`, `vo2-max`, `run-vo2-max`, `running-vertical-oscillation` (v4beta), `skin-temperature-sensors` (v4beta), `speed` (v4beta), `step-cadence` (v4beta), `stride-length` (v4beta)

### Daily (filter: `{type}.date`)
`daily-resting-heart-rate`, `daily-heart-rate-variability`, `daily-heart-rate-zones`, `daily-oxygen-saturation`, `daily-respiratory-rate`, `daily-sleep-temperature-derivations`, `daily-vo2-max`

### Session
- `sleep` — filter: `sleep.interval.end_time` or `sleep.interval.civil_end_time`
- `exercise` — filter: `exercise.interval.civil_start_time`
- `hydration-log` — filter: `hydration_log.interval.civil_start_time`
- `nutrition-log` — filter: `nutrition_log.interval.civil_start_time`
- `irregular-rhythm-notification` — filter: `irregular_rhythm_notification.interval.civil_start_time`
- `electrocardiogram` — filter: `electrocardiogram.interval.start_time` (only `>=`)

### No filter
`food`, `food-measurement-unit`

### Write-only (no list/get)
`menstrual-period`, `moods`, `ovulation-test`, `symptoms`

### Rollup-only (no list)
`floors`, `calories-in-heart-rate-zone`, `total-calories`

## Filter Syntax

Data type IDs use **kebab-case** (`heart-rate`), filter fields use **snake_case** (`heart_rate`).

```
steps.interval.start_time >= "2026-07-01T00:00:00Z" AND steps.interval.start_time < "2026-07-02T00:00:00Z"
heart_rate.sample_time.physical_time >= "2026-07-01T00:00:00Z"
daily_resting_heart_rate.date >= "2026-07-01" AND daily_resting_heart_rate.date < "2026-07-02"
sleep.interval.civil_end_time >= "2026-07-01" AND sleep.interval.civil_end_time < "2026-07-02"
```

## rollUp / dailyRollUp

**rollUp** — aggregate by arbitrary windows:

```json
{
  "data_type": "heart-rate",
  "start_time": "2026-07-15T00:00:00Z",
  "end_time": "2026-07-22T00:00:00Z",
  "window_size": "3600s"
}
```

**dailyRollUp** — aggregate by day (civil/local time):

```json
{
  "data_type": "steps",
  "start_date": "2026-07-15",
  "end_date": "2026-07-22",
  "window_size_days": 1
}
```

Limits: 14 days for `heart-rate`, `active-minutes`, `total-calories`, `calories-in-heart-rate-zone`. 90 days for all others.

## Resources (4)

| URI | Description |
|-----|-------------|
| `health://profile` | User profile (JSON) |
| `health://settings` | User settings (JSON) |
| `health://devices` | Paired devices (JSON) |
| `health://summary/{date}` | Full daily summary (YYYY-MM-DD) |

## Prompts (3)

| Name | Description |
|------|-------------|
| `health_weekly_review` | 7-day health, sleep, and workout review |
| `sleep_quality_analysis` | Sleep stages, HRV, and recovery analysis |
| `workout_summary` | Exercise sessions and heart rate zone breakdown |

## Token Maintenance

Google refresh tokens expire if unused for 6 months. Use `refresh_token.sh` to keep yours alive:

```bash
# Manual
./refresh_token.sh

# Cron (every 5 days)
0 0 */5 * * /path/to/refresh_token.sh >> /path/to/refresh.log 2>&1
```

## Endpoints (HTTP mode)

| Endpoint | Description |
|----------|-------------|
| `POST /mcp` | MCP Streamable HTTP |
| `GET /health` | Health check (no auth) |

## Tech Stack

### Rust (reference)
- Rust, tokio, reqwest (30s/10s timeouts, retry on 429/5xx with backoff, single-flight OAuth refresh)
- rust-mcp-sdk 1.1 (MCP protocol 2025-11-25)
- rust-mcp-axum (Streamable HTTP + SSE)

### Go
- Go 1.26, net/http, sync.Mutex (single-flight gate)
- mcp-go (MCP SDK, stdio + StreamableHTTP)
- godotenv

### TypeScript (Bun)
- Bun runtime, @modelcontextprotocol/sdk 1.12+
- Low-level Server API (JSON-RPC over stdio, HTTP)

### Python
- Python 3.11+, asyncio, httpx (async HTTP)
- mcp 2.x (MCPServer, stdio + StreamableHTTP)

### Zig (partial)
- Zig 0.16, std.http.Client (TLS), std.json, std.posix (raw fd I/O + sockets)
- MCP JSON-RPC by hand (no SDK); stdio + minimal `POST /mcp` (`--http`)

### PHP (partial)
- PHP 8.0+ CLI, ext-curl, stream_socket_server
- Single file, no dependencies; stdio + minimal `POST /mcp` (`--http`)

### Common
- Google Health API v4/v4beta
- OAuth2 refresh token flow (auto-refresh, single-flight, 401 retry)
- Retry with jittered backoff: 500ms → 1500ms → 4000ms plus capped `Retry-After` handling (429/5xx/network)
- Response cache: 120s TTL, clear-on-write

## Benchmark

A reproducible local stdio benchmark is available in [docs/benchmarks.md](docs/benchmarks.md) and can be rerun with `python3 scripts/benchmark-stdio.py 50`. It uses synthetic credentials, one warm process per implementation, identical MCP `tools/list` requests, and no upstream network calls; it is not a claim about real Google API latency.

## Docker

```bash
# Configure credentials first, then build and run
cp .env.example .env  # edit real Google OAuth values and MCP_API_KEY
docker compose up -d

# Check health
curl http://127.0.0.1:3000/health
```

The `docker-compose.yml` starts two services: the Rust server in HTTP mode on port 3000 and the Astro dashboard on port 4321. Configure credentials in `.env` (see `.env.example`).

For a no-credential isolated demo, use `docker-compose.demo.yml` instead:

```bash
docker compose -f docker-compose.demo.yml up --build
# dashboard: http://127.0.0.1:4321
# MCP health: http://127.0.0.1:3000/health
docker compose -f docker-compose.demo.yml down
```

The demo uses a local synthetic Google-shaped gateway and never contacts Google. Do not reuse its documented demo bearer key outside local testing.

## Documentation

| Document | Description |
|----------|-------------|
| [START.md](START.md) | Complete setup guide (Google Cloud, OAuth, build, run) |
| [ARCHITECTURE.md](ARCHITECTURE.md) | System architecture, data flow, OAuth internals |
| [docs/README.md](docs/README.md) | Documentation index and maintenance rules |
| [docs/tools.md](docs/tools.md) | Generated reference for all 35 MCP tools and parameters |
| [docs/data-types.md](docs/data-types.md) | Generated reference for all 50 data types, capabilities, and gotchas |
| [docs/mcp-resources-prompts.md](docs/mcp-resources-prompts.md) | Generated MCP resource and prompt reference |
| [docs/language-parity.md](docs/language-parity.md) | Implementation matrix, transport differences, and parity workflow |
| [docs/operations.md](docs/operations.md) | Production operations, reverse proxy, security, troubleshooting |
| [docs/development.md](docs/development.md) | Commenting, documentation, commit-history, and quality standards |
| [docs/competitive-gap-analysis.md](docs/competitive-gap-analysis.md) | Official/competitor gap matrix with dated sources |
| [docs/benchmarks.md](docs/benchmarks.md) | Reproducible local benchmark method and results |
| [docs/behavioral-conformance.md](docs/behavioral-conformance.md) | Synthetic cross-language behavioral conformance evidence |
| [docs/mock-conformance.md](docs/mock-conformance.md) | Loopback mock gateway, golden JSON matrix, and release smoke evidence |
| [docs/release-validation.md](docs/release-validation.md) | Consolidated release validation evidence, packaging, security, Docker demo, screenshots, and limits |
| [SECURITY.md](SECURITY.md) | Security policy and best practices |
| [CONTRIBUTING.md](CONTRIBUTING.md) | How to contribute |
| [CHANGELOG.md](CHANGELOG.md) | Version history |

## License

[MIT](LICENSE)
