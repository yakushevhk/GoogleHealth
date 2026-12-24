# Documentation Index

This directory contains the detailed reference material for the repository. Start with the root [README](../README.md) for orientation and [START](../START.md) for credentials/setup, then use these pages as the maintenance and operations reference.

## Generated canonical reference

These files are generated from `spec/` by `scripts/generate-docs.py`; do not edit them directly:

| Document | Contents |
|----------|----------|
| [tools.md](tools.md) | All 35 MCP tools, annotations, parameters, and behavior notes |
| [data-types.md](data-types.md) | All 50 Google Health API v4/v4beta data types, capabilities, key fields, and gotchas |
| [mcp-resources-prompts.md](mcp-resources-prompts.md) | MCP resources, resource templates, and prompts |

Regenerate after a canonical Rust/spec change:

```bash
python3 scripts/check-parity.py --update-spec
python3 scripts/check-parity.py
python3 scripts/generate-docs.py
```

## Manually curated reference

| Document | Contents |
|----------|----------|
| [language-parity.md](language-parity.md) | Implementation matrix, parity contract, transport differences, and reference-first workflow |
| [operations.md](operations.md) | Production deployment, reverse proxy, security checklist, reliability behavior, troubleshooting |
| [dashboard.md](dashboard.md) | Dashboard request flow, security model, UI invariants, extension and validation guidance |
| [development.md](development.md) | Commenting, documentation, commit-history, and implementation quality standards |
| [competitive-gap-analysis.md](competitive-gap-analysis.md) | Dated official/competitor feature comparison and remediation matrix |
| [benchmarks.md](benchmarks.md) | Reproducible local synthetic MCP stdio benchmark method and results |
| [redesign-validation.md](redesign-validation.md) | Health Canvas dashboard redesign evidence, accessibility/performance audits, and synthetic visual captures |
| [behavioral-conformance.md](behavioral-conformance.md) | Synthetic cross-language write/validation conformance evidence |

## Visual assets

- [assets/README.md](assets/README.md) — screenshot policy, synthetic-data notice, and logo usage

## Language-specific guides

- [Rust reference implementation](../README.md#quick-start) and [ARCHITECTURE](../ARCHITECTURE.md)
- [Go](../go/README.md)
- [TypeScript/Bun](../ts/README.md)
- [Python](../py/README.md)
- [C](../c/README.md)
- [Zig](../zig/README.md)
- [PHP](../php/README.md)
- [Astro dashboard](../astrojs/README.md)
