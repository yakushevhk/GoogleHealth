# Competitive and Official API Gap Analysis

**Audit date:** 2026-12-24 (Australia/Sydney)  
**Repository baseline audited:** `dc8d5ee1013202eed70c84698347c12cbde7860a` — 35 MCP tools, 39 catalogued Google Health data types, Rust/Go/TypeScript/Python parity, C/Zig/PHP core subset, Astro dashboard, flexible date ranges. The “this repo” rows below describe that baseline; the remediation section at the end records the post-change state.  
**Method:** public README/source inspection, GitHub repository metadata, and official Google Health documentation. No private code, credentials, health records, or undocumented endpoints were used. Feature statements copied from competitor READMEs are marked as project claims; statements inferred from checked-in source are marked as source inspection.

This document is a snapshot of what motivated the implementation work in this repository. It is not a ranking and does not imply live-account verification for any project, including this one.

## Official Google Health API state

Sources checked on 2026-12-24:

| Document | URL | Official page date observed |
|---|---|---:|
| Data types | <https://developers.google.com/health/data-types> | Last updated 2026-12-17 UTC |
| Release notes | <https://developers.google.com/health/release-notes> | Last updated 2026-12-16 UTC |
| OAuth scopes | <https://developers.google.com/health/scopes> | Last updated 2026-11-10 UTC |
| Historical endpoints/pagination | <https://developers.google.com/health/endpoints> | Last updated 2026-10-05 UTC |
| Aggregation | <https://developers.google.com/health/aggregate-data> | Last updated 2026-12-01 UTC |
| Quotas and rate limits | <https://developers.google.com/health/rate-limits> | Last updated 2026-11-16 UTC |
| Error catalog | <https://developers.google.com/health/reference/rest/v4/errors> | checked 2026-12-24 |
| Filter data | <https://developers.google.com/health/filters> | checked 2026-12-24 |
| Developer MCP server | <https://developers.google.com/health/mcp> | published 2026-11-19 in search metadata |

### Material official facts

- The official data-type table parsed on the audit date contains **50 data types**, not 39.
- Seven are marked **v4beta**: `heart-rate-notification`, `mindfulness-session`, `running-vertical-oscillation`, `skin-temperature-sensors`, `speed`, `step-cadence`, and `stride-length`.
- Four write-only types are stable v4 write surfaces: `menstrual-period`, `moods`, `ovulation-test`, and `symptoms`.
- `mindfulness-session` has conditional field access: `.mindfulness.readonly` is required, while `.health_metrics_and_measurements.readonly` additionally allows `heartRateSummary` to be populated.
- The 2026-12-03 release notes added v4beta read-only support for the six new activity/vitals/mindfulness types and introduced `.mindfulness.readonly`.
- The 2026-12-02 release notes added `nextPageToken` pagination to `dailyRollUp`; default/maximum page size is 14 for `calories-in-heart-rate-zone`, `heart-rate`, `active-minutes`, and `total-calories`, and 90 for other supported types.
- Rollup range limits are 14 days for `calories-in-heart-rate-zone`, `heart-rate`, `active-minutes`, and `total-calories`; 90 days for other rollup-capable types. Longer history must be chunked.
- `rollUp` uses physical UTC time and `windowSize` (minimum `1s`); `dailyRollUp` uses closed-open civil-time ranges and handles DST/travel through the UTC offsets recorded with data points.
- List filters follow AIP-160, must be URL-encoded, use snake_case filter identifiers, and must not mix physical and civil time restrictions.
- Official rate-limit guidance says to retry `429 RESOURCE_EXHAUSTED`, `503 UNAVAILABLE`, and `504 DEADLINE_EXCEEDED` with exponential backoff **and random jitter**. Defaults documented are 300 requests/minute per user, 120,000/minute per project, and 86.4M/day per project.
- Data-source-family filtering was extended in October 2026. `list` supports `dataSourceFamily` for all types except `sleep`, `food`, and `food-measurement-unit`; `list`, `reconcile`, `rollUp`, and `dailyRollUp` support `users/me/dataSourceFamilies/self-sources` for data written by the calling client.
- Google also operates a **Developer documentation MCP server** at `https://healthdevelopers.googleapis.com/mcp`. It exposes `search_health_docs` and `get_health_docs` for documentation retrieval only; it is not a user-health-data MCP server and therefore is not a direct competitor.

### Official operation deltas found in the baseline registry

The baseline `spec/data-types.json` had these incorrect capability bits before remediation:

| Type | Incorrect baseline metadata | Official operations observed |
|---|---|---|
| `activity-level` | marked rollup/dailyRollup-capable | `list`, `reconcile` only |
| `body-fat` | marked non-writable | also `create`, `update`, `batchDelete` |
| `electrocardiogram` | marked reconcilable | `list` only |
| `floors` | marked non-reconcilable | `reconcile`, `rollup`, `dailyRollup` |
| `height` | marked non-writable | also `create`, `update`, `batchDelete` |
| `irregular-rhythm-notification` | marked reconcilable | `list` only |

The baseline was also missing these 11 official types: `heart-rate-notification`, `menstrual-period`, `mindfulness-session`, `moods`, `ovulation-test`, `running-vertical-oscillation`, `skin-temperature-sensors`, `speed`, `step-cadence`, `stride-length`, and `symptoms`.

## Public alternatives surveyed

GitHub metadata below was queried on 2026-12-24. Stars are popularity signals only, not quality measurements.

| Project | Last push observed | License | Stars | Architecture / factual state |
|---|---:|---|---:|---|
| [davidmosiah/google-health-mcp](https://github.com/davidmosiah/google-health-mcp) | 2026-12-24 | MIT | 95 | TypeScript local-first Google Health API v4 connector. Source inspection: 39-type catalog, stdio default, optional loopback-only stateless HTTP, npm CLI, OAuth helper, privacy/cache/status/doctor surfaces, many smoke tests, beta positioning. |
| [BerkKilicoglu/google-health-fitbit-mcp](https://github.com/BerkKilicoglu/google-health-fitbit-mcp) | 2026-08-04 | MIT | 21 | TypeScript local-first connector with guided `npx` setup/auth/checkup. Source inspection: 39-type catalog and read-oriented tools; project claims token-local operation and write safety gates. |
| [priyanshuchawda/google-health-mcp](https://github.com/priyanshuchawda/google-health-mcp) | 2026-12-11 | MIT | 0 | TypeScript local stdio plus optional privately authenticated Cloudflare Worker. README/source: generated capability snapshot of 44 catalog entries, generic operation-aware data tool, schema introspection, freshness, summaries up to 31 dates, validated writes, explicit-delete confirmation, optional MCP dashboard app. npm package prepared but README says not yet published. |
| [amitray007/mcp-google-health](https://github.com/amitray007/mcp-google-health) | 2026-11-10 | MIT | 1 | Shared language-neutral spec interpreted by TypeScript/npm and Python/PyPI packages. README: 47 catalog entries including v4beta skin temperature and daily personal ranges; devices, TCX export, profile/settings, writes; fake-upstream cross-language conformance/e2e. Audit comparison: its 47 include 3 entries not present as standalone rows in the official table (`basal-energy-burned`, two personal-range entries) and omit the 6 types added in December 2026. |
| [detarus/fitbit-mcp](https://github.com/detarus/fitbit-mcp) | 2026-10-17 | Apache-2.0 | 0 | TypeScript alpha.4 prerelease. README: synthetic demo, PKCE/state OAuth loopback, immutable meal/water previews, explicit commits, duplicate protection, interrupted-write reconciliation. Explicitly says real-account validation pending and no npm publication. |
| [pranshavpatel/fitbit-mcp](https://github.com/pranshavpatel/fitbit-mcp) | 2026-12-11 | MIT | 0 | Python local read-only MCP plus local SQLite import/sync and `fitdash` terminal/phone dashboard. README claims `.readonly` scopes, GET-only remote calls, parameterized SQL, redacted logs, 13 tools, 720+ synthetic tests, model-driven MCP evals and CI on macOS/Ubuntu. Strong analytics UX, but architecturally a local analytics product rather than a thin complete Google Health API connector. |
| [weissmike/health-connect-mcp](https://github.com/weissmike/health-connect-mcp) | 2026-11-09 | MIT | 0 | Read-only Cloudflare Worker/D1 MCP for Android Health Connect. Not a Google Health cloud API competitor: Health Connect is on-device and a phone sync app must push records into the user's Cloudflare account. Useful security lesson: separate ingest and owner tokens. |
| [lorenzomp7/HealthConnectClaude](https://github.com/lorenzomp7/HealthConnectClaude) | 2026-12-21 | no license detected | 5 | Kotlin Android app plus Cloudflare server for Android Health Connect. Architecturally different; not a Google Health cloud API implementation. No license means no reusable code/materials. |
| [tachibanayu24/fitbit-googlehealth-mcp](https://github.com/tachibanayu24/fitbit-googlehealth-mcp) | 2026-05-31 | MIT | 4 | TypeScript Fitbit-era MCP with provider-migration plans. Not evidence of current Google Health API v4 completeness. |
| [partymola/fitbit-mcp](https://github.com/partymola/fitbit-mcp) | 2026-08-31 | GPL-3.0 | 2 | Archived/retired legacy Fitbit Web API project. Its retirement note cites the Fitbit Web API shutdown date; not a current target. |
| [davidmosiah/fitbit-mcp](https://github.com/davidmosiah/fitbit-mcp) | 2026-12-24 | MIT | 5 | Legacy Fitbit Web API connector with migration-risk positioning; relevant mainly for migration UX and maintenance signals. |

## Capability comparison matrix

Legend: **yes** = directly observed in public source or clearly implemented in this repository; **partial** = implemented with material limits; **claim** = project documentation claim not independently live-verified; **no** = absent in inspected source/README; **n/a** = different architecture.

| Capability | This repo baseline | davidmosiah google-health | BerkKilicoglu | priyanshuchawda | amitray007 | pranshavpatel |
|---|---|---|---|---|---|---|
| Official data-type catalog size | 39 baseline; **50 after remediation** | 39 | 39 | 44 | 47 nominal; 44 current official rows after adjusting extras/omissions | n/a analytics model |
| v4beta routing | no baseline; **yes after remediation** | no | no | yes (source/docs) | yes (spec) | n/a |
| Read list/get/reconcile/rollup coverage | broad generic coverage | broad read coverage | broad read coverage | broad operation-aware generic tool | broad generic tools | selected imported/query data |
| Devices/profile/settings | yes | profile/settings; no paired-device tools observed | partial | yes | yes | no / not central |
| TCX export | yes | no dedicated export observed | no dedicated export observed | yes | yes | export from local DB, not same API surface |
| Webhook administration | no | no | no | optional local/project-admin tools | intentionally omitted | no |
| OAuth setup UX | manual helper script baseline; **read-only PKCE/state helper after remediation** | guided CLI, doctor, headless/manual auth | one-command setup/auth/checkup | explicit terminal authorization, doctor, read/write scope split | `auth` CLI with PKCE and `--write` | read-only local setup |
| OAuth PKCE/state in helper | no baseline; **yes after remediation** | yes (project claim/source) | yes (project claim/source) | yes | yes | yes (read-only flow) |
| Read-only default | no baseline; **yes after remediation** | yes | yes | yes | yes | yes |
| Write support | generic + typed helpers + dry-run | nutrition write gated/opt-in; most surface read-oriented | read-oriented | validated create/update/delete and workout helper | broad write/edit/delete tools | no upstream writes; local-only imports |
| Explicit write/delete confirmation | dry-run baseline; **process opt-in + confirm_write after remediation** | gated writes | gated writes | delete confirmation; validated forms | destructive annotations, not strong confirmation | consented local delete flow |
| Retry/rate-limit behavior | bounded backoff baseline; **jitter + Retry-After after remediation** | retry/cache implementation and tests observed | partial | client implementation/tests | package behavior not fully audited | local DB minimizes upstream calls |
| Pagination | exposed page token; rollup pagination input present | bounded pages | bounded pages | pagination-aware | spec-driven pagination | local DB pagination/export |
| Rollup range validation | documented baseline; **client-enforced after remediation** | confirmed caps for selected types | partial | bounded window splitting | schema/spec bounded inputs | n/a |
| Data-source-family filtering | reconcile/rollup baseline; **list/reconcile/rollup after remediation** | yes in relevant queries | yes in relevant queries | yes | yes | n/a |
| Local cache/offline analytics | short in-process cache only | cache/status/privacy cache | cache/status | remote preference KV only, no health-record cache | no central cache observed | strong SQLite full-history cache |
| Dashboard | Astro desktop/mobile web dashboard | no full dashboard observed | no full dashboard observed | optional ChatGPT MCP dashboard | no | strong terminal/phone dashboard |
| Language implementations | Rust/Go/TS/Python full + C/Zig/PHP core | TypeScript | TypeScript | TypeScript | TypeScript + Python spec parity | Python |
| Packaging/install | source build; no published npm/PyPI/crate verified | published npm package | published npm package | package prepared, not published per README | npm + PyPI claims | source/uv install |
| Tests/conformance | language tests + static parity + 352 dashboard tests | many smoke/type/contract tests | fewer public tests/workflows observed | unit/integration/browser tests | spec conformance + fake-upstream e2e | very large synthetic/eval suite claim |
| Live-account verification | not available in audit environment | coverage/proof-loop solicited; no public complete proof assumed | unclear | real use not independently verified | not independently verified | real model/eval on synthetic data; account setup separate |

## Gap analysis for this repository

### Critical product/API gaps

1. **Official catalog drift:** baseline covered 39/50 official rows and had six incorrect capability bits. This is the largest factual parity gap versus both the official API and newer competitors.
2. **No v4beta channel selection:** beta-only types cannot be accessed correctly through a hardcoded `/v4` path.
3. **OAuth helper violates least-privilege setup UX:** it requested read and write scopes together and lacked PKCE/state. Competitors consistently present read-only auth as the default and write consent as an explicit opt-in.
4. **Mutation safety is weaker than the safest competitors:** dry-run exists, but write tools do not require an explicit confirmation input/token, and destructive filter deletion is only one tool call away.
5. **Retry implementation misses random jitter:** official guidance explicitly requires randomized backoff for 429/503/504/transient failures.
6. **Direct rollup boundary validation is incomplete:** descriptions document 14/90-day rules, but the MCP tools did not consistently enforce end-after-start, positive windows, or `windowSizeDays * pageSize` limits before sending requests upstream.
7. **`list_data_points` lacked `data_source_family`:** official list filtering now supports data source families except for documented exclusions; reconcile/rollup tools already exposed the parameter.
8. **Behavioral cross-language conformance is shallower than the strongest spec-driven competitor:** static metadata parity is strong, but Amit Ray's project demonstrates fake-upstream request/validation/error conformance across languages. This repository can close that gap with implementation-neutral contract tests.
9. **Installation remains source-first:** leading competitors provide `npx`/`uvx` or guided setup. This repository cannot honestly claim equivalent one-command installation until packages or signed release binaries are published.
10. **No offline health-record store:** local SQLite analytics in `pranshavpatel/fitbit-mcp` support much richer historical analysis and fewer upstream calls. This is a deliberate architectural difference, not automatically a defect; the current repository is a thin API connector plus dashboard.

### Strengths relative to surveyed alternatives

- Broadest implementation-language surface among direct Google Health cloud API projects: Rust, Go, TypeScript, Python, plus C/Zig/PHP core subsets.
- Real desktop/mobile web dashboard with screenshot harness, accessibility checks, i18n, privacy mode, flexible day/week/preset/custom ranges, and raw inspector.
- Strong transport/security baseline: stdio plus HTTP, required API key for HTTP, constant-time key comparison, Host/DNS-rebinding protections, CSRF/Fetch Metadata protections in dashboard mutations.
- Write helpers already validate basic ranges/timestamps and expose dry-run output.
- Documented response cache and bounded non-idempotent write retry policy.
- Multi-language generated spec snapshots and parity checker already exist, providing a foundation for stronger behavioral conformance.

### Non-goals / careful interpretations

- The official Developer MCP server is documentation retrieval infrastructure, not a user-health-data server. It should be cited as an official MCP interoperability reference, not treated as a feature competitor.
- Android Health Connect projects require a phone ingestion pipeline because Health Connect has no cloud API. They are relevant for UX/security ideas but cannot be compared one-to-one on Google Health API coverage.
- Stars, README claims, and test-count claims are not proof of correctness. No project in this analysis was live-verified against a real Google Health account during this audit.
- This repository intentionally avoids raw free-form SQL and avoids storing private health history locally by default. Any future cache/database feature must remain opt-in and encrypted/permission-protected.

## Remediation priorities derived from the matrix

1. Update the canonical data-type registry to all 50 official rows, exact operations, scopes, record kinds, v4beta routing, and corrected page/range metadata; port through every implementation and generated document.
2. Add API-version-aware request construction and tests proving beta types use `/v4beta` while stable types use `/v4`.
3. Harden OAuth bootstrap: read-only scopes by default, `--write` opt-in, PKCE S256, state validation, loopback IP, 0600/0700 local storage, and clear scope/refresh expiry documentation.
4. Require explicit confirmation for mutating MCP calls while retaining dry-run previews; make destructive operations especially explicit.
5. Add jittered retries and boundary validation for rollup/dailyRollUp inputs across all full implementations.
6. Add `data_source_family` to list operations and document `self-sources`.
7. Add reproducible fake-upstream conformance cases and benchmark scripts so cross-language behavior and performance claims are evidence-based.
8. Improve setup documentation toward one-command installation, while honestly marking package publication/live upstream verification limitations until they are actually solved.
9. Keep dashboard updates secondary to API correctness: expose new types generically without inventing unsupported metrics or goals.

## Implemented remediation state (2026-12-24)

The following baseline gaps were closed in the working tree after the audit:

- Canonical registry expanded from 39 to 50 official rows, including all seven v4beta types and four stable write-only types.
- Capability metadata now carries official operations, record type, OAuth scopes, key response fields, range/page caps, and per-type API channel.
- Rust, Go, TypeScript, Python, C, Zig, and PHP all expose the same 50-type metadata catalog; full implementations expose identical canonical MCP metadata.
- Dynamic data-point endpoints select `/v4` or `/v4beta` per type in Rust, Go, TypeScript, Python, and the implemented dynamic read paths of C/Zig/PHP.
- `list_data_points` now accepts `data_source_family`; list/reconcile/rollup inputs are consistently exposed. Full implementations validate the required full resource URI form and reject the documented `sleep`/`food`/`food-measurement-unit` list exclusions before upstream calls.
- Typed write helpers were corrected against current discovery schemas: exercise writes include required `displayName`/`metricsSummary` structure with optional raw `MetricsSummary`; nutrition accepts a complete raw `FoodServing` object and validates its required `foodMeasurementUnit` string instead of inventing undocumented unit resource IDs.
- `mindfulness-session` is now treated as a civil-start session in filters and incremental sync. Filter validation rejects wrong time-field families, sleep keeps the documented `OR` exception, and `dataSourceFamily` accepts either `me` or the numeric Health User ID.
- Sleep-metric metadata now carries official minimum-duration, primary-sleep, sparse-sample, respiratory end-boundary, and UTC-date caveats.
- Full implementations now validate unsupported operations, filter shape/prefix/operator/time-model misuse, page caps, rollup ranges, positive windows, civil-date ordering, and `windowSizeDays * pageSize` before upstream calls.
- Mutating MCP tools require `GOOGLE_HEALTH_ENABLE_WRITES=true` plus `confirm_write=true`; `dry_run=true` remains a safe preview path. This includes the `add_weight_sample` write helper implemented by the C/Zig/PHP core subsets. Generic and typed nutrition/hydration writes now use the schema-accurate amount, food, energy, and nutrient fields; typed nutrition accepts a complete raw `FoodServing` object instead of inventing undocumented measurement-unit resource IDs.
- OAuth bootstrap is read-only by default, PKCE S256/state-protected, loopback-only, token-file mode `0600`, and write scopes require `--write`.
- Retries now use bounded exponential backoff with random jitter and honor capped integer `Retry-After` hints.
- A synthetic behavioral conformance harness now proves identical hydration/nutrition dry-run payload construction, default write rejection, and 14-day boundary rejection across Rust, Go, TypeScript, and Python without contacting upstream.
- Dashboard mutation routes require explicit JSON `confirm:true`; beta data types route through `/v4beta`; the RAW inspector exposes all currently listable official types; dashboard sample filters were corrected to the official physical-time semantics.
- Incremental sync filters are registry-driven in all four full implementations, so newly catalogued beta sample types automatically use `sample_time.physical_time` rather than falling back to interval filters.

Remaining unclosed gaps from the matrix are unchanged: no published `npx`/`uvx`/crate package verified, no local encrypted health-record database, no live-account verification in this credential-free environment, and no webhook administration surface. Dashboard day-level `daily-oxygen-saturation` still follows the API UTC-date key rather than deriving local wake-date alignment from sleep records; the caveat is exposed in type metadata. Broader fake-upstream HTTP conformance for every endpoint/error class remains follow-up hardening; the current synthetic harness covers representative write construction and validation.


## Local validation evidence for the remediation tree

All checks below use synthetic credentials/data only; none proves live Google upstream behavior.

| Area | Result observed on 2026-12-24 |
|---|---|
| Static cross-language parity | `scripts/check-parity.py`: 7/7 implementations conformant; full implementations 35 tools/50 types, partial C/Zig/PHP 15 tools/50 types |
| Rust | fmt, clippy `-D warnings`, release build, 24/24 unit tests |
| TypeScript | `tsc --noEmit`, 32/32 Bun tests |
| Go | gofmt, vet, tests, release binary build |
| Python | 23/23 unittest tests; Ruff clean for package/scripts/OAuth helper |
| C/Zig/PHP | C build, Zig fmt/build, PHP lint; synthetic write-gate/dry-run behavioral checks pass |
| Behavioral conformance | hydration/nutrition/exercise dry-run equality, staged write rejection, 14-day boundary rejection, and data-source-family URI/exclusion validation across Rust/Go/TypeScript/Python plus representative partial write gates |
| HTTP transport | Streamable HTTP initialize, missing/wrong bearer rejection, and evil Host rejection across Rust/Go/TypeScript/Python |
| Dashboard | Astro check 0 errors/warnings/hints, 366 passed + 10 skipped tests, production build |
| Synthetic browser smoke | desktop/mobile Overview/Trends/Zones/RAW Inspector: no browser exceptions, console errors, HTTP >=400, horizontal overflow, missing content, or stuck OAuth guard; CLS threshold <=0.1 enforced |
| Docker | root Rust MCP image and dashboard image build successfully |
| Dependency scans | govulncheck, pip-audit, npm audit, and Bun audit clean; cargo audit reports only the known unmaintained `chrono` advisory with no fixed upgrade available at audit time |
| Secret scan | zero non-placeholder secret-like hits in tracked/untracked non-ignored files and zero definitive token/key hits in git history |

## License and reuse note

All surveyed implementation licenses were respected. This analysis uses factual feature comparison only. No competitor source code, images, documentation text, closed materials, credentials, or user health data are copied into this repository. MIT/Apache notices apply only if future code reuse is explicitly chosen; the remediation work is implemented independently.
