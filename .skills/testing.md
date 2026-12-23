# Testing Guide

## Test Commands

```bash
# Rust: unit tests, formatting, lint
cargo test
cargo fmt --check
cargo clippy --all-targets -- -D warnings

# Go: format, vet, tests, build
cd go && test -z "$(gofmt -l .)" && go vet ./... && go test ./... -v && go build ./...

# TypeScript: dependencies, unit tests, typecheck
cd ts && bun install --frozen-lockfile && bun test && bunx tsc --noEmit

# Python: editable install, unit tests, lint
cd py && python3.11 -m pip install -e . && python3.11 -m unittest discover -s tests
python3.11 -m ruff check py/ oauth_health.py scripts/

# Dashboard: typecheck, unit tests, production build
cd astrojs && npm ci && npm run check && npm test && npm run build

# Partial implementations
cd c && make
cd zig && zig fmt --check src/*.zig build.zig && zig build -Doptimize=ReleaseSmall
php -l php/main.php && php -l php/metadata.php

# Cross-implementation conformance (all impls vs spec/)
cargo build && python3 scripts/check-parity.py
```

## Security Audit Commands

```bash
cargo audit
(cd go && govulncheck ./...)
(cd ts && bun audit)
(cd py && pip-audit --skip-editable)
(cd astrojs && npm audit)
```

## Docker Builds

```bash
# Rust MCP server
docker build -t googlehealth-mcp .

# Dashboard
cd astrojs && docker build -t googlehealth-dashboard .
```

## CI/CD

GitHub Actions runs on push/PR to main:
- **Rust**: fmt, clippy, tests, release build
- **Go**: gofmt, vet, tests, build
- **TypeScript**: frozen install, tests, typecheck
- **Python**: unit tests, import check, ruff
- **Dashboard**: npm check, tests, build
- **Parity**: cross-language `scripts/check-parity.py`
- **C/Zig/PHP**: builds/lint plus stdio/HTTP smoke tests
- **Docker**: root MCP image build
- **Security scans**: cargo audit, govulncheck, pip-audit, npm audit, Bun audit

Release workflow: tags matching `v*` build multi-arch Rust binaries, Go binaries for five targets, static Zig musl binaries, a PHP phar, a Python sdist/wheel, checksums, and a multi-arch GHCR image with SBOM/provenance attestations.

## Adding Tests

- Rust: add `#[cfg(test)]` modules in the same file
- Go: add `*_test.go` files in the same package
- TypeScript: add `*.test.ts` under `ts/src/`
- Python: add `test_*.py` under `py/tests/`
- Dashboard: add `*.test.ts` in `astrojs/tests/`
