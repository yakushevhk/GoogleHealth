# Health Canvas redesign validation

Date: 2026-12-24. Scope: Astro dashboard presentation, dashboard-local rendering correctness, and deterministic synthetic demo evidence only. MCP tools, OAuth architecture, SDK implementations, transports, backend APIs, and public release packaging were not rewritten.

All screenshots and the walkthrough use fictional data from `demo/synthetic-fixtures.json` and `scripts/mock-google-health.py`. They are not patient data and are not evidence that live Google Health upstream behavior was verified.

## References used as design inspiration

- Google Health app announcement: Today/Fitness/Sleep/Health organization, quick metrics, connected-source and privacy framing — <https://blog.google/products-and-platforms/products/google-health/google-health-app/>
- Fitbit redesign announcement: simpler consumer navigation, customizable stats, consistent charts and Material visual language — <https://blog.google/products-and-platforms/devices/fitbit/introducing-the-all-new-fitbit-app/>
- Material 3 color roles: paired container/on-container and surface roles — <https://m3.material.io/styles/color/the-color-system/>

These sources informed information architecture and accessible color-role use. No proprietary logo, illustration, photograph, copy text, or brand asset was copied. The project remains an independent open-source dashboard.

## Implemented interface

| Area | Result |
|---|---|
| Navigation | Desktop left rail and mobile bottom navigation: Today, Fitness, Sleep, Health; Settings/privacy remains reachable |
| Today | Asymmetric bento: activity hero with actual steps, distance, and sourced seven-day sparkline beside a sleep-duration glance; compact secondary activity/heart/distance/workout tiles; no duplicated steps hero/observer |
| Fitness | Recorded workouts, duration-first hierarchy, source-reported distance/calorie estimates when present, steps trend, day/week/month range, collapsible recap |
| Sleep | Prominent duration, bedtime/wake/awake/nights facts, full-width deep/light/REM/awake hypnogram, secondary nightly duration chart, exact keyboard/hover values, table fallback; no score or medical judgment |
| Health | Compact resting HR/HRV/SpO₂/weight cards only when returned; wrapping metric selector, drill-in chart, missing/partial-day reporting, source/completeness panel, collapsible recap |
| Settings | Connection facts, read-only/write-gate privacy notes, links to legacy overview, Trends, Zones and RAW Inspector |
| Existing views | `/legacy`, `/trends`, `/zones`, `/inspector` remain reachable inside the new shell; write modal and existing mutation confirmations remain intact |
| State handling | Loading skeletons, explicit empty/no-data state, numeric zero distinct from missing, setup state, failed/disconnected API state with retry, partial metric failure flags |
| Accessibility | Skip links, semantic heading order, radio keyboard arrows, focus-visible controls, 44px mobile targets, chart data tables, non-color stage labels, exact SVG point/segment focus values, reduced-motion handling, safe-area padding |
| Date behavior | Selected date persists in the URL and across consumer navigation; browser-local rendering is differentiated from source UTC offsets; stale asynchronous responses are sequence-guarded so an older date cannot overwrite a newer selection |
| Localization | Consumer page headings, primary labels, range tabs, chart instructions, sleep stages, facts, and main data labels honor the English/Russian dashboard locale; advanced legacy/diagnostic surfaces remain existing English/legacy chrome |

## Design critique iterations

| Iteration | Concrete findings | Fixes validated in browser |
|---|---|---|
| 1 | Initial pass still had admin-like black/brutalist controls, duplicated `+` in quick-add, imprecise chart ticks, truncated source freshness, and only a duration-composition fallback for sleep | Token-driven buttons/modal/popover, single SVG plus, exact nice-axis ticks, wrapped source freshness, deterministic timed synthetic hypnogram |
| 2 | Blank legacy/advanced routes in the new grid shell, guaranteed `activity-level` rollUp HTTP 400, hidden elements visible because class display rules overrode `hidden`, small-text contrast failure, skeletons persisted after API failure, mobile Settings unreachable, zero confused with missing | Shell wrappers restored, list-only activity aggregation fixed, `[hidden]` protected, contrast corrected, error states resolve skeletons, mobile Settings route restored, numeric zero and missing values separated |
| 3 | Owner review found duplicated hero steps plus MutationObserver, four identical oversized cards, three-row mobile topbar, cloned sleep tiles, clipped horizontal Health tabs, nested detail cards, unscoped global CSS, source misattribution risk, truthy `minutesAsleep` zero bug, and hard-coded consumer English | Asymmetric activity/sleep bento, adaptive compact metric cards, two-row mobile topbar with overflow controls, duration-first Sleep/Fitness/Health hierarchy, wrapping metric tabs, flattened detail layout, scoped `health-canvas.css`, neutral connection-source wording, null-safe numeric presence checks, expanded RU/EN consumer localization |
| 4 | Follow-up visual pass found desktop secondary cards wrapping 2×2, Health active chip overlap, dark capture harness not actually forcing dark, programmatic SVG focus not reflecting real keyboard behavior, and a possible stale-response race when changing dates quickly | Adaptive four-across desktop metrics, corrected tab centering/active state, fixed forced-dark capture invocation, verified real keyboard focus exact values, added per-page stale async sequence guards, fixed final whitespace/CI lint issue |

## Exact validation results

| Check | Result |
|---|---|
| `npm run check` | PASS — 0 errors, 0 warnings, 0 hints across 109 files |
| Dashboard unit tests | PASS — 21 test files passed, 1 skipped; **378 tests passed, 10 skipped** |
| Production build | PASS — Astro server build completed |
| Mock golden conformance | PASS — 7 implementations, 15 cases, 0 failures |
| Static cross-language parity | PASS — Rust/Go/TypeScript/Python full implementations conformant; C/Zig/PHP conformant partial implementations |
| Documentation consistency checker | PASS — required files, links/assets/env/golden validation |
| Final visual capture matrix | PASS — Today/Fitness/Sleep/Health/metric detail at 1440/768/430/390/320 in light plus forced dark captures: no console errors, no unexpected HTTP ≥400, no horizontal overflow |
| State capture matrix | PASS — setup, zero, empty desktop/mobile captures without horizontal overflow; disconnected/API-error captures showed the expected 502 fixture responses and rendered retry/setup guidance rather than a blank page |
| Advanced browser matrix | PASS — final Legacy/Trends/Zones/Inspector desktop+mobile matrix: no console errors, no HTTP ≥400, no horizontal overflow |
| axe-core WCAG 2A/2AA | PASS — zero violations across 9 combinations: consumer routes desktop/mobile, light/dark, Settings mobile |
| Interaction audit | PASS — date prev/next and ArrowRight update URL/data; range click/keyboard update `aria-checked`; metric drill-in changes chart/unit; exact sparkline and hypnogram values appear on real keyboard focus; data tables open; quick modal opens/closes; no exceptions or console errors |
| Date filtering | PASS — Jan 2 steps `10,000`; Jan 1 steps `11,200`; repeated rapid date changes retained the newer Jan 1 value after stale-response guards |
| Refresh propagation | PASS — manual refresh produced 3 additional local dashboard API requests and no console exceptions |
| Mobile chrome measurements | PASS — 390px topbar 99px excluding safe area; bottom-nav tap targets 56px high (above 44px minimum); hidden desktop controls are `display:none`; overflow settings panel opens within viewport and exposes Settings/Language/Refresh/Auto controls at 44px height |
| Bottom navigation clearance | PASS — consumer pages have 86px main bottom padding versus a measured 71px bottom-nav height at 390px, so scrolled content is not permanently obscured |
| Russian localization spot check | PASS — 390px Russian Today rendered localized heading, date, hero distance, sleep explanation and navigation without horizontal overflow |
| Time-zone behavior | PASS — Sydney rendering `9:45 AM`/`5:45 PM` differed from Los Angeles `2:45 PM`/`10:45 PM`; source UTC offsets remained visible |
| Compression/security headers | PASS — production server sends gzip for compressible responses, CSP and `no-store`; no CSP console violation after removing bootstrap inline scripts |


## Measurement-correctness follow-up validation

Date: 2026-12-26. Scope: narrow correctness hardening of the existing Health Canvas; no redesign, backend change, live upstream verification, credentials, writes, or real health data.

| Correctness fix | Validated behavior |
|---|---|
| Sleep awake fallback | Explicit valid zero remains zero; missing AWAKE/out-of-bed stage minutes are counted as missing rather than summed as zero; partial coverage is shown separately; malformed explicit durations are invalid rather than repaired |
| Health civil series | Vitals render an inclusive bounded civil-date axis; source rows are sorted, duplicate rows are deduplicated for display without being counted as measured days, every malformed row is counted, conflicting valid duplicate readings are explicitly unavailable instead of input-order dependent, impossible/invalid and outside-range rows are counted separately, and missing days remain null gaps |
| Today exercise list | An absent exercise list is distinct from a measured empty list; valid zero-duration entries remain zero; missing endpoints, malformed timestamps, negative intervals and malformed supplied durations are counted rather than clamped into fake zero totals |
| Health detail localization | Selected metric titles and exact-unit notes follow English/Russian locale instead of remaining hardcoded English in Russian captures |
| Russian hypnogram label gutter | SVG stage-label width is measured, so localized labels are not clipped at 320/390px |

The pure TypeScript regression suite covers those edge cases directly. Browser evidence used the same deterministic same-origin mock interception harness, never Google credentials or live upstream. The final production-build capture matrix covered Today/Sleep/Health at 320/390/1440 CSS pixels in light/dark and English/Russian (36 captures) with no browser exceptions, no console errors, no unexpected HTTP ≥400, no horizontal overflow, no empty render, no excessive layout shift, no unlabeled visible controls, and no positive tabindex. Because desktop Chrome has no user-font-scale equivalent to Android font scale 2.0 and the web design intentionally uses pixel-based type, font-scale validation remains Android-native evidence; browser validation covers responsive widths, locale and forced dark color scheme rather than fake textual scaling.

| Follow-up check | Result |
|---|---|
| `npm run check` | PASS — 0 errors/warnings/hints across 109 files |
| `npm test` | PASS — 21 files passed, 1 skipped; 378 tests passed, 10 skipped |
| `npm run build` | PASS — production server build completed |
| Correctness capture matrix | PASS — 36/36 captures across 3 pages × 3 widths × 2 themes × 2 locales |
| Live network/upstream/credentials | Not used |

## Bounded UX/accessibility matrix

Date: 2026-12-26. Scope: Health detail trend charts only; synthetic deterministic fixtures; no live upstream, personal health data, backend writes, medical interpretation, or screen-reader certification claim.

The reproducible harness is `scripts/capture-dashboard-screenshots.mjs` with `CANVAS_UX_MATRIX=1`. It intercepts same-origin dashboard API requests and exercises five fixture states: empty, conflict-only, interleaved true-zero/missing, one valid point, and a sparse 30-day multi-period series. Each state is captured at 320/360/390px mobile widths with a 20px root-font large-text simulation and at 1440px desktop, in light and dark themes (5 × 4 × 2 = 40 captures).

| Assertion | Result |
|---|---|
| Browser/runtime baseline | PASS — no console errors, uncaught exceptions, unexpected HTTP ≥400, horizontal overflow, blank render, excessive layout shift, unlabeled visible controls, or positive tabindex |
| Empty vs conflict | PASS — no fabricated points; empty and conflict copy are explicit and distinguishable; conflict coverage reports conflicting rows |
| Zero vs missing | PASS — true zero remains visible in the exact table while missing civil days remain `No data`; missing days are not converted to zero |
| Calendar geometry | PASS — sparse points keep calendar x positions, one latest point is at the latest date rather than centered, and line paths break at missing-day gaps |
| Exact table alternative | PASS — 7/7 rows for the one-point week and 30/30 rows for the sparse month, including missing rows |
| Hover/focus exact values | PASS — hover exact output matches the native point `<title>` and includes the unit; keyboard focus reaches a chart point, shows the same exact value, and uses a visible focus stroke distinct from the surface in both themes |
| Accessible semantics smoke | PASS — chart group labels include measurement counts, missing counts, and units; point accessible names match exact date/value/unit output. This is a DOM/keyboard semantics smoke check, not a screen-reader certification |
| Units/legend | PASS — visible unit chip and chart/group/point text all use the selected metric unit |
| Compact missing typography | PASS — missing metric values render at 20px rather than oversized numeric typography in empty/conflict states |

Reproduce from the repository root against a production build served at `127.0.0.1:4333` and Chrome CDP at `127.0.0.1:29229`:

```bash
CANVAS_UX_MATRIX=1 \
DASHBOARD_URL=http://127.0.0.1:4333 \
CHROME_CDP=http://127.0.0.1:29229 \
SCREENSHOT_DIR=/tmp/googlehealth-ux-matrix \
CAPTURE_CONCURRENCY=5 \
node scripts/capture-dashboard-screenshots.mjs
```

The machine-readable output is `ux-matrix.json` in the chosen screenshot directory. Final result: **40/40 captures passed**.

## Final measurement-normalization milestone

Date: 2026-12-26. Scope: only the residual defects from the independent review of main `f26603c60063ef2ddd18709dc1bdc1116a744fd7`; no redesign, backend change, live upstream verification, credentials, writes, real health data, medical interpretation, or screen-reader certification claim.

| Residual defect closure | Validated behavior |
|---|---|
| Qualified instants | Date-only, timezone-less, impossible-date, impossible-time and malformed-offset timestamps are rejected; explicit UTC/Los Angeles/Berlin DST offsets produce identical results when the runtime timezone is UTC, `America/Los_Angeles`, or `Europe/Berlin` |
| Malformed containers | Non-array sleep-stage, civil-point, exercise and sleep-session containers fail closed as invalid input rather than becoming zero; malformed `[null, {}]` neighbors do not erase valid measured neighbors or true zeroes |
| Today/Fitness step series | Raw unsorted/duplicate source rows normalize onto an inclusive civil-date axis; invalid rows are explicitly unavailable; missing days remain gaps; sparkline/trend x positions and segmented paths are calendar-truthful rather than compressed |
| Exercise duration | `activeDuration`/duration, valid start/end instants, true zero, missing endpoints, malformed duration and negative intervals are counted separately; unknown duration never becomes zero |
| Sleep duration | Every civil day in the selected range is present; multiple same-date sessions are documented as an aggregate of valid asleep minutes only; partial, missing-duration, invalid, outside and malformed portions remain countable rather than zero |
| Exact empty/conflict tables | Empty and conflict-only charts keep the exact data table visible with all seven civil days and the reason for absence (`No data` or conflicting source rows) |
| Sleep-stage shape | Strict stage instants, malformed stage guards, session-bounded axes, visible gaps, clipping-safe edges, explicit out-of-bed/unknown rows, exact stage tables and localized legends preserve valid neighboring stages without imputation |

| Final milestone check | Result |
|---|---|
| `npm run check` | PASS — 0 errors, 0 warnings, 0 hints across 109 files |
| `npm test` | PASS — 21 files passed, 1 skipped; **393 tests passed, 10 pre-existing skipped**; no new skips |
| `npm run build` | PASS — production server build completed |
| `python3 scripts/check-docs.py` | PASS — required files, links/assets/env/golden validation |
| Normalization matrix | PASS — **12/12** captures: Today/Fitness/Sleep × 320/1440 × light/dark, deterministic malformed/sparse/multi-session fixtures, mobile 20px root-font simulation |
| UX matrix | PASS — **40/40** captures: 5 empty/conflict/zero/one-point/sparse states × 320/360/390/1440 × light/dark |
| Correctness capture matrix | PASS — **36/36** captures: Today/Sleep/Health × 320/390/1440 × light/dark × English/Russian, exit code 0 with no browser smoke failures |
| Live network/upstream/credentials | Not used |

The normalization harness is reproducible against a production build with:

```bash
CANVAS_NORMALIZATION=1 \
DASHBOARD_URL=http://127.0.0.1:4333 \
CHROME_CDP=http://127.0.0.1:29229 \
SCREENSHOT_DIR=/tmp/googlehealth-normalization \
CAPTURE_CONCURRENCY=4 \
node scripts/capture-dashboard-screenshots.mjs
```

Machine-readable normalization assertions are in `docs/assets/dashboard-normalization-matrix.json`; machine-readable UX assertions remain in `docs/assets/dashboard-ux-matrix.json`.

## Aggregate-selection checkpoint

The post-final review found one narrow aggregate-selection regression in mixed `{avg,sum}` history rows. The normalizer is now explicitly metric-aware: Today/Fitness step series request total aggregation and prefer `sum` over `avg`; Health vital series request average aggregation and prefer `avg`; `min`/`max` remain bounds and are never treated as a total. Duplicate agreement, conflicting totals, sparse rows, true zero, missing rows and malformed rows retain the same civil-date coverage semantics.

| Checkpoint validation | Result |
|---|---|
| Focused measurement regression file | PASS — 24/24 tests, including mixed `{avg:100,sum:700}` total/vital selection, min/max-only total rejection, true zero, sparse rows, duplicate agreement and order-independent conflicting sums |
| `npm run check` | PASS — 0 errors, 0 warnings, 0 hints across 109 files |
| `npm test` | PASS — 21 files passed, 1 skipped; **395 tests passed, 10 pre-existing skipped**; no new skips |
| `npm run build` | PASS — production server build completed |
| `python3 scripts/check-docs.py` | PASS — required files, links/assets/env/golden validation |
| Normalization matrix | PASS — **12/12** captures; the steps fixture intentionally contains both `avg` and `sum`, and exact-table assertions require the summed totals `1,000`, `1,411`, and `1,822` rather than the averages |

## Resilience/accessibility checkpoint

This bounded checkpoint validates partial backend failures, sensitive-cache correctness, freshness parsing, chart keyboard access, compact sync provenance, synthetic retries and stale-response fencing. It does not reopen metric aggregation, Android, backend behavior, OAuth, live data, deployment or visual redesign.

| Checkpoint validation | Result |
|---|---|
| Focused resilience unit tests | PASS — 9/9 deterministic malformed-JSON, invalid-structure, single-flight concurrency, TTL eviction, cache bound, wrapper-shape, timezone/future/stale freshness, offset parsing and malformed calendar tests |
| `npm run check` | PASS — 0 errors, 0 warnings, 0 hints across 110 files |
| `npm test` | PASS — 22 files passed, 1 skipped; **404 tests passed, 10 pre-existing skipped**; no new skips |
| `npm run build` | PASS — production server build completed and the evidence server was restarted from that exact build |
| `python3 scripts/check-docs.py` | PASS — required files, links/assets/env/golden validation |
| Resilience matrix | PASS — **11/11** captures: HTTP 429/503, malformed HTTP-200 JSON, partial Today/Health failures, valid-neighbor preservation, generation-fenced retry success with known zero, delayed-older response rejected after a newer date, no stale substitution, axe-core scan, reduced-motion emulation, and Chromium 200%-zoom layout equivalence |
| Normalization matrix | PASS — **12/12** captures on the final build: one tab stop per chart, arrow/Home/End point navigation, exact announcements, visible focus, pointer parity, exact civil-date tables, sparse totals and multi-session sleep states |
| UX matrix | PASS — **40/40** captures on the final build: empty/conflict/zero+missing/one-point/sparse states × 320/360/390/1440 × light/dark |
| Correctness capture matrix | PASS — **48/48** captures on the final build: Today/Sleep/Health × 320/390/768/1440 × light/dark × English/Russian |
| Lighthouse final checkpoint | PASS — Health mobile performance 99/accessibility 100/best-practices 96/SEO 100; Today desktop performance 79/accessibility 100/best-practices 96/SEO 100 |
| Browser availability | Chromium PASS; Firefox and WebKit BLOCKED because neither executable nor a Playwright browser cache is installed on this validation VM |
| Live network/upstream/credentials | Not used |

The resilience harness is reproducible against a production build with:

```bash
CANVAS_RESILIENCE=1 \
DASHBOARD_URL=http://127.0.0.1:4333 \
CHROME_CDP=http://127.0.0.1:29229 \
SCREENSHOT_DIR=/tmp/googlehealth-resilience \
CAPTURE_CONCURRENCY=5 \
node scripts/capture-dashboard-screenshots.mjs
```

The 200% check uses Chromium layout-equivalent emulation (`1440px` at zoom 2 represented as a `720 CSS px` layout viewport); it verifies responsive wrapping, horizontal-overflow absence, touch-sized retry controls and low layout shift rather than claiming pixel-identical browser-chrome zoom. Machine-readable assertions are in `docs/assets/dashboard-resilience-matrix.json`; selected captures are listed below. Axe-core 4.11.1 was injected into each resilience capture and reported zero violations.

## Validate-before-cache and selected-date checkpoint

This final bounded checkpoint reproduces two synthetic defects without live upstream data: an HTTP-200 object with the wrong structural shape must not be reused by a retry during the short GET-cache lifetime, and a summary for the wrong civil date must never populate the selected day. Response validation now runs before cache storage, expired or contract-invalid cache hits are evicted, validated callers sharing an in-flight response reject and evict invalid values, and summary responses must carry the exact requested civil date. Independent cards, successful empty states and true-zero values are unchanged.

The retry regression uses an intentionally valid-JSON but structurally invalid object (`{type: historyType}`), not merely malformed JSON, so it specifically exercises the pre-fix object-caching path. The wrong-date browser fixture delays a summary whose `date` points to a different civil day and whose step count is `999999`; assertions require card-local retry, valid neighboring step history, explicit summary failure text, and no `999999` substitution.

| Checkpoint validation | Result |
|---|---|
| Focused resilience unit tests | PASS — 12/12 deterministic malformed/invalid object, cache-hit eviction, fresh retry success, wrong-date rejection, concurrency, TTL/bounds, freshness and neighbor-preservation tests |
| `npm run check` | PASS — 0 errors, 0 warnings, 0 hints across 110 files |
| `npm test` | PASS — 22 files passed, 1 skipped; **407 tests passed, 10 pre-existing skipped**; no new skips |
| `npm run build` | PASS — production server build completed and the evidence server was restarted from that exact build |
| `python3 scripts/check-docs.py` | PASS — required files, links/assets/env/golden validation |
| Resilience matrix | PASS — **12/12** captures, adding the delayed wrong-date scenario and changing the retry fixture to an invalid structured HTTP-200 object |
| Normalization matrix | PASS — **12/12** captures on the final build |
| UX matrix | PASS — **40/40** captures on the final build |
| Correctness capture matrix | PASS — **48/48** captures on the final build: Today/Sleep/Health × 320/390/768/1440 × light/dark × English/Russian |
| Today CLS reproduction/fix | PASS — reproduced `section.today-bento` CLS **0.236** when the late connection recovery card pushed content down; after rendering Today connection/API recovery as a Material-style fixed snackbar outside layout flow, Lighthouse reported performance 90/accessibility 100/best-practices 96/SEO 100 and CLS **0.031** in the same synthetic environment |
| Lighthouse emulation limitation | The current CLI still reports width 412 even with `--form-factor=desktop --screenEmulation.mobile=false`; the result is a consistent synthetic checkpoint, not a wide-desktop certification |
| Live network/upstream/credentials | Not used |


## Fitness partial-resilience and Sleep civil-range checkpoint

This bounded checkpoint covers only the two verified residuals on the validate-before-cache mainline: Fitness independent-source resilience and Sleep latest-detail civil-range selection. It does not reopen metric aggregation, cache validation, Android, backend behavior, visual redesign, OAuth, live data, deployment, or clinical interpretation.

Fail-before reproduction was explicit on the pre-fix build: the new partial-fitness acceptance captures failed because one failed exercise or step request hid retries, mislabeled the workout list, wiped the valid neighboring series, showed a global page error, and made summary/device failure states indistinguishable; the new normalization sleep capture failed because a malformed out-of-range session displaced the valid in-range hypnogram/detail. After the scoped patch the same deterministic captures pass.

Fitness now uses the existing Today/Health settled-request pattern: exercise history, step history, selected-day summary, and device status retain independent fulfilled/error state. A 503/429/malformed-object failure in one source does not erase the valid neighbor; workout and step sections expose generation-fenced retries; delayed retry results cannot overwrite a newer date/range; valid empty workout lists and true-zero selected-day/step values remain distinct from request failure. Sleep latest-night detail now uses the same inclusive civil-date window as duration coverage, so malformed/out-of-range sessions remain coverage evidence but cannot displace the selected range detail.

| Checkpoint validation | Result |
|---|---|
| Fail-before reproduction | PASS as reproduction — partial-fitness acceptance failed 0/2 and out-of-range sleep acceptance failed 0/1 for the expected reasons before implementation |
| `npm run check` | PASS — 0 errors, 0 warnings, 0 hints across 110 files |
| `npm test` | PASS — 22 files passed, 1 skipped; **407 tests passed, 10 pre-existing skipped**; no new skips |
| `npm run build` | PASS — production server build completed and the evidence server was restarted from that exact build |
| Resilience matrix | PASS — **17/17** captures: prior Today/Health coverage plus Fitness 503 neighbor preservation, bad200 step neighbor preservation, 429 exercise retry to valid empty, bad200 step retry preserving true zero, and generation-fenced delayed stale retry |
| Normalization matrix | PASS — **12/12** captures, including the out-of-range malformed sleep session fixture |
| UX matrix | PASS — **40/40** captures on the final build |
| Correctness capture matrix | PASS — **48/48** captures on the final build |
| Live network/upstream/credentials | Not used |

## Cross-source provenance and aggregate checkpoint

Date: 2026-12-26. Scope: only cross-source provenance, overlapping coverage, revision handling, civil-date boundaries, dashboard/export provenance propagation, and chart/table accessibility on Today/Fitness/Sleep/Health. It does not reopen PR59 partial-resilience work, metric sum/avg selection, Android, backend implementations, visual redesign, OAuth, live personal health data, credentials, backend writes, deployment, or clinical interpretation.

Fail-before reproduction was explicit on synthetic fixtures: the first provenance regression file failed 9 tests before implementation. The failures included overlapping same-day totals being added, stale civil-boundary assignment, unknown/malformed source offsets being summed, and revised exercise durations being double-counted. Additional focused fail-before checks reproduced malformed revision double-counting, unresolved tied revision sums, non-overlapping timed intervals being misread as duplicate agreement, conflict rows being counted as duplicates, malformed same-day provenance not marking valid neighbors partial, and chart Arrow/Home/End keys leaking into the global date hotkey.


Additional fail-before regressions closed during final review: a timed revision no longer wins over a same-record submission whose revision metadata is absent, exact duplicate detection compares complete stable payloads rather than only aggregate fields, an unknown-timezone sleep portion no longer erases a non-overlapping valid neighbor but physically overlapping coverage still conflicts, out-of-range malformed sleep sessions no longer inflate in-range unknown-timezone counts, and Sleep latest detail is keyed by the corrected civil date rather than a stale stored date.

Documented aggregation rules now visible in code and validation evidence:

| Data state | Rule |
|---|---|
| Exact duplicate submission | Collapse only when the complete stable record payload matches; differing stage/payload fragments are not collapsed |
| Revised record | Use the newest qualified `updateTime`/`createTime` only when competing submissions have qualified revision metadata; superseded revisions are counted, not summed |
| Unresolved tied revision or malformed revision/source provenance | Explicit invalid provenance; never silently order, choose, or sum it |
| Untimed same-day totals that agree | Treat as duplicate agreement once, not additive measurements |
| Untimed same-day totals that disagree | Explicit conflict; neither side is preferred |
| Timed disjoint step intervals | Sum only the explicitly disjoint recorded coverage and mark it partial |
| Timed disjoint pulse intervals | Duration-weighted average only for explicitly disjoint recorded coverage |
| Timed overlapping step/pulse intervals | Never sum; differing values are explicit conflict, exact identical overlapping coverage is duplicate agreement once |
| Sleep sessions on one civil date | Aggregate only non-overlapping valid asleep minutes; overlapping valid coverage is explicit conflict |
| Sleep civil boundary | Derive the night date from qualified end instant plus source end UTC offset, including DST offset changes; stale date fields do not control the boundary |
| Missing, true zero, malformed, unknown timezone and no-valid-source states | Remain distinct; unknown is never rendered as zero |
| Export provenance | CSV/JSON rows include a stable `provenance` object/column only when exact upstream provenance exists; absent provenance is not invented |

The deterministic browser fixture uses two synthetic devices (`watch-a`, `watch-b`, plus `phone-a` for exercise), overlapping timed step/pulse intervals, overlapping sleep sessions, a revised step/sleep/exercise record, malformed explicit provenance, missing versus explicit zero, unknown/malformed sleep UTC offsets, a DST/civil-boundary record with a deliberately stale date field, and valid neighboring cards. No real health data or upstream account is involved.

| Checkpoint validation | Result |
|---|---|
| Focused provenance regressions | PASS — 22/22 cross-source aggregate/provenance tests plus API/history, summary and export provenance tests |
| `npm run check` | PASS — 0 errors, 0 warnings, 0 hints across 112 files |
| `npm test` | PASS — 23 files passed, 1 skipped; **436 tests passed, 10 pre-existing skipped**; no new skips |
| `npm run build` | PASS — production server build completed and the evidence server was restarted from that exact build |
| Provenance browser matrix | PASS — **32/32** captures: Today/Fitness/Sleep/Health × 390/1440 × light/dark × English/Russian |
| Provenance browser assertions | PASS — exact source column, no duplicate/conflict summing, explicit conflict/unknown-timezone/invalid-provenance rows, explicit zero, corrected civil boundary, no wrong-source attribution, chart one-tab-stop Arrow/Home/End exact-value navigation, exact tables, and no chart-keyboard date theft |
| Existing matrices on the same final production build | PASS — normalization **12/12**, resilience **17/17**, UX **40/40**, responsive correctness **48/48** |
| Live network/upstream/credentials | Not used |

Reproduce the provenance matrix from the repository root against a production build:

```bash
CANVAS_PROVENANCE=1 \
DASHBOARD_URL=http://127.0.0.1:4333 \
CHROME_CDP=http://127.0.0.1:29229 \
SCREENSHOT_DIR=/tmp/googlehealth-provenance \
CAPTURE_CONCURRENCY=8 \
node scripts/capture-dashboard-screenshots.mjs
```

Machine-readable output is `provenance-matrix.json` in the chosen screenshot directory. Selected final evidence is copied to `docs/assets/dashboard-provenance-*.png` and `docs/assets/dashboard-provenance-matrix.json` after the exact final validation run.

## Large-volume dashboard/export consistency checkpoint

Date: 2026-12-26. Base: exact merged main `9dc20227bf0b60877f12cc666477c962e5372716`. Scope: synthetic large-volume correctness and accessibility of the existing Trends dashboard, explicit exports, shared normalization, bounded pagination, and server-side derived sleep inputs. It does not reopen PR60 provenance scope, Android/backend implementations, visual redesign, OAuth, live personal health data, credentials, backend writes, deployment, paid services, or clinical interpretation.

### Reproduced fail-before findings

The milestone started with source-level audit and reproducible synthetic failures rather than assumed defects:

| Finding | Fail-before evidence |
|---|---|
| Trends raw rows were not the same contract as canonical daily semantics | A deterministic duplicate/revision/conflict fixture displayed **5,700** steps while the documented canonical total is **3,200** |
| Pairwise overlap detection was quadratic on dense multi-source days | The same benchmark harness measured about **10.26 s p50** for 50,000 one-day rows before the sorted sweep |
| Exact repeated timed coverage could false-conflict neighboring disjoint intervals | Large 10k/50k fixtures marked every week/month day conflict before exact coverage was collapsed once |
| Bounded pagination silently returned the first 100 pages | `ghListAll`/rollup pagination retained a residual `nextPageToken` without an error |
| Range/source concurrency and partial failure states were inconsistent | Delayed older responses could overwrite newer state and one failed trend source had no scoped visible retry |
| Lazy ECharts initialization destroyed the hidden exact chart summary | Browser evidence initially timed out waiting for the accessibility summary |
| Light-theme inactive range/export labels failed axe contrast | axe reported `color-contrast` violations before the token correction |
| Light-theme Trends chart series used hardcoded dark-page colors | The actual 390px light capture made goal-reaching white step bars and white line series effectively invisible on the light card |
| Server-side comparison/insights consumed raw sleep envelopes directly | Duplicate/revised/overlapping sleep rows could affect derived values without the canonical sleep contract |

### Implemented scoped corrections

- Trends counters, chart series, exact tables and new explicit `daily` CSV/JSON export choices now consume the same canonical duplicate/revision/conflict-aware rows; existing raw CSV/JSON exports remain separate and explicitly labeled raw.
- Exact repeated timed step/pulse/sleep coverage is counted once before overlap detection; genuinely different overlapping coverage remains an explicit conflict. Sorted interval sweeps preserve the same semantics without quadratic pairwise scans.
- Source labels are sorted metadata so retries/pages arriving out of order do not change export/table ordering; no source identity is invented for unattributed rows.
- Trends uses generation-fenced loading, scoped partial-source error retry, a detailed-series source filter, null rather than zero for missing chart values, measured-day chart summaries, and exact state/partial/source tables.
- `ghListAll` and rollup pagination now fail explicitly with 413 when the bounded page window is exhausted instead of silently truncating records.
- Analytics comparison and insights now flatten upstream sleep envelopes into the same canonical sleep input contract before deriving duration/bedtime inputs.
- Lazy chart initialization preserves visually hidden exact summaries; light-theme foreground contrast uses theme tokens with sufficient contrast, and Trends chart goal/line colors now derive from the active foreground/outline tokens instead of assuming a dark canvas.

### Deterministic fixture and consistency coverage

`scripts/large-volume-fixture.mjs` generates reproducible 1k/10k/50k rows for day/week/month views with two synthetic watch sources, deterministic disjoint coverage slots, exact repeated coverage, revisions, malformed provenance, missing values, explicit zero, mixed UTC offsets including the March 2026 DST boundary, malformed offsets, rare overlap probes, out-of-order late responses, 503 retry recovery, and source-filter switching. No row represents a real person.

The intentional one-day overlap probe correctly makes the single day a conflict (`measuredDays: 0`), while week/month fixtures retain six/twenty-nine measured days plus one explicit conflict day. This is evidence of non-silent conflict handling, not dropped data.

### Validation results

| Validation | Result |
|---|---|
| Focused canonical/provenance/export/pagination tests | PASS — 60/60 across canonical sleep, cross-source provenance, export, and pagination client tests; final export file **17/17** |
| `npm run check` | PASS — 0 errors, 0 warnings, 0 hints across 114 files |
| `npm test` | PASS — 24 files passed, 1 skipped; **447 tests passed, 10 pre-existing skipped**; no new skips |
| `npm run build` | PASS — production server build completed and the evidence server was restarted from that exact build |
| `npm audit --audit-level=moderate` | PASS — 0 vulnerabilities |
| Large-volume browser evidence | PASS — consistency, out-of-order race, 503 retry, source filter, performance and all four accessibility screenshots |
| Exact consistency | PASS — synthetic duplicate/revision/conflict total is **3,200**, not the fail-before **5,700**; 1k/10k/50k counters equal independent canonical normalization |
| Retry evidence | PASS — partial HRV 503 keeps valid neighboring cards visible, then retry reaches exact **484,899** steps; the already successful `steps:30` neighbor is requested a second time, proving bypass-cache fresh retry rather than 6s stale substitution |
| Source-filter evidence | PASS — `watch-a` filter reaches exact **261,595** steps and preserves both source options |
| Large-volume screenshots/axe | PASS — 4/4 captures at 320 dark RU, 390 light EN, 1440 dark EN, 1440 light RU; unlabeled controls 0, positive tabindex 0, exact tables 30+30 rows, axe violations 0 |
| Existing browser matrices on final build | PASS — provenance **32/32**, normalization **12/12**, resilience **17/17**, UX **40/40**, responsive correctness **48/48** captures |
| Docs/diff/secrets | PASS — `python3 scripts/check-docs.py`, `git diff --check`, and credential scan found no real credential material (only explicit dummy test env values) |
| Android offline preview | PASS by audit/no change — it remains offline-only, has no `INTERNET`, documents overlap as invalid fixture state, and does not claim OAuth/Health Connect/live data |

### Synthetic benchmark results

Node-side canonical normalization/export benchmark (`scripts/benchmark-large-volume.mjs`, the repository TypeScript implementation through Vite SSR, final artifact `docs/assets/large-volume-benchmark.json`):

| Rows | View | Steps normalize p50/p95 ms | Canonical rows p50 ms | Sleep normalize p50 ms | Measured/conflict days |
|---:|---|---:|---:|---:|---:|
| 1,000 | day | 8.3 / 17.3 | 7.7 | 1.5 | 0/1 |
| 1,000 | week | 7.1 / 17.0 | 6.5 | 1.0 | 6/1 |
| 1,000 | month | 7.9 / 16.2 | 7.3 | 1.1 | 29/1 |
| 10,000 | day | 64.9 / 101.9 | 64.9 | 24.6 | 0/1 |
| 10,000 | week | 68.4 / 89.1 | 73.3 | 9.5 | 6/1 |
| 10,000 | month | 68.9 / 83.9 | 70.2 | 9.2 | 29/1 |
| 50,000 | day | 395.0 / 437.1 | 365.9 | 56.2 | 0/1 |
| 50,000 | week | 414.6 / 526.4 | 369.4 | 58.8 | 6/1 |
| 50,000 | month | 400.5 / 443.4 | 383.5 | 56.2 | 29/1 |

Browser evidence (`docs/assets/large-volume-browser-evidence.json`, Chromium production build, three runs per size; load and interaction are p50/p95 ms, RSS is renderer-process approximation, heap is final JS heap):

| Rows | Load p50/p95 ms | Interaction p50/p95 ms | CPU p50/p95 ms | RSS p50 MiB | Final JS heap MiB | Exact counter |
|---:|---:|---:|---:|---:|---:|---|
| 1,000 | 154.5 / 189.5 | 222.4 / 241.0 | 20 / 20 | 77.1 | 13.4 | PASS |
| 10,000 | 319.6 / 459.9 | 420.9 / 433.9 | 20 / 20 | 77.1 | 16.3 | PASS |
| 50,000 | 705.9 / 1,345.2 | 1,416.7 / 1,563.7 | 20 / 20 | 77.1 | 134.6 | PASS |

### Evidence artifacts

| Artifact | SHA-256 |
|---|---|
| `docs/assets/large-volume-browser-evidence.json` | `cdbee42dda81ae884dcb9488c73f4b3331e6e8ef94da64f00b92864df5c09e05` |
| `docs/assets/large-volume-benchmark.json` | `e6addc107d8954f32fd13d8d412e5d55e7d1377e108715409b6b6f10cfff2223` |
| `docs/assets/large-volume-benchmark-comparison.json` | `93abd5d4270e317bd2fa3ecd75c94d6927c705ec2eb213e3876abfdd80a11b84` |
| `docs/assets/large-volume-steps-1000-month.csv` | `b1f3b61988df94eb2f0a3d1125d7c4dc8be87fb1b0f55ceee784211cc5d877ae` |
| `docs/assets/large-volume-steps-1000-month.json` | `26c3e36a9e6173aef96d7a16584584cd8b4d081f0b1d51787eef669b29b4333e` |
| `docs/assets/large-volume-trends-{320-dark-ru,390-light-en,1440-dark-en,1440-light-ru}.png` | Four actual full-page synthetic captures; filenames are literal individual files, not a glob generated at view time |

Reproduce the evidence locally against a production build on `127.0.0.1:4333` and Chromium CDP on `127.0.0.1:29229`:

```bash
BENCH_ARTIFACT_DIR=/tmp/gh-large-artifacts BENCH_OUT=/tmp/gh-large-benchmark.json node scripts/benchmark-large-volume.mjs

DASHBOARD_URL=http://127.0.0.1:4333 CDP_URL=http://127.0.0.1:29229 node scripts/large-volume-evidence.mjs
```

### Large-volume limitations

- Evidence is deterministic local synthetic Chromium evidence only; no live upstream, OAuth, personal health records, external service, backend write, deployment, medical recommendation, Firefox/WebKit claim, or assistive-technology certification.
- Browser CPU/RSS are coarse Chromium renderer-process measurements because tabs can share processes; JS heap is the more precise memory signal in the artifact.
- Server rollups remain upstream-derived aggregates. When upstream rollup rows do not expose per-device raw interval provenance, the dashboard cannot reconstruct that omitted provenance; the series source control is therefore labeled for detailed series/exports rather than claiming it can rewrite rollup provenance.
- The production evidence server was restarted from the exact final build before browser validation. This validates restart recovery of the static/server process, not upstream failover.
- Android was audited but intentionally unchanged: its offline fixture contract already treats overlap as invalid and its preview does not share this large-volume web export path.
- Russian/English large-volume captures validate shell language, layout, semantics and screenshot stability; the legacy Trends editorial surface remains English-first as documented in the general limitations.


## Derived Analytics/Insights correctness checkpoint

Date: 2026-12-26. Base: exact merged main `00353d8aa71db806e65a9507a2691a03d53f1038`. Scope: only derived Analytics/Insights correctness, typed source coverage, bounded pagination, partial-source cache recovery, canonical sleep denominators/bedtime availability, range anchoring, and the existing Trends/Health consumers of those contracts. It does not reopen large-volume export implementation, Android, backend implementations, visual redesign, OAuth, live personal health data, credentials, backend writes, deployment, paid services, or clinical interpretation.

Fail-before reproduction was explicit and is retained in `docs/assets/derived-analytics-fail-before.log` plus `docs/assets/derived-insights-fail-before.log`: the new analytics contract failed **9/9** focused tests and the insights contract failed **5/5** focused tests on the pre-fix implementation. Reproduced defects included failed sources becoming zero, sparse measured days being divided by calendar length, conflicting/revised rows being averaged as fact, zero baselines producing meaningless percentages, single-page HRV/RHR/temperature truncation risk, typed-envelope dates being missed, shuffled weight order changing trend direction, partial failures being cached as success, and total upstream failure surfacing as a 500 instead of a bounded upstream 502.

### Derived correctness changes

- Compare metrics now normalize rollup rows through strict civil dates, finite metric values, provenance-aware revision/duplicate handling, overlap conflict rules, measured-day denominators, and typed `measured`/`partial`/`empty`/`error`/`conflict`/`invalid` coverage. Missing days are not zero; measured zero remains zero; deltas are unavailable when either side is unavailable and percentages are suppressed for a zero baseline.
- Sleep comparison uses canonical measured civil nights as the denominator. Session count is `null` when only unresolved/conflicting/invalid sessions exist; successful empty input and measured zero remain distinct. Bedtime consistency uses the longest positive-duration valid canonical session per civil night and never invents a bedtime for missing, partial, conflict, unknown-timezone, or zero-duration nights. In-range valid/conflicting canonical sleep rows also expose stable exact source labels in typed coverage.
- HRV/RHR and temperature routes use bounded `ghListAll` pagination (`100`/`100` and `1000`/`100` page sizes respectively). The existing 100-page cap is unchanged; duplicate/looping page tokens therefore become explicit bounded source failure rather than silent truncation or an infinite loop.
- HRV/RHR daily rows use the typed envelope date/value first, strict calendar/finite validation, canonical sort/dedup/revision semantics, stable source labels, nullable min/max/avg, and `readinessState: unavailable` whenever required inputs are absent. Readiness copy is a neutral heuristic label only (`HIGH`/`MODERATE`/`LOW`), not a recovery recommendation.
- Insights consume the same canonical series. Latest/first/seven-day calculations now operate on sorted calendar rows rather than upstream array order; malformed dates, empty/non-finite numbers, duplicates, revisions and missing calendar days remain explicit in typed coverage.
- Partial-source analytics/insights payloads are intentionally not written to the 60-second successful-response cache. In-flight requests still share one computation; after the bounded partial response completes, a retry can observe upstream recovery immediately.
- `days=N&endDate=...` now honors the intended trailing range anchor used by Trends and HeartCard. `endDate` alone keeps its legacy single-day behavior, preserving backwards compatibility.
- Shared HTTP error mapping accepts the dashboard's structural upstream `GhError` contract even when the error object came through the parallel transport module, so total upstream failure is 502 rather than an opaque 500.
- Trends compare/insight cards expose compact typed coverage and exact stable source labels when data is partial/error/conflict/invalid; compare values/deltas are nullable instead of substituting zero. HeartCard hides unavailable readiness but no longer treats an explicitly measured zero as missing.

### Derived validation evidence

| Gate | Final result |
|---|---|
| Focused Analytics API regression | PASS — **11/11** |
| Focused Insights API regression | PASS — **5/5** |
| Full web unit suite | PASS — **467 passed / 10 pre-existing skipped**, no new skips |
| `npm run check` | PASS — 0 errors/warnings/hints across 117 files |
| Production build | PASS |
| `npm audit --omit=dev` | PASS — 0 vulnerabilities |
| `python3 scripts/check-docs.py` | PASS |
| Mounted API evidence | PASS — **10/10** assertions in `docs/assets/derived-analytics-evidence.json` |
| Mounted dashboard accessibility screenshots | PASS — 5 actual captures, axe 0 violations, visible keyboard focus, labelled date controls, no horizontal overflow |
| Existing browser matrices | PASS — provenance **32/32**, normalization **12/12**, resilience **17/17**, UX **40/40**, responsive correctness **48/48** captures |
| Large-volume browser evidence | PASS — consistency, out-of-order race, 503 retry, bypass-cache neighbor refetch, source filter, performance, keyboard/semantics |

The mounted evidence server is spawned by `scripts/derived-analytics-evidence.mjs` with a fully local deterministic upstream. It verifies: failed period versus measured zero; sparse two-of-seven denominator; conflict/revision behavior; zero/nonzero baseline percentage suppression; >100 HRV/RHR rows across multiple pages; >1000 temperature rows across pages; shuffled/out-of-order pages; malformed dates/non-finite numeric input; duplicate/revised records; one-channel recovery after 503; all-channel 502; duplicate/looping page token cap failure; cache recovery without poisoning; 0/1/7/180-day range edges; and actual dashboard controls. Screenshots cover 320/390/1440, English/Russian, and light/dark Chromium modes:

- `docs/assets/derived-trends-320-en-dark.png`
- `docs/assets/derived-trends-390-ru-light.png`
- `docs/assets/derived-trends-390-en-light.png`
- `docs/assets/derived-trends-1440-ru-dark.png`
- `docs/assets/derived-trends-1440-en-light.png`

Node-side canonical normalization benchmark comparison on the same VM (`scripts/benchmark-large-volume.mjs`):

| Rows/day-view | Current p50/p95 ms | Same-host pre-change control p50/p95 ms | PR61 documented baseline |
|---:|---:|---:|---:|
| 1,000 | 8.35 / 17.29 | 9.42 / 13.04 | not previously broken out in the summary |
| 10,000 | 64.94 / 101.91 | 79.15 / 122.35 | not previously broken out in the summary |
| 50,000 | 394.99 / 437.09 | 411.41 / 449.30 | 440.6 / 448.5 ms |

Final browser large-volume performance after this patch remains within the prior envelope: 50k-row load **705.94/1,345.21 ms p50/p95** and interaction **1,416.67/1,563.74 ms p50/p95** versus the PR61 documented **909.7/1,818.4** and **1,285.4/1,669.2 ms**. Browser CPU stayed at 20 ms p50/p95 and renderer RSS at about 77.1 MiB in the synthetic Chromium measurement. The browser interaction p50 is therefore noisy rather than a demonstrated product regression: the same patch's direct same-host Node control was faster at 10k/50k p50+p95, while repeated Node pairs on the shared VM sometimes inverted by large margins. Exact current and baseline numbers are preserved in `docs/assets/large-volume-benchmark-comparison.json`.

Reproduce the derived evidence locally after `cd astrojs && npm run build`:

```bash
node scripts/derived-analytics-evidence.mjs
```

### Derived limitations

- Evidence is deterministic local synthetic Chromium/upstream evidence only; no Google network, OAuth, personal health records, credentials, external service, backend write, deployment, paid resource, Firefox/WebKit claim, assistive-technology certification, or medical recommendation.
- Derived endpoints do not own print/CSV/JSON export controls. Existing canonical export evidence remains the export gate; this checkpoint validates the derived JSON contracts and mounted dashboard controls instead.
- Browser CPU/RSS remain coarse renderer-process measurements. Node benchmark timings are sensitive to host noise; the reported comparison therefore includes a same-host pre-change control run in addition to the PR61 documented baseline.
- Russian/English captures validate shell language, layout, semantics, keyboard focus and screenshot stability; the legacy Trends editorial surface remains English-first as documented in the general limitations.
- Android was audited and intentionally unchanged: it is offline-only and does not consume these server-side derived endpoints.

## Lighthouse

Final valid runs used explicit matching emulation flags: mobile routes used `--form-factor=mobile --screenEmulation.mobile`; desktop used `--form-factor=desktop --screenEmulation.mobile=false`, fixing the earlier CLI emulation mismatch rather than hiding it.

| Route/form factor | Performance | Accessibility | Best practices | SEO | LCP | CLS |
|---|---:|---:|---:|---:|---:|---:|
| Today mobile | 99 | 100 | 100 | 100 | 1.6 s | 0.041 |
| Fitness mobile | 99 | 100 | 100 | 100 | 1.6 s | 0.06 |
| Sleep mobile | 100 | 100 | 100 | 100 | 1.6 s | 0.005 |
| Health mobile | 100 | 100 | 100 | 100 | 1.5 s | 0.04 |
| Today desktop | 92 | 100 | 100 | 100 | 1.5 s | 0.042 |

The deliberate `Cache-Control: no-store` policy limits back/forward-cache eligibility because dashboard responses may contain health measurements. This is a privacy/security choice, not an oversight.

## Evidence assets

| Evidence | File |
|---|---|
| Before/after contact sheet | `docs/assets/dashboard-before-after-contact-sheet.png` |
| Measurement-correctness before/after contact sheet | `docs/assets/canvas-correctness-before-after.png` |
| UX matrix machine-readable evidence | `docs/assets/dashboard-ux-matrix.json` |
| UX empty/conflict/zero states | `docs/assets/dashboard-ux-empty-320-light.png`, `docs/assets/dashboard-ux-conflict-390-light.png`, `docs/assets/dashboard-ux-zero-missing-390-light.png` |
| UX one-point/sparse calendar states | `docs/assets/dashboard-ux-one-point-320-dark.png`, `docs/assets/dashboard-ux-sparse-multi-390-dark.png`, `docs/assets/dashboard-ux-sparse-multi-1440-light.png` |
| Cross-source provenance machine-readable evidence | `docs/assets/dashboard-provenance-matrix.json` |
| Cross-source provenance screenshot set | `docs/assets/dashboard-provenance-{today,fitness,sleep,health}-{390,1440}-{light,dark}-{en,ru}.png` — 32 final captures |
| Resilience matrix machine-readable evidence | `docs/assets/dashboard-resilience-matrix.json` |
| Resilience partial-error and retry states | `docs/assets/dashboard-resilience-partial-today-320.png`, `docs/assets/dashboard-resilience-partial-health-320.png`, `docs/assets/dashboard-resilience-partial-health-390-ru-dark.png`, `docs/assets/dashboard-resilience-retry-health-390-ru-dark.png` |
| Resilience stale-race, wrong-date and 200% zoom states | `docs/assets/dashboard-resilience-stale-race-768.png`, `docs/assets/dashboard-resilience-wrong-date-390.png`, `docs/assets/dashboard-resilience-zoom200.png` |
| Fitness resilience states | `docs/assets/dashboard-resilience-partial-fitness-390.png`, `docs/assets/dashboard-resilience-partial-fitness-steps-390-ru-dark.png`, `docs/assets/dashboard-resilience-fitness-retry-390.png`, `docs/assets/dashboard-resilience-fitness-step-retry-390.png`, `docs/assets/dashboard-resilience-fitness-stale-race-1440.png` |
| Large-volume browser machine-readable evidence | `docs/assets/large-volume-browser-evidence.json` |
| Large-volume benchmark and canonical export evidence | `docs/assets/large-volume-benchmark.json`, `docs/assets/large-volume-benchmark-comparison.json`, `docs/assets/large-volume-steps-1000-month.csv`, `docs/assets/large-volume-steps-1000-month.json` |
| Derived Analytics/Insights machine-readable evidence and fail-before logs | `docs/assets/derived-analytics-evidence.json`, `docs/assets/derived-analytics-fail-before.log`, `docs/assets/derived-insights-fail-before.log` |
| Derived Analytics/Insights actual screenshots | `docs/assets/derived-trends-320-en-dark.png`, `docs/assets/derived-trends-390-ru-light.png`, `docs/assets/derived-trends-390-en-light.png`, `docs/assets/derived-trends-1440-ru-dark.png`, `docs/assets/derived-trends-1440-en-light.png` |
| Large-volume full-page screenshots | `docs/assets/large-volume-trends-320-dark-ru.png`, `docs/assets/large-volume-trends-390-light-en.png`, `docs/assets/large-volume-trends-1440-dark-en.png`, `docs/assets/large-volume-trends-1440-light-ru.png` |
| Normalization matrix machine-readable evidence | `docs/assets/dashboard-normalization-matrix.json` |
| Normalization Today/Fitness/Sleep states | `docs/assets/dashboard-normalization-today-320-light.png`, `docs/assets/dashboard-normalization-fitness-320-light.png`, `docs/assets/dashboard-normalization-sleep-1440-light.png`, `docs/assets/dashboard-normalization-sleep-320-dark.png` |
| Silent walkthrough (27.0 s, 245 KiB) | `docs/assets/health-canvas-walkthrough.mp4` |
| Today desktop/mobile | `docs/assets/dashboard-today-desktop.png`, `docs/assets/dashboard-today-mobile.png`, `docs/assets/dashboard-today-320.png` |
| Fitness desktop/mobile/320px | `docs/assets/dashboard-fitness-desktop.png`, `docs/assets/dashboard-fitness-mobile.png`, `docs/assets/dashboard-fitness-320.png` |
| Sleep desktop/mobile/768px/dark | `docs/assets/dashboard-sleep-desktop.png`, `docs/assets/dashboard-sleep-mobile.png`, `docs/assets/dashboard-sleep-320.png`, `docs/assets/dashboard-sleep-768.png`, `docs/assets/dashboard-sleep-dark.png` |
| Health desktop/mobile/430px/dark | `docs/assets/dashboard-health-desktop.png`, `docs/assets/dashboard-health-mobile.png`, `docs/assets/dashboard-health-320.png`, `docs/assets/dashboard-health-430.png`, `docs/assets/dashboard-health-dark.png` |
| Metric detail drill-in | `docs/assets/dashboard-health-metric-detail-desktop.png`, `docs/assets/dashboard-health-metric-detail-mobile.png` |
| Empty state | `docs/assets/dashboard-empty-state.png`, `docs/assets/dashboard-empty-mobile.png` |
| Zero-vs-missing evidence | `docs/assets/dashboard-zero-state.png`, `docs/assets/dashboard-zero-mobile.png` |
| Setup state | `docs/assets/dashboard-setup-state.png`, `docs/assets/dashboard-setup-mobile.png` |
| Loading state | `docs/assets/dashboard-loading-state.png` |
| Disconnected/API-error state | `docs/assets/dashboard-error-state.png`, `docs/assets/dashboard-error-mobile.png` |
| Dark theme | `docs/assets/dashboard-today-dark.png`, `docs/assets/dashboard-today-mobile-dark.png` |

## Remaining limitations

- Live Google Health upstream remains unverified because no real OAuth credentials or personal health data were used.
- The synthetic mock is deterministic and increasingly realistic, but it is not a complete Google API simulator.
- Major consumer-facing strings are localized, but some low-level API/error details and advanced legacy/diagnostic views remain English-first legacy surfaces.
- C/Zig/PHP remain intentional 15-tool partial implementations; this redesign did not change that support matrix.
- The Lighthouse desktop performance score (92) is good but lower than mobile scores because Lighthouse applies different desktop throttling/scoring; no accessibility, best-practice, SEO, console, overflow, or CSP regression remains.
