# AGENTS.md — Instructions for AI Coding Agents

This file provides context for AI agents (Copilot, Cursor, Claude, Trae, etc.) working on this repository.

## Project Summary

Multi-language MCP server for Google Health Connect API v4. One protocol, seven language implementations, one web dashboard.

## Critical Rules

1. **Rust (`src/`) is the reference implementation.** All changes to tools/resources/prompts/types must be made in Rust first, then ported to Go, TypeScript, and Python with 1:1 parity.
2. **Never commit secrets.** Only `.env.example` with empty values. Real credentials go in `.env` (gitignored).
3. **MCP_API_KEY is required for HTTP mode** — no defaults, no fallbacks. All implementations must exit(1) if missing.
4. **Constant-time comparison** for API keys in all HTTP implementations.
5. **35 tools, 4 resources, 3 prompts** — the exact count must be maintained across Go, TS, Python.

## File Map

| Path | Purpose |
|------|---------|
| `src/` | Rust reference implementation |
| `go/` | Go implementation |
| `ts/` | TypeScript (Bun) implementation |
| `py/` | Python implementation |
| `c/` | C implementation (partial, 15 tools) |
| `zig/` | Zig implementation (partial, 15 tools) |
| `php/` | PHP implementation (partial, 15 tools) |
| `astrojs/` | Web dashboard (Astro 7 + ECharts) |
| `spec/` | Canonical tools/resources/prompts/data-types snapshots generated from Rust |
| `scripts/check-parity.py` | Conformance check: diffs every implementation against `spec/` |
| `.github/workflows/` | CI/CD (ci.yml, release.yml) |
| `.skills/` | Detailed context for AI agents |

## Key Files per Implementation

- **Rust**: `src/main.rs`, `src/tools.rs`, `src/types.rs`, `src/auth.rs`
- **Go**: `go/main.go`, `go/tools_*.go`, `go/types.go`, `go/auth.go`, `go/helpers.go`
- **TypeScript**: `ts/src/index.ts`
- **Python**: `py/google_health_mcp/server.py`, `py/google_health_mcp/tools.py`, `py/google_health_mcp/types.py`, `py/google_health_mcp/auth.py`
- **C**: `c/main.c`, `c/auth.c`, `c/http.c` — partial impls also accept `--http` (minimal `POST /mcp` + `MCP_API_KEY`, same security contract)
- **Zig**: `zig/src/main.zig`; **PHP**: `php/main.php` — single files covering stdio + minimal `--http`
- **Dashboard**: `astrojs/src/lib/`, `astrojs/src/pages/`, `astrojs/src/components/`

## Build & Test Quick Reference

```bash
cargo test && cargo fmt --check && cargo clippy --all-targets -- -D warnings  # Rust
cd go && test -z "$(gofmt -l .)" && go vet ./... && go test ./... -v && go build ./...  # Go
cd astrojs && npm ci && npm run check && npm test && npm run build  # Dashboard
cd ts && bun install --frozen-lockfile && bun test && bunx tsc --noEmit  # TypeScript
make test-py                                    # Python tests (uses py/.venv or python3.11)
make lint-py                                    # Python/scripts lint
cd c && make                            # C (needs libcurl-dev)
cd zig && zig fmt --check src/*.zig build.zig && zig build -Doptimize=ReleaseSmall  # Zig
php -l php/main.php && php -l php/metadata.php  # PHP lint
python3 scripts/check-parity.py         # Cross-impl conformance vs spec/
python3 scripts/check-parity.py --update-spec  # Regenerate spec after intentional Rust changes
```

## Documentation

| File | Purpose |
|------|---------|
| README.md | Project overview, quick start, tool reference |
| START.md | Step-by-step setup guide |
| ARCHITECTURE.md | System architecture and data flow |
| CONTRIBUTING.md | How to contribute |
| SECURITY.md | Security policy |
| CHANGELOG.md | Release history |
| .skills/ | Detailed AI agent context |

## Before Submitting Changes

1. Run tests for the language you changed
2. If adding/modifying a tool: update ALL implementations
3. If a tool/resource/prompt/type changed in Rust: run `python3 scripts/check-parity.py --update-spec` to regenerate `spec/`, then `python3 scripts/check-parity.py` must pass
4. Regenerate generated reference docs with `python3 scripts/generate-docs.py` when `spec/` changes
5. Update README.md if tool list changed
6. Update CHANGELOG.md for user-facing changes
7. Ensure no secrets in diff (`git diff`)
