# Health Canvas Android preview

Health Canvas Android is an optional native companion preview for the independent open-source GoogleHealth dashboard. It is **not** a production health app and does not connect to Google Health, Health Connect, or any remote service in this stage.

## Why native instead of only the adaptive web dashboard?

The Astro dashboard remains the primary full-featured interface. This native client exists to validate capabilities that a browser cannot provide in the same way:

- lifecycle-aware state restoration after rotation and process recreation;
- native navigation, focus order, semantic headings, TalkBack descriptions, font scaling, and 48dp targets;
- an offline deterministic demo that is useful when developing without credentials;
- a strict local privacy boundary with no `INTERNET` permission, no backup, no tracking, and no medical cache.

It is intentionally read-only and compact; it is not a WebView duplicate and does not replace the web dashboard.


## Synthetic evidence

![Today, Fitness, Sleep, and Health synthetic screens](docs/assets/tabs-contact.png)

![Empty, zero, error, and recovered fixture states](docs/assets/states-contact.png)

![Dark, Russian, and font-scale validation](docs/assets/accessibility-contact.png)

![Responsive emulator width matrix](docs/assets/responsive-matrix.png)

![Font-scale 2.0 navigation before and after](docs/assets/large-font-before-after.png)

![Sleep and fitness font-scale 1.0 before and after](docs/assets/sleep-fitness-font1.0-before-after.png)

![Sleep and fitness font-scale 2.0 before and after](docs/assets/sleep-fitness-font2.0-before-after.png)

Detailed validation results and emulator context are in [`docs/validation.md`](docs/validation.md). The current validation pass is green: fixture contract, 45 unit tests, 15 Compose instrumented tests, offline manifest audit, responsive chart/state matrix, large-font accessibility matrix, focused comparison accessibility matrix, fixture-state captures, and paired emulator performance measurements.

## Current honesty boundary

- Synthetic bundled data only. All values are fictional and generated from the repository's validated public mock fixtures.
- No Google credentials, OAuth, patient data, Health Connect permission reads, background sync, analytics, or tracking.
- No production connector or signed release build.
- No medical score, diagnosis, readiness judgment, or clinical interpretation.
- Measurements are never persisted. Android DataStore stores only UI selections: date, range, theme, locale, units, and demo fixture mode.
- The debug APK is local/demo evidence, not a distributable release.

## Live-data blocker

`astrojs/src/pages/api/summary.ts` is a same-origin dashboard endpoint, not an authenticated multi-user HTTPS mobile API. The native repository boundary is therefore offline-only in this phase. A future live mode first requires a TLS gateway with explicit user authentication, tenant-bound read-only authorization, scoped tokens, rate limiting, audit-safe errors, and transport hardening. This repository does not implement or expose that gateway here.

## Architecture

Kotlin + Jetpack Compose + Material 3:

- `MainActivity.kt` — shell, adaptive icon/label bottom navigation, compact synthetic-provenance disclosure and identity/date controls;
- `ui/HealthCanvasViewModel.kt` — immutable UI state, lifecycle-aware `StateFlow`, bounded date selection, hoisted per-tab lazy scroll restoration, latest-request fixture loading with stale success/failure isolation and explicit stale-response errors, sanitized category-only fixture failures, optimistic settings writes that ignore stale acknowledgements, durable locale application across activity recreation, and explicit settings errors with user-triggered retry;
- `data/FixtureRepository.kt` — repository boundary, offline bundled fixture loader on an IO dispatcher, exact-byte bounded input, strict UTF-8 decoding, pre-model structural JSON scanning for duplicate keys/depth/object/array/string/token budgets, cancellation-aware stale/error/empty/zero/partial/sparse/offset/edge-stage/overlap modes, and positive-interval sleep-stage session/overlap validation that preserves explicit zero-length entries;
- `data/HealthCalculations.kt` — inclusive civil-calendar axes, explicit missing/outside-coverage placeholders, parsed-instant ordering, bounded zero/missing/invalid-aware partial aggregates, 2/7/30-day comparison windows ending at the selected date, and series mapping;
- `data/SettingsStore.kt` — DataStore UI-selection persistence only;
- `ui/Components.kt` and `ui/Screens.kt` — consumer screens, genuinely lazy keyed high-density workout rows, responsive font-scaled chart labels, tap/horizontal-scrub day exploration with compact accessibility summaries/custom actions, exact-value chart alternatives, truthful bounded hypnogram geometry with keyboard/accessibility stage exploration and table fallback, plus offline comparison cards with metric identity/unit/source and exact coverage counts;
- `app/src/main/assets/synthetic-demo.json` — deterministic 30-day synthetic fixture generated by `tools/generate_fixture.py`.

Unknown JSON fields are explicitly ignored as a forward-compatibility policy after strict schema-version, duplicate-key, UTF-8, depth, size and token validation; unknown fields do not change semantics and never bypass structural budgets. Numeric zero remains distinct from missing/null values. Trend axes preserve the full selected civil range, break lines across measurement gaps, and expose exact-value tables. Timed sleep/exercise values use recorded source UTC offsets when present, with device-zone fallback explicitly documented; malformed non-null offsets are never used to infer local instants, and missing timestamps are not interpolated as fact.

The bundled fixture decoder is local-only and bounded: input is limited by exact UTF-8 byte count rather than character count, malformed UTF-8 is rejected without replacement characters, duplicate object keys/nesting/object/array/string/token budgets are enforced by a pre-model structural scanner, schema version 1 and the synthetic flag are required, civil dates must be valid, canonical, unique, sorted, and within the documented 2000–2100 fixture schema horizon, lists/strings/metric nesting are capped, structural numeric values must be non-negative, timed intervals must not be negative, and validation failures use sanitized category-only errors and do not overwrite a previously valid cached fixture. These are structural contract checks, not clinical range judgments. Exercise durations are supported as non-negative whole minutes; malformed, negative, overflowing, or sub-minute-precision values are reported missing rather than silently becoming plausible zero/positive values. Sleep awake stages preserve valid explicit totals and distinguish measured zero, unknown durations, partial coverage, and invalid entries.

The Today screen includes offline 2/7/30-day comparison cards for steps, sleep duration and resting heart rate. Each card names the metric, unit and fixture source, uses average-per-measured-day rather than diagnostic interpretation, preserves zero measurements, and reports exact measured/absent-value/gap-day/outside-coverage/invalid counts for the inclusive windows ending at the selected date.

## Build and test

Requires JDK 17+, Android SDK platform 34, build-tools, platform-tools, and emulator for instrumented checks.

```bash
cd android
./gradlew assembleDebug
./gradlew testDebugUnitTest
./gradlew connectedDebugAndroidTest   # requires a running emulator/device
```

Debug APK output:

```text
app/build/outputs/apk/debug/app-debug.apk
```

The Gradle wrapper pins Gradle. Plugin/dependency versions are pinned in `build.gradle.kts` and `app/build.gradle.kts`. Dependencies are standard AndroidX/Kotlin artifacts; no paid resources are used.

## Performance validation scope

`tools/measure_performance.py` captures cold/warm starts plus separated scripted navigation and scroll frame statistics on the emulator. `tools/verify_chart_state_matrix.py` exercises chart tap/scrub selection, vertical-scroll ownership, exact-value expansion, date boundaries, all consumer tabs, and settings across representative EN/RU, light/dark, 320/390 portrait, tablet-landscape, font-scale 1.0/2.0 cases. `tools/verify_large_font_accessibility.py` runs the comprehensive 320/390dp English/Russian light/dark font-scale-2 emulator matrix, checks compact navigation semantics/touch targets/viewport use, comparison coverage, exact rows, and rotates through all four tabs. `tools/verify_comparison_matrix.py` runs the focused comparison-card matrix across the same 320/390dp EN/RU light/dark font-scale-2 axes, including tab round-trips, overflow scans, rotation restoration, and screenshots. `tools/verify_process_rotation_restore.py` checks force-stop process restoration of a selected valid date plus real rotation. `tools/capture_fixture_state_evidence.py` captures deterministic valid/partial/empty/zero/sparse/offset/overlap/edge-stage states and comparison evidence for zero/sparse/offset modes on the emulator. `tools/record_sleep_fitness_walkthrough.py` installs the local debug APK and records a short silent month-workout/edge-sleep/overlap/rotation/relaunch walkthrough for session evidence; `tools/record_chart_state_walkthrough.py` remains available for the prior chart/state walkthrough. Results are contextual debug/emulator measurements, not hardware performance claims.

## Demo states and accessibility validation scope

The Settings screen can switch deterministic normal, partial, empty, zero, sparse, offset, edge-stage, overlap, and error fixture modes. These modes are development aids to verify recovery, missing/zero semantics, sparse coverage, mixed-offset ordering, dense/unknown/missing sleep stages, and validation failures; they do not represent upstream health conditions. Overlap is intentionally invalid and must surface a sanitized fixture error rather than render corrupted overlap as fact. English and Russian strings are bundled. The UI is designed for portrait/landscape, narrow phones through tablets, system font scaling, light/dark themes, exact chart values, data-table alternatives, and color-independent sleep-stage labels. Chart text scales with the user font, measured labels reserve adaptive insets, colliding range labels are reduced rather than broken, and compact scientific/SI notation is used only when exact axis text cannot fit; exact values remain visible in the selected-point row and table. At font scale 1.5+ or widths below 320dp, navigation uses icon-only tabs with full localized semantic labels/selected state instead of clipped visual words; the verbose provenance copy collapses into a visible demo badge plus a 48dp information disclosure, and range/settings choices stack full width rather than truncating localized words.

Validation must be interpreted in context: emulator startup, frame, and jank measurements describe the tested emulator image and host only, not universal device performance.

## Regenerating the synthetic fixture

```bash
python3 android/tools/generate_fixture.py
```

The generator imports the repository mock implementation rather than copying its series logic. The output is semantic demo data, not a live-upstream snapshot.

## Known limitations

- No live mode, sign-in, or synchronization.
- Accessibility and performance evidence is emulator/host-specific.
- The compact client intentionally exposes fewer power-user diagnostics than the web dashboard.
- Health Connect integration is deliberately out of scope in this phase.
