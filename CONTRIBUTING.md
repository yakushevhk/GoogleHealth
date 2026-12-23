# Contributing to Google Health MCP Server

Thank you for your interest in contributing! This project provides MCP (Model Context Protocol) servers for the Google Health API v4 in multiple languages.

## Getting Started

1. Fork the repository
2. Clone your fork
3. Create a feature branch: `git checkout -b feature/my-change`
4. Make your changes
5. Run tests (see below)
6. Commit and push
7. Open a Pull Request

## Development Setup

### Prerequisites

- **Rust 1.89+** — for the reference implementation
- **Go 1.26.12+** — for the Go implementation
- **Bun** — for the TypeScript implementation
- **Python 3.11+** — for the Python implementation
- **C compiler + libcurl-dev** — for the C implementation (`cd c && make`)
- **Zig 0.16** — for the Zig implementation
- **PHP 8.0+ CLI + ext-curl** — for the PHP implementation
- **Google Cloud project** with OAuth2 credentials (see [START.md](START.md))

### Running Tests

```bash
# Rust
cargo test

# Go
cd go && go test ./... -v

# Dashboard (Astro.js)
cd astrojs && npm test

# TypeScript
cd ts && bun install --frozen-lockfile && bun test && bunx tsc --noEmit

# Python
cd py && python3.11 -m pip install -e . && python3.11 -m unittest discover -s tests
python3.11 -m ruff check py/ oauth_health.py scripts/

# Dashboard typecheck + build
cd astrojs && npm ci && npm run check && npm test && npm run build

# C and Zig
cd c && make
cd zig && zig fmt --check src/*.zig build.zig && zig build -Doptimize=ReleaseSmall

# PHP lint
php -l php/main.php && php -l php/metadata.php

# Cross-implementation conformance (all impls vs spec/)
cargo build && python3 scripts/check-parity.py
```

## Project Structure

The reference implementation is in **Rust** (`src/`). Go, TypeScript, and Python must maintain 1:1 parity with the Rust version. C, Zig, and PHP are partial implementations (same 15-tool core set); align them with Rust where implemented.

```
src/        # Rust (reference) — 35 tools, 39 types
go/         # Go — full parity
ts/         # TypeScript (Bun) — full parity
py/         # Python — full parity
c/          # C — partial (15 tools)
zig/        # Zig — partial (15 tools)
php/        # PHP — partial (15 tools)
spec/       # Canonical snapshots of tools/resources/prompts/types
scripts/    # check-parity.py — cross-impl conformance check
astrojs/    # Web dashboard (read + write)
```

## Parity Requirements

When adding a new tool or data type:

1. Implement it in Rust first (`src/tools.rs`, `src/types.rs`)
2. Port to Go (`go/tools_*.go`, `go/types.go`)
3. Port to TypeScript (`ts/src/tools.ts`, `ts/src/types.ts`)
4. Port to Python (`py/google_health_mcp/tools.py`, `py/google_health_mcp/types.py`)
5. Regenerate the spec and verify conformance: `python3 scripts/check-parity.py --update-spec` then `python3 scripts/check-parity.py`
6. Regenerate reference documentation: `python3 scripts/generate-docs.py`
7. Update README.md with the new tool/type documentation

## Code Style

- **Rust**: Follow standard `rustfmt` formatting. Comments in English.
- **Go**: Follow `gofmt` and Go conventions. Comments in English.
- **TypeScript**: Use TypeScript strict mode. Minimize `any` usage.
- **Python**: Follow PEP 8. Use type hints where practical.

## Commit Messages

Use clear, descriptive commit messages:

```
feat: add swim_lengths data type support
fix: handle 403 error in HRV trend tool
docs: update START.md with new scopes
test: add filter builder tests for daily types
```

## Security

**Never commit credentials.** The `.gitignore` excludes `.env`, `health_token.json`, and `raw_api_responses.json`. If you discover a security issue, please report it privately rather than opening a public issue.

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).
