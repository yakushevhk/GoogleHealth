# Android synthetic preview validation

Validation date: 2026-12-25 (Australia/Sydney). Evidence is synthetic and emulator-specific. It does not demonstrate production readiness, hardware performance, live Google access, or medical correctness.

## Build integrity

- Debug APK: `app-debug.apk`, 12 MiB class artifact, local/demo only
- Final SHA256: `9ac50046801a744fd83579b5ed83993d415828909a45a50f4f75d678187b83f5`
- Reproducible local build command: `cd android && ./gradlew --no-daemon testDebugUnitTest assembleDebug compileDebugAndroidTestKotlin`
- Final local verification command: `cd android && ./gradlew --no-daemon testDebugUnitTest assembleDebug connectedDebugAndroidTest`
- Merged manifest contains no `android.permission.INTERNET`; `allowBackup=false`, `fullBackupContent=false`, and cleartext traffic is disabled
- Main-source scan found no `Log.*`, `System.out`, or `println` raw-payload logging

## Automated results

| Check | Result |
|---|---|
| Fixture contract | PASS — 30 days, 4 exercises, 7 sleep sessions |
| Unit tests | PASS — 33 tests, 0 failures, 0 errors, 0 skipped |
| Compose instrumented tests | PASS — 11 tests, 0 failures, 0 skipped |
| Debug assemble | PASS |
| Manifest network audit | PASS — no `INTERNET` permission |
| Synthetic fixture generator contract | PASS |

Unit coverage includes deterministic fixture shape, bounded input reads, supported schema/synthetic enforcement, malformed JSON rejection, unique valid civil-date validation, duplicate/out-of-range/mismatched exercise-date rejection, negative structural scalar rejection, unknown-field tolerance, null versus numeric zero, inclusive civil ranges, explicit missing and outside-coverage placeholders, invalid date-bound rejection, zero-preserving exercise counts, partial exercise aggregates, overflow/malformed/negative/sub-minute-precision exercise duration handling, exact timed sleep-stage lengths, timezone-independent civil/instant calculations, source UTC offsets, midnight/DST/missing/invalid time inputs, malformed explicit offsets without device-zone inference, oversized numeric-offset rejection, null/mixed/zero/overflowing sleep-stage awake aggregation, repository stale success/failure rejection, deterministic latest-request ViewModel concurrency, optimistic settings-write acknowledgement ordering, settings failure visibility, empty mode, and non-synthetic fixture rejection.

Compose coverage includes bottom navigation across Today/Fitness/Sleep/Health, boundary-disabled date controls, exact rapid-tap date landing (`Dec 27, 2025` after six previous taps from the fixture end), range controls, expandable exact chart values, Russian localized exact-value controls/error copy, per-tab scroll restoration, rotation/recreation with a valid restored date, settings fixture-mode selection, rapid fixture-mode state resolution, tap-driven chart point selection, compact chart semantics/custom accessibility actions, unit conversion in exact chart values, error state, and retry recovery.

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

`tools/verify_large_font_accessibility.py` measured the final debug APK on the Android 14 emulator at font scale 2.0 using dp-corrected physical overrides: 320dp portrait = 960x2160 px at 480dpi and 390dp portrait = 1024x2248 px at 420dpi. Matrix axes were English/Russian × light/dark × 320/390dp. The script checked semantic tab labels and selected state, compact visual nav text absence, horizontal overflow, minimum target sizes, usable viewport before scrolling, the synthetic info disclosure, scrolling through all seven hypnogram exact-row time ranges and four stage labels to the provenance note, real emulator rotation to landscape, selected-tab restoration, and navigation through all four tabs while rotated.

| Large-font measurement | Final result |
|---|---|
| Matrix | PASS — 8/8 combinations |
| Portrait/landscape horizontal overflow | PASS — zero overflow nodes in every scan |
| Bottom-nav minimum measured target | 74.0dp |
| Header/date minimum measured target | 48.0dp |
| Usable scroll viewport before content | 462.7–591.2dp (0.643–0.690 of screen height) |
| Exact hypnogram rows reached | 7 time ranges per combination; 7 expected |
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
- Settings writes are optimistic but acknowledgement-aware: an older persisted write cannot overwrite newer selection state, a newer write always persists the complete latest snapshot, and settings persistence failure is explicit without reverting the user's local choice.

Focused regression coverage includes zero/constant/extreme finite chart domains, sparse and endpoint nearest-day selection, compact extreme labels, stale repository success and failure, rapid fixture-mode resolution, latest successful user intent, stale write acknowledgement races, and settings failure visibility. Emulator evidence for representative chart/state combinations is generated by `tools/verify_chart_state_matrix.py`.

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
| Rotation/resume | PASS — landscape layout rendered without process crash |
| Process recreation | PASS — manually selected valid date restored after force-stop/relaunch |
| Rapid navigation | PASS — exact boundary landing verified; no crash during repeated bottom-tab switching/scrolling |
| Per-tab scroll restoration | PASS — Health detail scroll position restored after Today round-trip |
| Range across tabs | PASS — Month remained visually selected after tab switches |
| Empty/error/zero states | PASS — distinct copy/states; retry recovered normal fixture |
| Reduced motion | PASS — no custom whole-screen transition is used; only system component micro-motion remains |

## TalkBack and semantics evidence

Android Accessibility Suite/TalkBack evidence from the emulator was retained from the first pass and the changed semantics were rechecked through Compose semantic tests plus a final `uiautomator` inspection in this pass. Exact chart descriptions include measured, missing, and outside-coverage states. Expandable exact-values tables are semantic text, hypnogram stages have exact text alternatives, stage meaning is not color-only, vital cards expose selectable selected state, clickable date/settings controls carry labels on the clickable parent, and primary controls meet the 48dp target requirement.

This is not a substitute for a full human TalkBack audit on physical hardware.

## Visual evidence

- [Today/Fitness/Sleep/Health contact sheet](assets/tabs-contact.png)
- [Empty/zero/error/exact-values contact sheet](assets/states-contact.png)
- [Dark/Russian/font-scale contact sheet](assets/accessibility-contact.png)
- [Responsive width/tablet contact sheet](assets/responsive-matrix.png)
- [Font-scale 2.0 before/after navigation and header](assets/large-font-before-after.png)

Two visual critique-fix loops were performed on actual emulator captures:

1. The first pass of this revision exposed oversized chart-control stacking and dead space in Fitness/Sleep summary rows. Controls were compacted into a row, and summary hierarchy was changed to a prominent full-width measurement card plus two compact facts.
2. Tablet landscape showed excessive vertical pressure in the activity hero. Landscape chart height is now compact while exact values remain available, and content is bounded above the bottom navigation rather than permanently obscured.
3. Font-scale-2 review exposed a broken wrapped Fitness label and a verbose fixed identity/date header. Compact mode now uses semantic icon-only navigation, a short visible demo badge plus information disclosure, full-width large-text controls, and non-breaking value/unit pairing where Russian metadata otherwise orphaned the unit.

A silent emulator walkthrough was captured separately as session/PR evidence and is intentionally not committed as repository binary data. The final 81.1s chart/state recording exercises launch, chart tap/scrub selection, exact values, all consumer tabs, month range, rapid Empty/Error/Normal fixture-mode switching, return to Normal, rotation, tab recovery, and force-stop/relaunch. Recording SHA256: `6a20d335e702e41e53c61978468a6a327dfc44c1bb8ec34ea53b9c908b76ffe5`.

## Emulator-only performance measurements

These numbers are not universal performance claims. They were measured with the final committed `tools/measure_performance.py` on the same Android 14 software-rendered emulator, same display script, debug APKs, three cold starts, three warm starts, and three separated navigation/scroll runs. Injected `adb` input and SwiftShader materially affect frame timings. The compared “before” APK was the previous PR head `a0e32ac`; its content was shorter because the corrective exact-values/coverage UI did not yet exist.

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
- Emulator frame measurements are strongly affected by SwiftShader, host load, and injected input; they document the tested environment rather than device quality.
- The bundled 30-day fixture is contiguous, so missing-day gaps are validated by unit/semantic logic rather than shown as a default visual fixture gap.
- The chart/state matrix is a representative axis-crossing set, not every Cartesian permutation; the separate large-font matrix exhaustively covers 320/390dp × EN/RU × light/dark at font scale 2.0.
- The compact Android preview intentionally exposes fewer advanced/power-user diagnostics than the adaptive web dashboard.
- Health Connect integration and the authenticated TLS tenant-bound read-only gateway remain future blockers for any live mode.
