# Android synthetic preview validation

Validation date: 2026-12-25 (Australia/Sydney). Evidence is synthetic and emulator-specific. It does not demonstrate production readiness, hardware performance, live Google access, or medical correctness.

## Build integrity

- Debug APK: `app-debug.apk`, 12 MiB class artifact, local/demo only
- Final SHA256: `33430173e14517281aac610caa854dcc9a231f3906d6104465e980baa606dcb0`
- Reproducible local build command: `cd android && ./gradlew --no-daemon testDebugUnitTest assembleDebug compileDebugAndroidTestKotlin`
- Final local verification command: `cd android && ./gradlew --no-daemon testDebugUnitTest assembleDebug connectedDebugAndroidTest`
- Merged manifest contains no `android.permission.INTERNET`; `allowBackup=false`, `fullBackupContent=false`, and cleartext traffic is disabled
- Main-source scan found no `Log.*`, `System.out`, or `println` raw-payload logging

## Automated results

| Check | Result |
|---|---|
| Fixture contract | PASS — 30 days, 4 exercises, 7 sleep sessions |
| Unit tests | PASS — 46 tests, 0 failures, 0 errors, 0 skipped |
| Compose instrumented tests | PASS — 17 tests, 0 failures, 0 skipped |
| Debug assemble | PASS |
| Manifest network audit | PASS — no `INTERNET` permission |
| Synthetic fixture generator contract | PASS |

Unit coverage includes deterministic fixture shape, bounded input reads, supported schema/synthetic enforcement, malformed JSON rejection, unique valid civil-date validation, duplicate/out-of-range/mismatched exercise-date rejection, negative structural scalar rejection, unknown-field tolerance, null versus numeric zero, inclusive civil ranges, explicit missing and outside-coverage placeholders, invalid date-bound rejection, zero-preserving exercise counts, partial exercise aggregates, overflow/malformed/negative/sub-minute-precision exercise duration handling, exact timed sleep-stage lengths, timezone-independent civil/instant calculations, source UTC offsets, midnight/DST/missing/invalid time inputs, malformed explicit offsets without device-zone inference, oversized numeric-offset rejection, null/mixed/zero/overflowing sleep-stage awake aggregation, repository stale success/failure rejection, deterministic latest-request ViewModel concurrency, optimistic settings-write acknowledgement ordering, settings failure visibility, empty mode, strict UTF-8/malformed-byte rejection, predecode duplicate-key/depth/token-budget rejection, exact 1,000,000-byte boundary input, blank source identity rejection, explicit current-generation stale handling, settings retry persistence, comparison-window zero/missing/gap/outside/invalid accounting, device-civil DatePicker start/end conversion across UTC offsets and DST-shortened days, inclusive callback bounds guarding, and non-synthetic fixture rejection.

Compose coverage includes bottom navigation across Today/Fitness/Sleep/Health, boundary-disabled date controls, exact rapid-tap date landing (`Dec 27, 2025` after six previous taps from the fixture end), range controls, expandable exact chart values, Russian localized exact-value controls/error copy, per-tab scroll restoration, rotation/recreation with a valid restored date, settings fixture-mode selection, rapid fixture-mode state resolution, tap-driven chart point selection, compact chart semantics/custom accessibility actions, unit conversion in exact chart values, lazy keyed month-workout scrolling, compact hypnogram semantics/custom actions, keyboard stage movement, dense edge-stage and invalid overlap fixture states, comparison cards with compact recorded badges, expandable exact coverage and expansion persistence across tab round-trips, zero-versus-missing rendering, retained HRV/SpO₂ selection across tabs/settings/recreation/reload, recorded-night labeling when the selected day lacks sleep, error state, and retry recovery.

## Correctness changes validated in this pass

- Date controls now use explicit fixture calendar bounds. Invalid direct selection/shift is a no-op, boundary arrows are disabled, the picker receives min/max dates, and rapid taps use the current selection rather than stale composed UI state.
- `rangeDays` returns the full inclusive civil axis for day/week/month. Missing fixture days and days outside fixture coverage remain explicit placeholders; they are not compressed away and are not converted to zero.
- Trend lines connect only adjacent measured points, so a line does not interpolate across a gap. Chart semantics and expandable tables expose exact measured/missing/outside-coverage values plus coverage counts.
- A recorded zero workout count is rendered as zero. Fitness duration/distance/energy totals distinguish measured zero, missing fields, and partial aggregates.
- Timed sleep/exercise values use the recorded source UTC offset when present. Device-zone fallback is explicit in the UI. Invalid/missing timestamps are rendered as missing rather than guessed.
- No score, diagnosis, readiness judgment, or clinical interpretation was added.

## Final data-contract correctness pass

The final pass tightened local synthetic data contracts without adding live connectivity or medical interpretation:

- Sleep awake aggregation no longer treats a null stage duration as zero. Valid explicit `minutesAwake` remains authoritative, measured zero stays zero, unknown durations stay missing, partial coverage is displayed as measured/total stages, and negative or overflowing entries are counted as invalid omissions rather than hidden.
- Exercise durations are checked before integer conversion. ISO/plain durations and timestamp-derived intervals must be non-negative whole minutes representable in the integer contract. Malformed, negative, overflowing, or sub-minute-precision input is missing; a bad supplied duration is not repaired by valid timestamps.
- Absolute ISO timestamps remain explicit. Local timestamps use the device-zone fallback only when the source offset is absent; a non-null malformed offset is never used to infer an instant. UI provenance copy states this fallback/malformed-offset rule in English and Russian.
- Fixture decoding is bounded and validated before use: maximum input size, schema version 1, synthetic-only, canonical valid unique sorted civil dates within the documented schema horizon, base/final-date consistency, exercise/containing-date consistency, nonnegative structural scalars, timed-interval ordering, and list/string/object/array/nesting limits. Validation errors are category-only and never echo raw payload content.
- Exact-value tables now use stacked rows at large font scales so stage labels, times, durations, and values remain readable instead of being compressed into clipped narrow columns.

## Final large-font accessibility polish

The final narrow pass keeps normal-size labelled Material navigation unchanged at standard widths. At font scale 1.5+ or widths below 320dp it uses compact icon-only bottom navigation rather than clipped visual words. Each item keeps the localized full content description and selected state; the selected item remains visually distinct. The verbose synthetic provenance copy is replaced in compact mode by a visible localized demo badge plus a 48dp information button whose dialog states the independent/offline/fictional/non-medical provenance. Date controls and settings remain visible 48dp actions. Large-font range and settings choices stack full width instead of truncating EN/RU words; Russian coverage/provenance wording was also corrected.

`tools/verify_large_font_accessibility.py` measured the final debug APK on the Android 14 emulator at font scale 2.0 using dp-corrected physical overrides: 320dp portrait = 960x2160 px at 480dpi and 390dp portrait = 1024x2248 px at 420dpi. Matrix axes were English/Russian × light/dark × 320/390dp. The script checked semantic tab labels and selected state, compact visual nav text absence, horizontal overflow, minimum target sizes, usable viewport before scrolling, the synthetic info disclosure, scrolling through the seven-row hypnogram exact table and four stage labels to the provenance note, real emulator rotation to landscape, selected-tab restoration, and navigation through all four tabs while rotated.

| Large-font measurement | Final result |
|---|---|
| Matrix | PASS — 8/8 combinations |
| Portrait/landscape horizontal overflow | PASS — zero overflow nodes in every scan |
| Bottom-nav minimum measured target | 74.0dp |
| Header/date minimum measured target | 48.0dp |
| Usable scroll viewport before content | 462.7–591.2dp (0.643–0.690 of screen height) |
| Exact hypnogram rows reached | Seven-row table scrolled through; 8 exact time-value nodes detected per combination |
| Exact stage labels reached | 4 localized labels per combination; 4 expected |
| Real rotation and Sleep restoration | PASS — 8/8 combinations |
| All four tabs while rotated | PASS — 8/8 combinations |

The generated PNG captures were manually reviewed for broken words and clipped text. A separate 320dp/font-scale-1 capture confirmed that the normal labelled Material navigation and full identity header remain unchanged at standard constrained-phone width. This remains emulator evidence, not a physical-device TalkBack audit.

## Chart exploration and state-consistency pass

This pass deliberately preserved the existing Material visual system and synthetic-only repository boundary. Trend chart changes are semantic/readability fixes rather than a redesign:

- Axis and date text now uses scaled `sp`, measured text width, adaptive left/right insets, constrained-width compact labels, and collision reduction. Scientific/SI compact notation is used only when exact tick text cannot fit; exact values remain visible in the selected-point row and exact-values table.
- Exact zero remains zero, missing values remain missing, outside-coverage placeholders remain explicit, and line segments still connect only adjacent measured points so gaps are not interpolated.
- Tap and horizontal scrubbing select the nearest civil day without consuming vertical scroll. The selected point is visually marked and echoed as exact text. Keyboard focus supports left/right point movement, and accessibility services expose compact summary, selected state, and previous/next custom actions instead of one uninterrupted 30-point announcement.
- Range/date/locale/unit changes reset chart-local selection to the nearest meaningful visible day without using chart taps as hidden global navigation.
- Fixture loading is generation-isolated at the ViewModel commit. Rapid Normal → Empty → Error → Normal sequences cancel obsolete work, stale successes and failures cannot erase newer user intent, and retry after failure is deterministic. While loading, data from another fixture mode is not rendered as the new selection.
- Settings writes are optimistic but acknowledgement-aware: an older persisted write cannot overwrite newer selection state, a newer write always persists the complete latest snapshot, and settings persistence failure is explicit without reverting the user's local choice. Locale recreation is triggered only after the complete locale snapshot is durable, preventing a recreated ViewModel from restoring the prior language over the user's latest selection.

Focused regression coverage includes zero/constant/extreme finite chart domains, sparse and endpoint nearest-day selection, compact extreme labels, stale repository success and failure, rapid fixture-mode resolution, latest successful user intent, stale write acknowledgement races, and settings failure visibility. Emulator evidence for representative chart/state combinations is generated by `tools/verify_chart_state_matrix.py`.

## Sleep-timeline and fitness-density correctness pass

This pass deliberately preserved the existing Material information architecture and synthetic-only boundary. It corrected measurement semantics rather than adding live connectivity or clinical interpretation:

- Hypnogram geometry now uses authoritative valid session start/end instants when available and falls back to positive timed-stage extrema only when session bounds are absent or invalid. Missing prefix/suffix time remains empty space, adjacent measured segments do not fabricate gaps, unknown types are drawn in a separate neutral row, `OUT_OF_BED` remains an original entry but is visually grouped with awake, malformed/reversed/zero-length/wholly-outside entries are not widened into fake visible bars, and drawing is clipped at the right edge.
- The canvas no longer concatenates all original stage descriptions. Accessibility exposes a compact count/unknown summary, exact selected entry state, previous/next custom actions, and keyboard left/right movement after focus. The exact original ordered entries remain available in the data table, including a distinct out-of-bed type, raw unknown-type provenance, missing times, and measured zero.
- Labels are measured in scaled `sp`; row labels switch to compact forms rather than breaking words, axis bounds remain truthful, and font-scale 2 uses a taller layout with stacked axis endpoints instead of clipping them. Sleep/Fitness metric pairs stack full-width at large font on constrained widths so localized words wrap at spaces rather than splitting mid-word.
- Fixture validation now rejects positive timed stages outside valid session bounds and overlapping positive timed stages. Zero-length entries remain explicit original entries but are neither drawn nor treated as overlaps. Deterministic development modes cover partial/missing, sparse missing days, mixed source offsets, a dense 48-entry edge session with gaps/unknown/out-of-bed/zero-length/missing-time entries and an overnight +01:00/+02:00 source-offset transition, and an intentionally invalid overlap error state.
- Exercise and sleep ordering uses parsed instants with source UTC offsets rather than raw ISO text. Missing endpoints sort behind valid values using documented sentinel semantics.
- Exercise duration, distance, and energy aggregation is bounded and checked; existing sleep awake aggregation retains its prior bounded zero/missing/partial/invalid semantics. Negative, malformed, non-finite, or overflow-causing entries are counted as invalid omissions; null remains missing, measured zero remains zero, partial coverage reports measured/total plus missing/invalid counts, and no fake zero or infinity is rendered.
- Fitness month rendering is genuinely lazy: each workout is a keyed `LazyColumn` row rather than hundreds of rows nested in one item. Keys are content-derived with a duplicate ordinal, so valid identical synthetic entries remain unique while row state stays stable across ordering changes. Per-tab `LazyListState` instances are hoisted above tab disposal, so scroll position genuinely restores after tab round-trips instead of being silently reset.

Focused regression coverage includes cross-offset instant ordering, midnight/DST-style offset cases, negative/huge/null/zero aggregation inputs, long/double overflow exclusion, 48-entry dense hypnograms, unknown/out-of-bed canonical grouping, gap and missing-bound preservation, positive-overlap/outside-session rejection with zero-length entries preserved rather than treated as overlaps, duplicate-key stability at 720 synthetic rows, compact sleep semantics/actions, keyboard movement, edge-stage mode content, and overlap error visibility.

## Resilient fixture ingestion, state retry, and comparison pass

This scoped pass keeps the app offline and synthetic-only while tightening failure semantics:

- Fixture bytes are bounded before decoding at exactly 1,000,000 bytes; the limit is measured in bytes rather than characters. UTF-8 decoding uses strict malformed-input reporting, so invalid bytes fail as `invalid synthetic fixture encoding` instead of becoming replacement characters.
- Before model deserialization, a deterministic structural JSON scanner enforces a 20,000-token budget, depth 12, object entry limit 32, array item limit 128, string limit 512, JSON grammar shape and duplicate-object-key rejection. Duplicate keys are compared after escape decoding, so equivalent escaped spellings cannot bypass the check. These are parser-contract limits, not clinical judgments.
- The documented unknown-field policy is forward-compatible ignore: unknown fields may remain in structurally valid schema-version-1 synthetic fixtures, but they do not change semantics and cannot bypass UTF-8, duplicate-key, size, depth, list, string or token budgets. Strict `schemaVersion == 1` and `synthetic == true` remain mandatory; source identity fields must be non-blank and source sync timestamps must parse when present.
- Malformed bytes, duplicate keys, 1000+ nested input, token-budget exhaustion, exact 1,000,000-byte boundary input, blank source identity and malformed schema input are deterministic regression cases. Errors are category-only and never echo payload text. A successfully cached valid fixture is not overwritten by later malformed bytes.
- ViewModel stale handling is explicit: a stale sentinel belonging to the current generation becomes a bounded `stale synthetic fixture response` error rather than leaving the UI loading forever, while obsolete stale results remain ignored. Arbitrary future repository failure text is sanitized at the UI boundary to known fixture categories or `invalid synthetic fixture`; overlap/contract categories remain exact because they are part of the local validation contract.
- Settings read/write failures are fixed categories rather than raw storage exception messages. The visible settings error now has an explicit retry action that rewrites the latest complete local selection; success clears the error, while failure preserves the user's optimistic selection and keeps the error visible. No measurements are written.
- Today includes offline comparison cards for steps, sleep duration and resting heart rate across inclusive 2-day, 7-day and 30-day windows ending at the selected civil date. Cards identify metric/unit/source, use average per measured day, keep numeric zero distinct from absent values, and expose exact measured/total, absent-value, gap-day, outside-coverage and invalid counts through expandable details and merged accessibility text. They make no diagnostic or health-quality claim.

`tools/verify_comparison_matrix.py` validates the debug APK across all eight 320/390dp × English/Russian × light/dark combinations at font scale 2.0. Each case loads real content, captures the compact comparison row once its measured badge and details action are visible, expands a detail control and verifies exact coverage, visits Fitness/Sleep/Health/Today, confirms expanded comparison state remains after the navigation round-trip, captures screenshots, scans portrait and rotated landscape for horizontal overflow, and restores portrait. `tools/verify_process_rotation_restore.py` separately force-stops the process after selecting January 1, relaunches, verifies valid date restoration, rotates to real landscape, verifies the same Today content, and restores portrait.


## Restrained comparison polish and Android correctness pass

This scoped pass preserves the existing Material design and offline synthetic boundary. Comparison rows now lead with the primary average and a compact measured/total badge. Only meaningful non-zero absent/gap/outside/invalid counters are shown inline by default; exact six-part counters remain available in expandable details and in the control's merged accessibility text. Small dividers and 150ms detail transitions are disabled when Android animator/transition scales are off.

The native DatePicker now receives device-civil start/end-of-day bounds instead of UTC-midnight instants, with unit evidence for Tokyo UTC+9, fixed UTC−7 and a DST-shortened America/Los_Angeles day. The picker callback still guards the returned civil date inclusively. Health metric selection and comparison-detail expansion bits are hoisted above tab content and saved across rotation/recreation, but neither is written to durable settings or measurement storage. Sleep summary names the actual latest recorded night at or before the selected date and explicitly states when that night is shown because the selected day has no sleep record.

The focused comparison-matrix harness now captures the compact measured-badge row before expanding details, expands a detail control, verifies exact coverage text, performs the same four-tab round-trip, screenshots the state, scans portrait/landscape overflow, and rotates back. Instrumented regression coverage includes HRV/SpO₂ selection through tab/settings/recreation/reload and a sparse-fixture selected missing day that displays the actual recorded night.

## Emulator interaction evidence

Device context: Android 14 `google_apis/x86_64` emulator on the development VM, SwiftShader software rendering, debug APK.

| Scenario | Result |
|---|---|
| 320dp width | PASS — no horizontal-overflow nodes; content scrolls vertically |
| 360dp width | PASS — no horizontal-overflow nodes |
| 390dp width | PASS — no horizontal-overflow nodes |
| 430dp width | PASS — no horizontal-overflow nodes |
| Landscape tablet | PASS — asymmetric activity/sleep layout; compact landscape chart; content scrolls vertically |
| Light/dark themes | PASS — distinct palettes captured |
| Russian locale | PASS — consumer labels, dates, units, and navigation localized |
| Font scale 1.3 | PASS — no header collision; adaptive identity layout |
| Font scale 2.0 | PASS — compact semantic icon navigation, compact provenance disclosure, no broken visual labels in reviewed 320/390 EN/RU light/dark captures; content scrolls |
| Final contract responsive smoke | PASS — correct dp-equivalent 320 portrait, 390 portrait light/dark, tablet landscape, and 390 dark font 2.0; all four tabs loaded with zero horizontal-overflow nodes |
| Chart/state responsive matrix | PASS — 6/6 representative combinations crossing 320/390 portrait and tablet landscape, EN/RU, light/dark, font scale 1.0/2.0; all four tabs + settings visited, chart tap changed the exact selected civil day, vertical scroll moved the chart, exact values expanded, date boundary roundtrip passed, zero horizontal-overflow nodes |
| Retained sleep/fitness font-2 matrix | PASS — 8/8 combinations (320/390dp × EN/RU × light/dark); four month workout time ranges, eight exact sleep time-value nodes and all four normal stage labels reached, compact hypnogram semantics present, source-time note reached, real landscape rotation kept Sleep selected, zero portrait/landscape overflow nodes |
| Focused comparison font-2 matrix | PASS — 8/8 combinations (320/390dp × EN/RU × light/dark); comparison compact capture, section/source and an expanded exact-detail control reached, four-tab navigation round-trip preserved expanded comparison state, real landscape rotation kept Today selected, zero portrait/landscape overflow nodes |
| Rotation/resume | PASS — landscape layout rendered without process crash |
| Process recreation | PASS — manually selected valid `Jan 1, 2026` restored after force-stop/relaunch; real landscape rotation preserved the same Today content and portrait restoration succeeded |
| Rapid navigation | PASS — exact boundary landing verified; no crash during repeated bottom-tab switching/scrolling |
| Per-tab scroll restoration | PASS — Health detail scroll position restored after Today round-trip |
| Range across tabs | PASS — Month remained visually selected after tab switches |
| Empty/error/zero/partial/sparse/offset/edge/overlap states | PASS — 8/8 deterministic fixture-state captures; zero/sparse/offset comparison evidence passed; overlap is a sanitized validation error; retry/normal restoration verified |
| Reduced motion | PASS — no custom whole-screen transition is used; 150ms comparison-detail transitions are disabled when Android animator/transition scales are off |

In the retained comprehensive font-2 matrix, usable content viewport before scrolling measured 462.7dp/64.3% of screen height at 320dp and 591.2dp/69.0% at 390dp; bottom navigation minimum target measured 74dp and header/date controls at least 48dp. Dense edge content is covered by the instrumented 48-entry test, which verifies compact `45 of 48` semantics plus distinct out-of-bed and raw unknown-type rows. The current fixture-state scan passed 8/8 expected visible states, including comparison captures for zero/sparse/offset modes.

## TalkBack and semantics evidence

Android Accessibility Suite/TalkBack evidence from the emulator was retained from the first pass and the changed semantics were rechecked through Compose semantic tests plus a final `uiautomator` inspection in this pass. Exact chart descriptions include measured, missing, and outside-coverage states. Expandable exact-values tables are semantic text, hypnogram exploration uses compact summary/selected state/custom previous-next actions rather than an uninterruptible list of up to 48 entries, exact original stages remain in the table, stage meaning is not color-only, vital cards expose selectable selected state, clickable date/settings controls carry labels on the clickable parent, and primary controls meet the 48dp target requirement.

This is not a substitute for a full human TalkBack audit on physical hardware.

## Visual evidence

- [Today/Fitness/Sleep/Health contact sheet](assets/tabs-contact.png)
- [Empty/zero/error/exact-values contact sheet](assets/states-contact.png)
- [Dark/Russian/font-scale contact sheet](assets/accessibility-contact.png)
- [Responsive width/tablet contact sheet](assets/responsive-matrix.png)
- [Font-scale 2.0 before/after navigation and header](assets/large-font-before-after.png)
- [Sleep/fitness font-scale 1.0 before/after](assets/sleep-fitness-font1.0-before-after.png)
- [Sleep/fitness font-scale 2.0 before/after](assets/sleep-fitness-font2.0-before-after.png)
- [Comparison cards at font scale 2.0](assets/comparison-accessibility.png)
- [Comparison coverage across fixture states](assets/comparison-fixture-states.png)
- [Compact comparison polish before/after](assets/comparison-polish-before-after.png)

Visual critique-fix loops were performed on actual emulator captures:

1. The first pass of this revision exposed oversized chart-control stacking and dead space in Fitness/Sleep summary rows. Controls were compacted into a row, and summary hierarchy was changed to a prominent full-width measurement card plus two compact facts.
2. Tablet landscape showed excessive vertical pressure in the activity hero. Landscape chart height is now compact while exact values remain available, and content is bounded above the bottom navigation rather than permanently obscured.
3. Font-scale-2 review exposed a broken wrapped Fitness label and a verbose fixed identity/date header. Compact mode now uses semantic icon-only navigation, a short visible demo badge plus information disclosure, full-width large-text controls, and non-breaking value/unit pairing where Russian metadata otherwise orphaned the unit.
4. Sleep/fitness before-after review exposed a split `10:45 PM` bedtime and cramped large-text workout metadata. Metric pairs now stack full-width when constrained, the hypnogram exposes the selected exact stage below the canvas, and high-density workouts render as separated lazy cards without changing the underlying visual system.
5. Comparison accessibility review exposed four-to-five-line zero-counter rows at font scale 2.0. Rows now lead with the primary value and compact recorded badge, non-zero caveats remain inline, exact counters move into accessible expandable details, and section spacing/dividers stay consistent.

A silent emulator walkthrough is captured separately as session/PR evidence and intentionally not committed as repository binary data. The final sleep/fitness recording exercises launch, month workout scrolling, dense edge-stage sleep exploration, invalid overlap recovery, rotation, and force-stop/relaunch. The final recording is 70.7 seconds and its session-evidence SHA256 is `bf7bce55dea42dc0c09ee149a18b5130b1c345707f9bcf99234107c8d21c7b76`.

## Emulator-only performance measurements

These numbers are not universal performance claims. They were measured during the earlier chart/state pass, before the comparison-card feature, with the committed `tools/measure_performance.py` on the same Android 14 software-rendered emulator, same display script, debug APKs, three cold starts, three warm starts, and three separated navigation/scroll runs. Injected `adb` input and SwiftShader materially affect frame timings. The compared “before” APK was the previous PR head `a0e32ac`; its content was shorter because the corrective exact-values/coverage UI did not yet exist.

The scroll target is the Health tab because it remains scrollable throughout the gesture sequence. An earlier Today-target draft mostly measured overscroll idle time and was not used for the final comparison.

### Paired final comparison

| Metric | Before (`a0e32ac`) | After (this pass) | Measured difference |
|---|---:|---:|---:|
| Cold `TotalTime`, ms | 1828, 1535, 1525 — median 1535 | 1425, 1386, 1393 — median 1393 | median −142 ms; within emulator noise |
| Warm `WaitTime`, ms | 68, 32, 65 — median 65 | 31, 45, 13 — median 31 | median −34 ms; very high variance, no universal startup claim |
| Navigation frames / janky | 496 / 221 (44.56%) | 588 / 98 (16.67%) | −27.89 percentage points janky in exact-final batch |
| Navigation p50/p90/p95/p99, ms | 34–38 / 85–150 / 150–250 / 200–500 | 32 / 48–53 / 57–150 / 150–200 | median and tail improved in this batch; still emulator-affected |
| Health-scroll frames / janky | 649 / 246 (37.90%) | 663 / 234 (35.29%) | −2.61 percentage points janky |
| Health-scroll p50/p90/p95/p99, ms | 38–40 / 57–61 / 61–65 / 73–97 | 34–40 / 57–61 / 61–65 / 73–85 | overlapping medians; p90/p95 unchanged; p99 no worse |
| Health-scroll total PSS, KB | 82631–84615 | 82402–83834 | overlapping; no PSS improvement claimed |
| Health-scroll GPU memory | about 26.96 MB | about 11.85 MB | about −15.11 MB (−56.1%) |
| Navigation GPU memory | about 18.09 MB | about 2.97 MB | about −15.12 MB (−83.6%) |

A second control experiment with the older shallow Today-scroll target produced inconsistent janky percentages because the content often reached overscroll before the gesture sequence ended. It is retained only as raw session evidence, not as the final performance claim.

Interpretation: startup measurements vary substantially on this host, so no universal startup improvement is claimed. A repeat after-build batch before the final localization-only semantics patch recorded navigation jank 33.71% and Health-scroll jank 34.39%; therefore the direction of the navigation/scroll improvement repeated, but its magnitude is unstable. The clearest resource-use improvement is consistently much lower GPU memory after bounded lazy layouts, removal of whole-screen transitions, and cached chart/hypnogram geometry. These are emulator/debug-build observations only.

## Honest limitations

- No live mode, OAuth, Google credentials, patient data, Health Connect reads, background sync, analytics, tracking, or remote production connection.
- The local debug APK excludes optional Compose tooling/test-manifest activities; the remaining AndroidX ProfileInstaller receiver is protected by the system `DUMP` permission. This is still not a release artifact.
- Emulator accessibility evidence is not a substitute for a full human TalkBack audit on physical hardware.
- Emulator frame measurements are strongly affected by SwiftShader, host load, and injected input; they document the tested environment rather than device quality. The paired performance comparison predates the comparison-card feature and is historical context, not a measurement of the newest APK.
- The normal bundled 30-day fixture is contiguous. Missing-day gaps are directly visible in the deterministic sparse development mode and are also covered by unit/semantic logic.
- The chart/state matrix is a representative axis-crossing set, not every Cartesian permutation. The retained comprehensive large-font matrix exhaustively covers 320/390dp × EN/RU × light/dark at font scale 2.0 for the unchanged sleep/fitness surfaces; the newest comparison-card surface has its own exhaustive 8/8 focused matrix on the current APK.
- The compact Android preview intentionally exposes fewer advanced/power-user diagnostics than the adaptive web dashboard.
- Health Connect integration and the authenticated TLS tenant-bound read-only gateway remain future blockers for any live mode.
