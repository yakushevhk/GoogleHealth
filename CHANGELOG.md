# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

#### Native Android synthetic preview
- Optional Kotlin/Jetpack Compose Health Canvas Android preview in `android/`, scoped as an offline read-only companion demo with Today/Fitness/Sleep/Health navigation, Material 3 light/dark palettes, English/Russian localization, responsive phone/tablet layouts, exact-value chart semantics, timed sleep-stage hypnogram/table fallback, and persistent UI-only selections
- Deterministic 30-day synthetic fixture generated from the validated repository mock, contract validation, repository stale-load protection, empty/zero/error/recovery demo modes, null-versus-zero preservation, timezone-independent civil date handling, and unit/Compose UI test coverage
- Strict privacy boundary for the demo build: no `INTERNET` permission, backup disabled, no medical cache, no analytics/tracking/raw payload logging, no credentials/OAuth/Health Connect/background sync, and documentation of the authenticated TLS tenant-bound read-only gateway required before any future live mode
- Hardened offline fixture ingestion with exact-byte bounds, strict UTF-8, pre-model duplicate-key/depth/string/list/token scanning, documented forward-compatible unknown-field handling, category-only errors, explicit stale-response handling, and user-triggered settings persistence retry
- Offline 2/7/30-day comparison cards for steps, sleep duration, and resting heart rate with metric/unit/source identity, exact measured/absent/gap/outside/invalid coverage, and zero-versus-missing semantics without diagnostic interpretation
- Android comparison polish and state correctness: compact recorded badges with expandable exact counters, device-civil DatePicker bounds including DST/UTC-offset edges, retained Health metric selection across navigation/recreation without persisting measurements, and explicit recorded-night labeling when the selected day has no sleep
- Android validation evidence in `android/docs/validation.md` with synthetic screenshots, emulator accessibility/responsive/state checks, APK hash, and clearly contextual emulator-only startup/frame measurements

#### Health Canvas dashboard redesign
- Consumer-oriented Astro dashboard visual redesign with independent Health Canvas branding, light/dark Material-inspired color roles, desktop left navigation, mobile bottom navigation, safe-area-aware responsive cards, token-driven controls, and advanced views kept reachable inside the new shell
- Today, Fitness, Sleep, and Health routes now expose source freshness, explicit units/ranges, concise charts with data-table alternatives, timed deep/light/REM/awake sleep stages, workout facts, vital drill-ins, partial/missing flags, and clear separation between zero and unavailable measurements
- New dashboard component system covering metric cards, trend charts, sleep stages, segmented date ranges, source tags, summary lists, empty charts, skeleton loading, connection state, and explicit API error recovery
- Dashboard demo fixtures now generate deterministic multi-day synthetic step, workout, sleep-stage and vital series for reproducible visual validation; documentation screenshots and a silent walkthrough use only fictional synthetic data
- Dashboard browser validation evidence in `docs/redesign-validation.md`, including before/after evidence, responsive/theme/state captures, axe/Lighthouse results, interaction/date/time-zone checks, and exact test totals
- Composition polish from design review: asymmetric Today activity/sleep bento, compact adaptive metric tiles, duration-first Sleep/Fitness/Health hierarchy, wrapping Health metric selector, flattened drill-in detail, scoped `health-canvas.css`, expanded English/Russian consumer labels, and mobile overflow settings controls
- Dashboard correctness hardening: no duplicated hero observer, neutral source wording that does not misattribute measurements to the first paired device, null-safe numeric-zero handling, exact keyboard/hover chart values, and stale async response guards when dates/ranges change quickly
- Health Canvas measurement correctness: missing AWAKE sleep-stage durations are no longer summed as zero, vital history uses an inclusive sorted/deduplicated civil-date axis with explicit invalid/duplicate/conflicting/outside coverage, malformed measurement rows are guarded without dropping valid neighbors, and Today exercise totals distinguish absent lists, measured zero entries, missing endpoints and invalid durations; Health detail metric/exact-unit copy is localized, and hypnogram stage-label gutters are measured so localized labels are not clipped
- Health Canvas bounded UX/accessibility polish: vital trend charts preserve calendar positions for sparse measurements, break lines across missing days, include every civil day in exact data tables, distinguish conflicting/invalid empty states from ordinary missing data, expose matching hover/focus exact values with units, use visible keyboard focus rings, localize missing metric values, and keep compact missing-value typography readable at narrow widths and large text
- Health Canvas final measurement normalization: strict explicit-offset timestamp parsing rejects date-only/timezone-less inputs, malformed outer measurement containers fail closed without erasing valid neighbors, Today/Fitness step sparklines preserve inclusive civil-date positions and break at gaps, exercise duration totals distinguish measured/missing/invalid/zero, sleep duration uses a documented civil-date aggregate for multiple same-day sessions with partial/invalid coverage, empty/conflict exact tables retain every civil day and reason, and hypnograms expose truthful session bounds, gaps, clipping-safe unknown/out-of-bed rows, exact stage tables, and localized legends
- Health Canvas aggregate-selection checkpoint: Today/Fitness step history is explicitly normalized as a total so mixed `{avg,sum}` rows prefer `sum`, vital history remains average-first, and minimum/maximum bounds are never treated as totals while zero/missing/duplicate/conflict/sparse semantics stay explicit
- Health Canvas resilience/accessibility checkpoint: partial Today and Health request failures now remain local to the affected cards with generation-fenced retries, successful empty/known zero/unavailable/stale/error states stay distinct, malformed structured API responses fail visibly, sensitive GET memoization is TTL-evicted and bounded, freshness/time parsing requires explicit offsets, charts expose one keyboard stop with Arrow/Home/End exact-value navigation and pointer parity, and compact sync status/error cards remain readable without layout-shifting retry controls
- Health Canvas validate-before-cache checkpoint: structurally invalid HTTP-200 objects are rejected before GET-cache storage, invalid cache hits/shared responses are evicted so retries can succeed immediately, summary payloads are rejected when their civil date differs from the selected day, delayed wrong-date data cannot substitute for local failure state, and Today recovery alerts use a fixed Material-style snackbar to avoid the reproduced layout shift
- Health Canvas Fitness/Sleep scoped resilience checkpoint: Fitness exercise, step, selected-day summary, and device requests now retain independent fulfilled/error state instead of one failure wiping valid neighbors, workout and step sections expose generation-fenced retries, valid empty/zero results remain distinct, stale retry responses cannot overwrite newer selections, and Sleep latest-night detail is filtered to the same inclusive civil range as duration coverage so malformed out-of-range sessions cannot displace valid in-range detail
- Health Canvas cross-source provenance checkpoint: exact record/source/revision metadata now propagates through history, summary, dashboard tables/tooltips and CSV/JSON exports; revised records use newest qualified revisions, malformed or unresolved provenance is explicit instead of summed, overlapping timed step/pulse/sleep coverage is conflict-aware, only documented non-overlapping coverage aggregates, DST/civil sleep boundaries use source UTC offsets, and chart keyboard navigation no longer leaks into global date hotkeys
- Health Canvas large-volume consistency checkpoint: Trends counters/charts/exact tables and explicit canonical CSV/JSON exports now share the same duplicate/revision/conflict-aware civil aggregation, exact repeated timed coverage is counted once before disjoint coverage is evaluated, source labels remain stable across out-of-order pages, large overlap scans are linearithmic, bounded pagination fails visibly instead of silently truncating, partial source failures expose generation-fenced retries, and server-side sleep comparisons/insights consume the same canonical sleep contract
- Health Canvas derived Analytics/Insights correctness checkpoint: comparison and insight aggregation now use explicit measured-day/measured-night denominators with typed measured/partial/empty/error/conflict/invalid coverage, measured zero remains zero while unavailable or zero baselines suppress misleading percentages, HRV/RHR/temperature reads use bounded all-pages pagination with strict finite/date/provenance normalization, readiness is unavailable instead of invented when required inputs are missing, bedtime consistency consumes canonical positive measured civil nights only, partial-source responses are not cached as recovered successes, endDate-anchored trailing ranges keep backwards-compatible endDate-only behavior, and recovery copy avoids prescriptive medical claims

#### Public onboarding, isolated demo, and release validation
- Unified five-minute quickstart in `START.md`, truthful full/partial implementation matrix, copy-paste stdio/HTTP configuration, secret-free `.env.example`, and optional read-only live-OAuth guidance
- Loopback synthetic Google-shaped gateway (`scripts/mock-google-health.py`), self-contained fictional fixtures, golden JSON round trips, and `docker-compose.demo.yml` with authenticated local MCP HTTP plus dashboard demo
- Seven-language behavioral conformance (`scripts/check-mock-conformance.py`) covering discovery, daily summary, beta routing, pagination, static resources, sleep/timezone request semantics, flexible `dailyRollUp` ranges, golden equality, and write rejection
- Loopback reliability smoke (`scripts/check-reliability.py`) covering retry/`Retry-After`, injected 401 refresh-and-retry, invalid refresh/account rejection, and shutdown during backoff across all seven implementations
- Local packaging verification (`scripts/check-packaging.py`) for npm tarball install smoke, Python wheel/sdist clean-venv validation, and Rust/Go release artifacts without registry publication
- Responsive dashboard audit captures at 320/390/768/1440 with browser error, horizontal-overflow, CLS, accessible-name, and positive-tabindex checks
- Consolidated public evidence in `docs/release-validation.md`, machine-readable conformance/reliability/packaging reports, and updated reproducible benchmark output

#### Official API v4/v4beta coverage and write safety
- Canonical data catalog expanded from 39 to 50 official rows, including seven v4beta types (`heart-rate-notification`, `mindfulness-session`, `running-vertical-oscillation`, `skin-temperature-sensors`, `speed`, `step-cadence`, `stride-length`) and four stable write-only types (`menstrual-period`, `moods`, `ovulation-test`, `symptoms`)
- Data-type metadata now records official operations, record type, OAuth scopes, key response fields, API channel, page caps, and rollup range limits; all seven implementations expose the same 50-row catalog and the full implementations expose identical generated MCP metadata
- API-version-aware routing: beta data types use `/v4beta` while stable types continue using `/v4` across Rust, Go, TypeScript, Python, and implemented C/Zig/PHP dynamic reads
- `list_data_points` now accepts validated full-resource `data_source_family` values and enforces documented list exclusions; the dashboard list proxy applies the same validation
- Client-side validation now catches unsupported type operations, filter identifier/operator/time-model misuse, page-size overflows, reversed dates, invalid positive windows, electrocardiogram upper bounds, oversized rollup ranges, and `windowSizeDays * pageSize` limit violations before upstream calls
- Write operations are safe by default: real mutations require both `GOOGLE_HEALTH_ENABLE_WRITES=true` and per-call `confirm_write=true`; `dry_run=true` previews exact requests without upstream mutation
- Exercise writes now send schema-required `displayName`/`metricsSummary` structure and accept optional raw `MetricsSummary` passthrough; hydration writes now send schema-required `amountConsumed.milliliters`
- Nutrition writes support schema-accurate food/display name, explicit raw `FoodServing` passthrough, energy, macronutrient totals, and validated detailed nutrient entries without inventing measurement-unit resource IDs
- `mindfulness-session` filtering now uses documented civil-start semantics, filter validation enforces type-correct physical/civil/date fields with the documented sleep `OR` exception, and data-source-family validation accepts numeric Health User IDs as well as `me`
- OAuth bootstrap now defaults to least-privilege read-only scopes, uses PKCE S256 plus state validation and loopback redirects, writes token files as mode `0600`, and only requests write scopes with explicit `--write`
- Retry behavior now adds bounded random jitter and honors capped integer `Retry-After` hints across full implementations and the supported C/Zig/PHP core clients
- `refresh_token.sh` preserves credential-file permissions (`0600`) during rewrites
- Competitive/official API gap analysis documented in `docs/competitive-gap-analysis.md` with dated source links and a factual comparison matrix
- Dashboard type catalog and RAW inspector now include the new official types; beta types route to `/v4beta`, activity-level rollup metadata is corrected, and write-only types are excluded from list selection
- Dashboard mutation APIs now require explicit JSON `confirm:true`; quick-write forms send it only after the user submits the form, hydration records include amount, and nutrition records require a food/display name
- Reproducible local stdio benchmark harness (`scripts/benchmark-stdio.py`) and documented equal-condition results in `docs/benchmarks.md`
- Incremental sync filters are now registry-driven in Rust/Go/TypeScript/Python, covering beta sample types automatically; dashboard sample timing metadata was corrected to the official physical-time catalog
- C/Zig/PHP dynamic type reads now route beta types to `/v4beta`, canonical resource names avoid duplicated `users/me`, and their weight-write helper enforces the same write opt-in/confirmation gate
- Synthetic behavioral conformance harness (`scripts/check-behavioral-parity.py`) and four-implementation HTTP auth/Host/transport smoke harness (`scripts/smoke-http.py`) added to CI

#### Flexible dashboard date ranges
- Shared dashboard range parser supporting arbitrary `days`, `weeks`, inclusive `startDate`/`endDate`, and calendar presets (`today`, `yesterday`, `this-week`, `last-week`, `this-month`, `last-month`, `7d`–`90d`), capped and validated at 180 days before upstream calls
- `/api/history`, `/api/samples`, `/api/list`, `/api/insights`, and analytics HRV/temperature modes now accept the same flexible range contract; 14-day-limited rollup types are transparently chunked instead of silently truncated
- Trends, HR Zones, and RAW Inspector now provide preset plus custom start/end controls on desktop and mobile; physical sample types support multi-day ranges as well as civil sample types

#### Branding and documentation assets
- Nothing-style dot-matrix heart/pulse logo (`docs/assets/logo.svg`) plus dashboard favicon and apple-touch icon variants
- README dashboard gallery with desktop/mobile overview, trends, heart-rate-zone, and RAW inspector screenshots captured from the built Astro UI (synthetic health data), plus a reproducible CDP capture harness that also fails on browser exceptions, HTTP errors, horizontal overflow, and empty renders
- Documentation system: generated MCP tool/data-type/resource references from `spec/`, plus documentation index, language-parity guide, production operations runbook, and development/commenting standards

#### New implementations
- **PHP** (`php/`, partial) — single-file stdio MCP server mirroring `c/`: OAuth2 refresh via ext-curl, 50-type registry, 15 core tools, path-segment validation; CI lint (`php -l`) + stdio smoke job, probed by the parity check
- **Zig** (`zig/`) promoted from PoC to the same partial level as C — OAuth2 + HTTPS via `std.http.Client`, all 15 core tools, `filter_name`/`filter_field` metadata, path-segment validation

#### Minimal HTTP mode for partial implementations
- `c/`, `zig/`, `php/` now accept `--http`: POST JSON-RPC to `127.0.0.1:3000/mcp` (HOST/PORT env) with `Authorization: Bearer $MCP_API_KEY`; exits(1) if `MCP_API_KEY` is unset and compares keys in constant time — same security contract as the full implementations (POST-only, no SSE/sessions); CI smoke-tests 401 + authed `tools/list` for all three
- `check-parity.py` deepened: probes `describe_data_type` for every advertised data-type id and verifies error signalling for unknown tools and missing required arguments
- Release artifacts: static musl Zig binaries (linux x86_64 + aarch64) and an executable `google-health-mcp.phar`, both included in `SHA256SUMS`

#### Cross-implementation conformance
- `spec/` — canonical snapshots of all 35 tools, 3 resources + 1 resource template, 3 prompts, and 50 data types, generated from the Rust reference
- `scripts/check-parity.py` — launches every implementation over stdio and diffs tools/resources/prompts/`list_data_types` output against `spec/` (C/Zig/PHP checked as subsets); `make parity` / `make update-spec`
- TS: `bun:test` suite covering helpers, path validation, and result shaping (`ts/src/tools.test.ts`)
- Python: `unittest` suite (`py/tests/test_tools.py`)

#### Web Dashboard (Astro.js)
- Manual refresh button in the top bar (immediate re-fetch of today's data, e.g. after a write or connection recovery)
- Screen-reader support for canvas charts: `role="img"` + `aria-label` plus a visually-hidden textual summary (HR, HRV, SpO₂, sleep, body, zones, trends) updated from real loaded data
- OAuth/auth diagnostics via `GET /api/status` (presence-only, no secrets)
- Single-page `GET /api/dashboard` payload with a per-section availability map
- Health/readiness probes: `GET /api/healthz`, `GET /api/readyz` (`probe=1` for upstream check)
- Runtime metrics: `GET /api/metrics` (cache/upstream counters)
- Insights engine (`src/lib/insights.ts`) + `GET /api/insights` — analytical, non-medical observations (sleep, HRV, RHR, steps, bedtime, recovery, weight) with a Trends panel
- CSV/JSON export of period series (steps/heart/HRV/sleep/weight) from the Trends page
- Chart PNG export helper (`chartDataUrl` / `downloadChartPng`) + a "PNG" button on the Heart card
- i18n (en/ru) dictionary + a language toggle that re-localizes the top-bar chrome (nav, connection status, settings-panel labels, auto-refresh label); settings module (card visibility, compact mode, auto-refresh interval, persisted) with a Live settings panel (show/hide cards + Compact + Reset)
- Configurable auto-refresh (off / 60 s via the UI; other intervals read from settings), hotkeys (`←`/`→`, r/R, t, p)
- Mobile/tablet layout improvements and compact dashboard mode
- Security headers (CSP, frame, nosniff, referrer, permissions) + request-id on every response via middleware
- Privacy mode: values blurred on window blur or on `p`
- Dedicated non-root `astrojs/Dockerfile` (check+test+build, healthcheck, pruned production dependencies) + dashboard service in `docker-compose.yml`; deployment scripts and systemd unit use the compression-enabled `server.mjs` launcher; redeploys restart the service and keep `.env` unreadable to other users
- Dependabot coverage for astrojs npm + docker

#### Performance
- Client-side GET memoization with single-flight deduplication: identical or short-lived repeated requests (heart-rate intraday fetched by several cards with different windows, date switches, auto-refresh) no longer hit the server twice within a short TTL
- ECharts is now a selectively imported bundle deferred until after the first data paint: the 545 kB chart library no longer blocks initial HTML/CSS/scripts or vitals rendering and is Brotli-compressed in production
- Production standalone launcher (`astrojs/server.mjs`) wraps all dynamic and static responses in `compression`, with Brotli/gzip support and cache-friendly static assets
- Dashboard CSS is inlined into the small HTML shell, removing the render-blocking stylesheet request
- Initial dashboard hydration no longer makes every card render/fetch twice for an unchanged URL date
- Typed error hierarchy (`errors.ts`) and HTTP helpers (`http.ts`) for consistent status mapping
- Privacy/redaction helpers for safe logging (`privacy.ts`); request correlation + counters (`request-meta.ts`)

### Fixed

#### Reliability and packaging correctness
- TypeScript now actually sleeps for a parsed retryable-status `Retry-After` hint instead of discarding the parsed value
- C and PHP capture capped integer `Retry-After` hints, Zig uses a detailed std.http request path to expose them, and all three partial clients add bounded jitter to retry delays
- TypeScript npm packaging now exposes a Bun bin entrypoint and excludes test sources from the published tarball; Python wheel/sdist and Rust/Go release artifacts are locally verified without registry publication
- The synthetic mock now caches consumed POST/PATCH request bodies for write handlers, preventing loopback write validation from deadlocking while still recording exact request evidence

#### Cross-language parity and correctness
- Go MCP tool metadata now carries exact reference `title` plus `readOnlyHint`/`destructiveHint` annotations for all 35 tools; C/Zig/PHP registries use canonical data-type descriptions
- CI now enforces `zig fmt` and syntax-checks generated PHP metadata (`php/metadata.php`) so partial implementations cannot drift formatting or fail only at runtime
- Root `Makefile` now honors the project Python >=3.11 requirement by preferring `py/.venv`/`python3.11` and locating project-local Ruff, instead of silently using an incompatible system Python or missing linter
- Go HTTP transport remains stateless after the mcp-go 1.x upgrade, preserving one-request clients and matching the TypeScript transport behavior
- OAuth form encoding corrected in Go; TypeScript token refresh after a 401 is single-flight and can no longer return the revoked cached token
- Civil-date parsing in TypeScript is UTC-stable and rejects impossible calendar dates; write helpers in Rust/Go/TypeScript/Python validate RFC3339 timestamps, canonical `utc_offset` duration strings, and end-before-start ranges
- Rust nutrition writes now validate meal types and optional start/end timestamps with the same 30-minute default as the other implementations
- Dashboard hydration/nutrition default end times now match their reference durations (1 minute / 30 minutes) instead of a shared 5-minute fallback
- Dashboard write routes validate canonical `utc_offset` duration strings before proxying writes upstream
- Dashboard deployment `.env` generation now reads real credentials from root `.env`/environment (with `health_token.json` fallback) instead of trying to scrape placeholders from `oauth_health.py`; deployment docs cover the required MCP `PUBLIC_HOST` reverse-proxy setting

#### Dashboard rendering
- Astro scoped styles now use `:global()` for runtime-inserted markup, restoring RAW inspector cards, trend insight rows, and HR-zone legends/distribution layout
- The topbar refresh/settings controls are hidden on pages where they are inert; the refresh button remains a compact icon instead of expanding into overlapping text
- Global keyboard shortcuts no longer fire while typing in form controls or while the quick-entry modal is open
- Mobile topbar no longer overflows horizontally: the space-hungry auto-refresh control is hidden on narrow screens while remaining configurable on wider layouts
- Small dynamic card labels remain legible on phones instead of being compressed below browser accessibility guidance
- Initial vital values render directly instead of counting up from zero, keeping the count-up animation only for real subsequent updates; the critical vitals strip is no longer hidden behind a scroll-reveal observer, substantially improving LCP
- Trends/zones range titles and date inputs plus RAW Inspector date defaults now render meaningful initial values server-side instead of waiting for hydration, improving LCP and no-JS/first-paint behavior
- Missing OAuth configuration is rendered before hydration, and upstream-dependent browser requests are skipped in that state instead of producing dozens of guaranteed 5xx console errors; HR Zones, period comparison, and RAW Inspector reads now use the shared typed fetch path (RAW bypasses cache so deletions stay fresh)
- First-render topbar chrome now matches the default Russian document language, the quick-entry button and settings card names are actually localized, and the compact setup warning no longer overflows the mobile topbar
- Trends insights keep valid `list`/`listitem` semantics in loading, empty, and error states; Lighthouse accessibility and best-practices reach 100, with mobile performance around 90 in the unconfigured production build
- Resting-HR/HRV trend charts use scaled value axes so meaningful variation is visible instead of being flattened against a zero baseline
- Sleep-by-night bedtime axes and tooltips preserve minute precision instead of rounding fractional ticks into duplicate midnight labels

- `astro check` (typecheck) failed with 53 TS errors due to unescaped apostrophes in test descriptions (`tests/ui.test.ts`, `tests/store.test.ts`) — quotes escaped, typecheck now clean
- CI: the Dashboard (Astro.js) job now runs `npm run check` in addition to tests and build, so type errors are caught in CI
- Path-injection hardening in all MCP implementations: `data_type`/`data_point_id`/`device_id`/`names` are validated against segment (`[A-Za-z0-9_-]+`) or full `users/{user}/dataTypes/{type}/dataPoints/{id}` resource-name regexes before URL interpolation, mirroring the dashboard's `assertSegment` guard
- Python now loads `.env` via python-dotenv (with a stdlib fallback parser in `oauth_health.py`), matching Rust/Go/Bun behavior
- Python tool errors now set `isError: true` and successful object results carry `structuredContent` — protocol parity with the Rust reference; Go `ok()`/`okResult` and TS `ok()` now emit `structuredContent` too
- TypeScript `--http` mode uses the official `StreamableHTTPServerTransport` (stateless, one transport+server per request) instead of a hand-rolled JSON-RPC handler — SSE, protocol version 2025-11-25, same auth model
- Go: `filter_name`/`page_size`-class params emitted as `integer` where the spec says integer; `body` params match the reference's free-form JSON schema; `names` declares `items: {type: string}`
- Zig: `filter_name` now snake_case (`active_energy_burned`, was kebab-case); build links libc explicitly for Zig 0.16
- `TimeField` serializes as snake_case in the Rust reference (`interval_start`, not `IntervalStart`), matching the other implementations
- Python `delete_by_filter` clears the response cache when some deletions fail, like the other implementations

- `docker-compose.yml` healthcheck used `curl`, which was absent from the runtime image (container stuck "unhealthy")
- `bench/bench.sh` referenced a Go binary path (`target/go-mcp-bench`) that nothing builds — now uses `go/googlehealth-mcp-go`
- `Makefile` `.PHONY` declared a nonexistent `release` target
- `.editorconfig` no longer forces spaces for `*.go` (contradicted gofmt tabs)

#### Pre-publication audit (2026-08-23)
- TypeScript HTTP auth: `timingSafeEqual` crashed with a 500 when a non-ASCII `MCP_API_KEY` was configured (JS length ≠ UTF-8 byte length) — now compares buffer byte lengths and returns 401 on mismatch
- TypeScript and Python HTTP auth accept the `Bearer` scheme case-insensitively per RFC 7235 (`bearer`/`BEARER`)
- `refresh_token.sh`: reads `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` from `.env`, portable `sed` (temp-file + mv, works on macOS BSD sed), `set -euo pipefail`
- Rust: updated transitive `h2` 0.4.15 → 0.4.18 to fix CVE-2025-51797 / CVE-2025-51798 (HTTP/2 CONTINUATION-frame DoS)
- TypeScript HTTP `prompts/list` now declares prompt arguments (parity with Rust); HTTP mode enforces MCP_API_KEY constant-time
- `astrojs/deploy/server-setup.sh` enforces Node ≥ 22.12 (Astro 7 requirement) instead of accepting Node 18+
- `bench/bench.sh`: adds `EXIT` trap so servers are killed on early failure
- `c/README.md` honestly labels the C port as a partial implementation (informational stubs for `today`/`yesterday`/`summary`, empty inputSchemas)
- Docs: corrected stale line counts, overclaimed "read/write for all data types" (only writable types support writes), parity scope (Go/TS/Python full, C/Zig partial)
- `.gitignore` covers `.pytest_cache/`; Dependabot now monitors the root Dockerfile


### Security
- DNS-rebinding protection added/hardened across HTTP implementations: Rust/Go/TypeScript/Python/C/Zig/PHP validate Host before even the unauthenticated `/health` endpoint, and `PUBLIC_HOST` is supported consistently (including C, Zig, and PHP); Rust now uses a custom health handler because the upstream SDK bypasses middleware for health checks
- Idempotency-aware retry behavior in Rust/Go/TypeScript/Python: record-creating POSTs are not blindly replayed after uncertain network/5xx outcomes, while rollup, batch-delete, PATCH, GET, and OAuth-only retry paths remain retryable
- Dashboard browser cross-site mutation protection for unauthenticated `/api/*` writes via Fetch Metadata/Origin validation, with regression tests
- `MCP_API_KEY` is now **required** in HTTP mode for all implementations — the `change-me` fallback is removed and servers exit(1) if the key is missing (Rust, Go, TypeScript, Python)
- TypeScript HTTP mode now validates the API key with `crypto.timingSafeEqual` (constant-time); Python HTTP mode authenticates via Starlette middleware with `hmac.compare_digest`
- `docker-compose.yml` no longer substitutes a default `MCP_API_KEY`
- Added `.dockerignore` files so local `.env`/token files are never baked into Docker images

### Changed
- Astro dashboard dependencies updated (Astro 7.5.3, Node adapter 11.2.2, Vitest 4, type tooling); transitive `svgo` CSS-parser advisories are eliminated with npm overrides (`npm audit` reports zero vulnerabilities)
- Python implementation requires MCP SDK 2.x (`mcp>=2.0.0`); declared `starlette` and `uvicorn` dependencies explicitly
- **Python package renamed `src` → `google_health_mcp`** — entry point is now `google_health_mcp.server:main`; `pip install -e py/` no longer installs a top-level `src` module; `mcp-types` dependency dropped in favor of `mcp.types`
- Go MCP SDK updated 0.57.0 → 1.10.0 with `x/text` 0.41.0; `govulncheck` reports zero vulnerabilities at both module and symbol scan levels
- Go implementation now carries package/file/function documentation for auth invariants, transport security, handler responsibilities, filters, writes, deletes, summaries, and analytics; its README documents stateless HTTP and deployment security
- Rust dependency tree refreshed to current semver-compatible versions (MCP SDK 1.1.1, tokio 1.55, serde_json 1.0.157, rustls 0.23.49); `cargo audit` reports zero vulnerabilities
- Rust reference implementation now carries module/struct/helper Rustdoc for the security, retry, validation, transport, summary, and schema-generation invariants; `Cargo.toml` declares the accurate Rust 1.89 MSRV
- TypeScript MCP SDK updated to 1.32.3 with a fully refreshed Bun lockfile; `bun audit` reports zero vulnerabilities (including transitive Express/Hono/zod/cross-spawn fixes)
- TypeScript implementation now carries module/class/helper documentation for OAuth retry, stateless HTTP, validation, registry, analytics, and summary invariants; its README was expanded into a complete setup/security/development guide
- Python implementation now has module/function docstrings and dataclass field documentation across server, auth, tools, and type registry; its README was corrected and expanded into a complete setup/security/development guide
- C partial implementation now serves exact canonical metadata for its 15 implemented tools, implements advertised list/get/write/export arguments, exposes resources/prompts discovery, returns structured MCP results, and no longer blindly retries non-idempotent create POSTs
- Zig partial implementation now mirrors the same canonical metadata, implemented-argument behavior, resources/prompts discovery, structured MCP results, and non-idempotent create-POST retry discipline, with expanded low-level implementation comments
- PHP partial implementation now also serves canonical metadata for implemented tools, implements advertised list/get/write/export arguments, exposes resources/prompts discovery, returns structured MCP results, validates write timestamps/offsets, and avoids non-idempotent create-POST replay
- Dashboard documentation now includes a dedicated architecture/security maintenance guide plus explicit documentation-asset policy, with additional top-level comments for shared navigation and raw inspector entry points
- Fixed mobile RAW Inspector horizontal overflow caused by intrinsic `<select>` width from long data-type option labels
- Fixed direct-push CI security scan permissions so `rustsec/audit-check` can publish its check-run result on `main`
- C now implements the reference-compatible `today`/`yesterday`/`summary` multi-metric fan-out sequentially, including rollup, daily aggregate, sample, sleep, exercise, and activity-level extraction plus per-metric `_errors` isolation
- Zig now implements the same reference-compatible daily-summary fan-out sequentially, with explicit arena-bound JSON construction and server-local date handling
- PHP now implements the same reference-compatible daily-summary fan-out sequentially, preserving per-metric `_errors` isolation and strict date validation
- Removed unused `zod` dependency from the TypeScript implementation
- Root `Dockerfile` builder pinned to `rust:1.97-slim-bookworm`; runtime image gains `curl` so the compose healthcheck works, and now runs as a non-root `gh` user
- Dashboard middleware: hashed `/_astro/*` build assets get `Cache-Control: public, max-age=31536000, immutable` instead of `no-store`
- CI/release Go toolchain pin updated 1.23 → 1.26.12 to match `go.mod` and pick up net/http / crypto/x509 security fixes
- CI: added clippy (`-D warnings`) + `cargo fmt --check`, `gofmt`/`go vet`, `ruff`, a cross-language `parity` job, C/Zig builds, Docker build jobs for the MCP server and dashboard, a Go HTTP-mode smoke test, and blocking security scans (cargo audit, govulncheck, pip-audit, npm audit, Bun audit)
- Release: multi-arch Rust binaries (linux amd64/arm64, macOS amd64/arm64, windows amd64) + Go binaries for 5 targets, SHA256SUMS, and a multi-arch GHCR image with SBOM/provenance attestations
- Docs: corrected stale claims — dashboard is read+write (write/patch/delete API + Quick Entry UI) with 4 pages, Zig PoC lists 10 tools but only 3 are implemented, Node ≥ 22.12 for Astro 7, Rust 1.89+, Go 1.26.12+

## [0.2.0] - 2026-08-09

### Added

#### Core Server (Rust reference implementation)
- 35 MCP tools covering all Google Health API v4 operations
- 39 data types with full metadata registry (category, filter syntax, page limits, rollup ranges)
- 4 MCP resources (profile, settings, devices, daily summary template)
- 3 MCP prompts (weekly review, sleep analysis, workout summary)
- OAuth2 token refresh with single-flight gate and exponential backoff retry
- In-memory response cache with 120s TTL, cleared on writes
- Structured error recovery with actionable `next_steps` for common API errors
- `structuredContent` in MCP responses for programmatic consumption
- Tool annotations (`readOnlyHint`, `destructiveHint`) for client safety

#### Multi-Language Implementations
- **Go** — Full parity (35 tools, 39 types, auth, cache, summary)
- **TypeScript (Bun)** — Full parity (35 tools, 39 types, auth, cache, summary)
- **Python** — Full parity (35 tools, 39 types, auth, cache, summary, JSON schemas)
- **C** — Partial (15 tools, 39 types, stdio mode)
- **Zig** — PoC (10 tools, 39 types, stdio mode)

#### Web Dashboard (Astro.js)
- Read-only dashboard for all 39 Google Health data types
- Vitals feed with sparklines and daily deltas
- Activity ring, heart rate zones, sleep hypnogram
- Weight/HRV/SpO2 trends over 7/30/90 days
- Exercise cards with detailed metrics
- Device status and battery monitoring
- Auto-refresh every 60 seconds
- Server-side API proxy to Google Health API v4

#### Documentation
- `START.md` — Comprehensive setup guide for LLMs and developers
- `README.md` — Project overview with implementation comparison
- `ARCHITECTURE.md` — System architecture and data flow
- `SECURITY.md` — Security policy and best practices
- `CONTRIBUTING.md` — Contribution guidelines
- Per-implementation READMEs (Go, TypeScript, Python, C, Zig, Astro.js)
- `.env.example` files for all implementations

#### Infrastructure
- GitHub Actions CI for Rust, Go, TypeScript, Python, and Astro.js
- MIT License
- `.gitignore` covering secrets, build artifacts, IDE files
- Benchmark script (Rust vs Go)

### Security

- All OAuth credentials use environment variables (never hardcoded)
- SSL verification enabled in all OAuth flows
- Constant-time API key comparison in HTTP mode
- `.env`, `health_token.json`, `raw_api_responses.json` excluded from git
