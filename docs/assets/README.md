# Documentation Assets

This directory contains the repository logo, README screenshots, state captures, and the silent Health Canvas walkthrough.

## Screenshot policy

Dashboard screenshots intentionally use deterministic fictional health data from `demo/synthetic-fixtures.json` through `scripts/mock-google-health.py`; they are not a real person's Google account, patient data, or evidence of live Google API behavior.

When updating the UI, retake desktop and mobile screenshots together so the README does not mix old and new visual states. Current evidence was captured against a production `astrojs` build running on loopback with the authenticated synthetic mock. The browser harness uses Chrome DevTools Protocol only for viewport/theme/input/capture control; it never uses Google credentials or live health data.

Minimum refresh set:

- Today, Fitness, Sleep, Health desktop and mobile
- Health metric-detail drill-in
- 320px responsive captures
- forced dark-theme captures
- setup, loading, empty, zero-vs-missing, and disconnected/error states
- before/after contact sheets (visual redesign and measurement correctness) and silent walkthrough

Keep images reasonably compressed; these files are loaded by GitHub README viewers. Exact validation results and limitations are documented in [`../redesign-validation.md`](../redesign-validation.md).

## Logo usage

`logo.svg` is the canonical vector asset. `logo-512.png` is a raster convenience export for contexts that cannot consume SVG. The heartbeat/pulse motif is original to this repository; do not replace it with Google-owned trademarks or copied third-party artwork.
