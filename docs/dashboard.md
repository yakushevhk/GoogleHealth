# Dashboard Architecture and Maintenance Guide

The `astrojs/` application is a standalone server-rendered health dashboard. It does not depend on any MCP server process; it proxies Google Health API v4 directly from server-side Astro routes.

## Request flow

1. The browser loads an Astro page (`/`, `/trends`, `/zones`, or `/inspector`).
2. Client-side TypeScript islands call same-origin `/api/*` routes.
3. Server routes validate inputs, resolve OAuth credentials, and call Google Health API v4.
4. Read responses pass through a short in-memory TTL cache; writes invalidate that cache.
5. Responses return JSON to the browser with redacted errors and security headers.

OAuth tokens never cross the browser boundary. The browser only sees derived health data, never refresh or access tokens.

## Main layers

| Layer | Files | Responsibility |
|-------|-------|----------------|
| Pages | `src/pages/*.astro` | route composition, metadata, initial shell |
| Visual islands | `src/components/*.astro` | cards, charts, controls, progressive enhancement |
| Client state | `src/lib/store.ts`, `ui.ts` | one summary request per date, cross-card coordination |
| API client | `src/lib/gh-client.ts` | OAuth refresh, bounded upstream calls, redacted errors |
| Data shaping | `filters.ts`, `extract.ts`, `summary.ts`, `stats.ts` | type-specific filters, response extraction, analytics |
| Server hardening | `middleware.ts`, `csrf.ts`, `privacy.ts` | security headers, cross-site mutation defense, log redaction |
| Cache | `cache.ts` | TTL, LRU, single-flight upstream de-duplication |
| Production entry | `server.mjs` | compression around Astro's static+SSR handler |

## Security model

The dashboard intentionally has no built-in user authentication. Safe deployment therefore depends on network placement:

- development binds to loopback by default;
- production should sit behind a reverse proxy with authentication, for example nginx Basic Auth;
- mutating browser requests are additionally screened using Fetch Metadata and Origin checks;
- CSP denies framing/plugins and restricts scripts/connect sources to the application itself;
- server logs allow only a small query-parameter allowlist and redact token-like values.

Do not expose the raw Node port directly to the public internet.

## UI/data invariants

- Empty sections are hidden rather than rendered as broken charts.
- A failed switch to a different date must clear the prior summary so cards do not display stale data under the new date.
- Same-date refreshes after writes must not be lost behind an older in-flight response.
- Charts must tolerate sparse Google Health data: some metrics are daily, some interval-based, and some appear only after specific devices are paired.
- Client-side navigation shortcuts and auto-refresh must coordinate through the shared summary store rather than each card fetching independently.

## Flexible range contract

History/sample/list/insights routes use `src/lib/date-range.ts` rather than local
ad-hoc parsing. Supported inputs are `days`, `weeks`, inclusive
`startDate`/`endDate`, and calendar presets (`this-week`, `last-month`, `30d`,
and related values). All are capped at 180 days and validated before upstream
authentication or network work, which keeps malformed input deterministic and
inexpensive. Routes return inclusive display dates and use `endExclusive`
internally because Google list/rollup filters use `[start, end)`.

## Extending the dashboard

When adding a data type or metric:

1. Extend `src/lib/gh-types.ts` and type-specific extraction helpers first.
2. Add or reuse a filter builder in `src/lib/filters.ts`; do not interpolate unvalidated resource names.
3. Add a server route only when the metric cannot be derived from existing summary/history/sample endpoints.
4. Render missing values as `—` and hide the section when no data exists.
5. Add focused unit tests for filter and extraction behavior before visual tuning.
6. Check desktop and mobile layouts; chart resize and skeleton states are part of the feature.

## Validation


`node scripts/capture-dashboard-screenshots.mjs` is also the deterministic browser smoke harness: it intercepts same-origin API calls with synthetic fixtures, validates console/runtime/HTTP failures, horizontal overflow, meaningful render output, absence of the unconfigured OAuth guard, and Cumulative Layout Shift (`<= 0.1`) on desktop and mobile captures.

```bash
cd astrojs
npm run check
npm test
npm run build
```

For security-sensitive middleware/cache/client changes, also inspect server logs for redaction and verify browser requests on desktop and mobile widths.
