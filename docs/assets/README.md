# Documentation Assets

This directory contains the repository logo and README screenshots.

## Screenshot policy

The dashboard screenshots intentionally use deterministic synthetic health data, not a real person's Google account. They are documentation fixtures and must not be treated as evidence of live Google API behavior.

When updating the UI, retake desktop and mobile screenshots together so the README does not mix old and new visual states. Use the deterministic capture harness against a running production build:

```bash
# terminal 1 — from the repository root
cd astrojs && npm run build && HOST=127.0.0.1 PORT=4321 node server.mjs

# terminal 2 — from the repository root
node scripts/capture-dashboard-screenshots.mjs
```

The harness intercepts only browser `/api/*` calls through CDP; it never uses Google credentials or live health data. Check at minimum:

- overview desktop
- overview mobile
- trends desktop
- zones desktop
- inspector desktop

Keep images reasonably compressed; these files are loaded by GitHub README viewers.

## Logo usage

`logo.svg` is the canonical vector asset. `logo-512.png` is a raster convenience export for contexts that cannot consume SVG. The heartbeat/pulse motif is original to this repository; do not replace it with Google-owned trademarks or copied third-party artwork.
