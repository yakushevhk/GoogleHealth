# Android synthetic preview validation

Validation date: 2026-12-24. Evidence is synthetic and emulator-specific. It does not demonstrate production readiness, hardware performance, live Google access, or medical correctness.

## Build integrity

- Debug APK: `app-debug.apk`, 12 MiB class artifact, local/demo only
- Final SHA256: `f3700ea031a98d4042d83f3925770d384b273f4916d26de4ffdff6a94bed1bf2`
- Reproducible local build command: `cd android && ./gradlew --no-daemon testDebugUnitTest assembleDebug`
- Merged manifest contains no `android.permission.INTERNET`; `allowBackup=false`, `fullBackupContent=false`, and cleartext traffic is disabled
- Main-source scan found no `Log.*`, `System.out`, or `println` raw-payload logging

## Automated results

| Check | Result |
|---|---|
| Fixture contract | PASS — 30 days, 4 exercises, 7 sleep sessions |
| Unit tests | PASS — 12 tests, 0 failures, 0 errors, 0 skipped |
| Compose instrumented tests | PASS — 3 tests, 0 failures, 0 skipped |
| Debug assemble | PASS |
| Manifest network audit | PASS — no `INTERNET` permission |
| Synthetic fixture generator contract | PASS |

Unit coverage includes deterministic fixture shape, unknown-field tolerance, null versus numeric zero, inclusive civil ranges, series missingness, exercise duration parsing, exact timed sleep-stage lengths, timezone-independent civil/instant calculations, repository stale-response rejection, empty mode, and non-synthetic fixture rejection.

Compose coverage includes bottom navigation across Today/Fitness/Sleep/Health, date and range controls, settings fixture-mode selection, error state, and retry recovery.

## Emulator interaction evidence

Device context: Android 14 `google_apis/x86_64` emulator on the development VM, SwiftShader software rendering, debug APK.

| Scenario | Result |
|---|---|
| 320dp width | PASS — no horizontal-overflow nodes; content scrolls vertically |
| 360dp width | PASS — no horizontal-overflow nodes |
| 390dp width | PASS — no horizontal-overflow nodes |
| 430dp width | PASS — no horizontal-overflow nodes |
| Landscape tablet | PASS — asymmetric activity/sleep layout, no horizontal-overflow nodes |
| Light/dark themes | PASS — distinct palettes captured |
| Russian locale | PASS — consumer labels, dates, units, and navigation localized |
| Font scale 1.3 | PASS — no header collision; adaptive identity layout |
| Font scale 2.0 | PASS — adaptive stacked identity; scrollable settings/content |
| Rotation/resume | PASS — landscape layout rendered without process crash |
| Process recreation | PASS — manually selected Jan 1 date restored after force-stop/relaunch |
| Airplane mode | PASS — `airplane_mode_on=1`; bundled fixture still rendered 10,000 steps |
| Rapid navigation | PASS — no crash during repeated bottom-tab switching/scrolling |
| Range across tabs | PASS — Month remained visually selected after tab switches |
| Error/zero/empty states | PASS — distinct copy/states; retry recovered normal fixture |
| Reduced-motion setting | Implemented — tab changes use 150 ms fade unless Android animator scale is zero |

## TalkBack and semantics evidence

Android Accessibility Suite/TalkBack was enabled on the emulator. A system notification-permission prompt for the accessibility suite appeared first and was dismissed/allowed before navigation validation. With TalkBack touch exploration active, navigation required the expected double-tap activation and reached the Sleep screen.

Observed semantic evidence:

- exact chart description: `Dec 27: 7,200 steps; … Jan 2: 10,000 steps`;
- bottom navigation labels exposed: Today, Fitness, Sleep, Health;
- Sleep headings and exact-values table exposed;
- color-independent stage text exposed: Awake, REM, Light, Deep;
- measurement values and units exposed as text, not color alone.

The uiautomator dump did not expose chip selected-state inheritance in a simple text-node scan, although the selected chip was visually unambiguous. This is recorded as a residual verification limitation rather than a claimed full screen-reader audit.

## Visual evidence

- [Today/Fitness/Sleep/Health contact sheet](assets/tabs-contact.png)
- [Empty/zero/error/recovery contact sheet](assets/states-contact.png)
- [Dark/Russian/font-scale contact sheet](assets/accessibility-contact.png)
- [Responsive width/tablet contact sheet](assets/responsive-matrix.png)

A 31.2-second silent emulator walkthrough was captured separately at 2.5 MiB. It demonstrates date movement, Fitness, Sleep, Health metric drill-in, settings, and return to Today. The video is session/PR evidence and is intentionally not committed as repository binary data.

## Emulator-only performance measurements

These numbers are not universal performance claims. They were measured on the software-rendered emulator after scripted bottom-navigation cycles and scrolls; injected input and SwiftShader materially affect frame timings.

Final debug-APK measurement after two bottom-navigation cycles and three scroll up/down pairs:

- Cold start `TotalTime` samples: 1736, 1668, 2006, 1628, 1591 ms; median 1668 ms
- Warm start `WaitTime` samples: 115, 106, 61 ms; median 106 ms
- Frames rendered / janky: 260 / 116 (44.62%)
- Frame percentiles: 50th 40 ms, 90th 69 ms, 95th 250 ms, 99th 450 ms
- Pipeline: Skia OpenGL through SwiftShader; high input latency was reported for injected `adb` input

## Honest limitations

- No live mode, OAuth, Google credentials, patient data, Health Connect reads, background sync, analytics, tracking, or remote production connection.
- The local debug APK excludes optional Compose tooling/test-manifest activities; the remaining AndroidX ProfileInstaller receiver is protected by the system `DUMP` permission. This is still not a release artifact.
- Emulator accessibility evidence is not a substitute for a full human TalkBack audit on physical hardware.
- Emulator frame measurements are poor because SwiftShader and injected input are slow; they document the tested environment rather than device quality.
- The compact Android preview intentionally exposes fewer advanced/power-user diagnostics than the adaptive web dashboard.
- Health Connect integration and the authenticated TLS tenant-bound read-only gateway remain future blockers for any live mode.
