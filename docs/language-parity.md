# Language Implementations and Parity

This repository is deliberately multi-language. The implementations are not independent products: Rust is the reference contract, and the other implementations either reproduce that contract exactly or document a smaller supported subset.

## Support matrix

| Implementation | Status | Tools | Resources | Prompts | Data types | Transport |
|----------------|--------|------:|:---------:|:-------:|-----------:|-----------|
| Rust (`src/`) | Reference / production | 35 | yes | yes | 50 | stdio + Streamable HTTP/SSE |
| Go (`go/`) | Full parity / production | 35 | yes | yes | 50 | stdio + stateless Streamable HTTP |
| TypeScript/Bun (`ts/`) | Full parity / production | 35 | yes | yes | 50 | stdio + stateless Streamable HTTP |
| Python (`py/`) | Full parity / production | 35 | yes | yes | 50 | stdio + Streamable HTTP |
| C (`c/`) | maintained core subset | 15 | no | no | 50 | stdio + minimal POST-only HTTP |
| Zig (`zig/`) | maintained core subset | 15 | no | no | 50 | stdio + minimal POST-only HTTP |
| PHP (`php/`) | maintained core subset | 15 | no | no | 50 | stdio + minimal POST-only HTTP |

The core subset in C/Zig/PHP is useful for embedded or dependency-constrained environments, but it is not represented as full parity. Use Rust, Go, TypeScript, or Python when writes, deletes, analytics, complete summaries, MCP resources, or MCP prompts are required.

## Reference-first workflow

1. Change the Rust implementation first (`src/`).
2. Port the behavioral and schema-visible change to Go, TypeScript, and Python.
3. Port it to C, Zig, and PHP when the affected behavior is inside their supported subset.
4. Regenerate the canonical snapshots when the MCP-visible surface changes:
   ```bash
   cargo build
   python3 scripts/check-parity.py --update-spec
   python3 scripts/check-parity.py
   ```
5. Regenerate the human-readable reference docs:
   ```bash
   python3 scripts/generate-docs.py
   ```
6. Update README/CHANGELOG entries when users can observe the change.

`spec/` is therefore both a conformance fixture and the source for generated documentation. Do not edit `docs/tools.md`, `docs/data-types.md`, or `docs/mcp-resources-prompts.md` by hand.

## What parity means

Full parity covers more than tool names:

- exact MCP tool names, titles, descriptions, annotations, and input schemas;
- identical resources, resource templates, and prompt metadata;
- identical 50-type registry metadata;
- OAuth refresh-token form encoding and single-flight refresh behavior;
- 401 recovery, bounded retry/backoff, and idempotency-aware mutation retries;
- structured tool results and classified error payloads with actionable `next_steps`;
- cache invalidation after writes;
- HTTP-mode API-key enforcement, constant-time bearer comparison, and Host validation.

The conformance checker (`scripts/check-parity.py`) launches every implementation over stdio and compares the canonical spec. It checks schema-visible parity for the full implementations and registry/subset correctness for partial implementations. CI also runs `scripts/check-behavioral-parity.py`, a no-upstream synthetic conformance harness that compares representative dry-run payload construction and write/range validation semantics across Rust, Go, TypeScript, and Python, plus `scripts/smoke-http.py`, which verifies liveness, Host validation, bearer-key enforcement, and authenticated Streamable HTTP initialization for all four full implementations.

## Transport notes

MCP clients normally use stdio for local integrations. HTTP mode exists for remote clients and the dashboard/proxy use case.

- Rust uses the `rust-mcp-sdk`/`rust-mcp-axum` Streamable HTTP stack.
- Go explicitly enables mcp-go stateless mode (`WithStateLess(true)`) so simple one-request clients do not need session negotiation.
- TypeScript creates a fresh stateless transport per POST.
- Python uses the Streamable HTTP support provided by the `mcp` SDK.
- C, Zig, and PHP intentionally implement a minimal POST-only transport: one JSON-RPC request per connection, `202` for notifications, no SSE and no server-side sessions.

All HTTP implementations require `MCP_API_KEY`, compare bearer keys in constant time, reject unexpected Host headers, and expose unauthenticated `/health` only for liveness checks.

## Choosing an implementation

Choose **Rust** when you want the reference behavior, smallest native binary, and first implementation of new features.

Choose **Go** when you want a small static binary with straightforward cross-compilation and deployment.

Choose **TypeScript/Bun** when the server is embedded in a JavaScript toolchain or you need fast iteration close to the dashboard.

Choose **Python** when operations/research teams need easy inspection and local scripting.

Choose **C, Zig, or PHP** only when their documented core subset is sufficient and the runtime constraints justify the reduced surface.
