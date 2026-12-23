# Development and Documentation Standards

This document describes how changes should be organized so the repository remains understandable across seven language implementations.

## Commenting standard

Comments are part of the public maintenance contract in this repository, but they must stay useful rather than noisy.

Write comments for:

- exported/public types and functions;
- protocol invariants and security boundaries;
- retry, idempotency, token-refresh, cache-invalidation, and time-zone behavior;
- validation rules that come from Google Health API behavior rather than local preference;
- workarounds for upstream SDK differences;
- memory ownership and lifetime rules in C/Zig;
- non-obvious async/concurrency behavior.

Do not write comments that merely restate the next line (`// increment i`). Prefer precise names and small helpers first. A good comment explains *why* the code exists or what invariant it protects.

## Documentation layers

| Layer | Owner | Update trigger |
|-------|-------|----------------|
| `README.md` | manually curated | user-facing capability or quick-start change |
| `START.md` | manually curated | Google Cloud/OAuth/setup flow change |
| `ARCHITECTURE.md` | manually curated | control flow, auth, transport, cache, or concurrency change |
| `docs/tools.md` | generated | tool schema/description/metadata change |
| `docs/data-types.md` | generated | data-type registry change |
| `docs/mcp-resources-prompts.md` | generated | resource/prompt metadata change |
| language `README.md` files | manually curated | implementation-specific behavior or commands |
| `.skills/` | agent-facing context | maintenance workflow or repo gotcha change |

## Commit/history standard

Keep history readable by making focused commits:

- one language implementation per commit when the work is independent;
- one generated-docs/spec commit when the canonical surface changes;
- one CI/deployment commit for pipeline-only changes;
- no secrets, local snapshots, generated binaries, or editor files;
- commit messages in the form `area: imperative summary` when practical.

Examples:

```text
rust: document token refresh invariants
go: preserve stateless HTTP transport
docs: regenerate MCP reference
zig: implement summary fan-out
```

## Implementation quality bar

Before pushing a language-specific change:

1. format and lint that language;
2. run its tests/build;
3. run `python3 scripts/check-parity.py` if the MCP surface or registry behavior changed;
4. regenerate spec and generated docs if Rust-visible metadata changed;
5. update CHANGELOG for user-visible changes;
6. inspect `git diff` for credentials and unrelated files.

## Partial implementation policy

C, Zig, and PHP are allowed to remain smaller implementations, but their READMEs must state exactly what is missing. They must not advertise resources/prompts or tools they cannot answer. If a capability bit is exposed during `initialize`, the corresponding MCP method must return a valid response rather than silently failing.
