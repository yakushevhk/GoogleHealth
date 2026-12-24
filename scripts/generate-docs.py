#!/usr/bin/env python3
"""Generate Markdown reference documentation from the canonical MCP spec.

The Rust implementation is the source of truth for the protocol surface, and
`spec/` is the machine-readable snapshot of that surface.  Keeping these docs
generated prevents the human-readable reference from drifting when a tool,
resource, prompt, or data type changes.
"""

import json
from collections import defaultdict
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
SPEC = ROOT / "spec"
DOCS = ROOT / "docs"

GENERATED_NOTE = (
    "<!-- GENERATED FROM spec/ BY scripts/generate-docs.py; "
    "edit the Rust reference/spec and regenerate instead of editing this file. -->\n\n"
)


def load_spec(name: str) -> list[dict[str, Any]]:
    """Load one canonical spec JSON array with a clear error if it is missing."""
    path = SPEC / name
    if not path.exists():
        raise SystemExit(f"missing {path}; run scripts/check-parity.py --update-spec")
    return json.loads(path.read_text())


def md(text: Any) -> str:
    """Escape text for use inside a Markdown table cell."""
    return str(text).replace("|", "\\|").replace("\n", "<br>")


def schema_type(prop: dict[str, Any]) -> str:
    """Render a compact JSON Schema type, including nullable union types."""
    value = prop.get("type", "any")
    if isinstance(value, list):
        return " or ".join(str(v) for v in value)
    if "$ref" in prop:
        return prop["$ref"].rsplit("/", 1)[-1]
    return str(value)


def tool_groups(tools: list[dict[str, Any]]) -> list[tuple[str, list[dict[str, Any]]]]:
    """Group tools by operational area while preserving canonical spec order."""
    groups = [
        ("Daily summaries", {"today", "yesterday", "summary"}),
        ("Analytics and trends", {
            "compare_health_periods", "get_hrv_recovery_trend",
            "get_temperature_summary", "get_trends", "clear_cache",
        }),
        ("Data points and synchronization", {
            "list_data_points", "get_data_point", "reconcile_data_points",
            "sync_data_points", "rollup_data_points", "daily_rollup_data_points",
        }),
        ("Writes", {
            "create_data_point", "add_weight_sample", "add_hydration_log",
            "add_sleep_session", "add_exercise_session", "add_nutrition_log",
            "patch_data_point",
        }),
        ("Deletes", {
            "delete_data_point", "batch_delete_data_points", "delete_by_filter",
        }),
        ("Profile, settings, and devices", {
            "get_profile", "update_profile", "get_settings", "update_settings",
            "get_identity", "get_irn_profile", "list_paired_devices",
            "get_paired_device",
        }),
        ("Export and discovery", {
            "export_exercise_tcx", "list_data_types", "describe_data_type",
        }),
    ]
    assigned = set().union(*(names for _, names in groups))
    unknown = [tool for tool in tools if tool["name"] not in assigned]
    if unknown:
        names = {tool["name"] for tool in unknown}
        groups.append(("Other tools", names))
    return [(title, [tool for tool in tools if tool["name"] in names]) for title, names in groups]


def generate_tools() -> str:
    """Generate the complete tool reference from `spec/tools.json`."""
    tools = load_spec("tools.json")
    lines = [
        "# MCP Tool Reference",
        "",
        GENERATED_NOTE.strip(),
        "",
        f"The canonical surface contains **{len(tools)} tools**. Rust (`src/`) is the reference; Go, TypeScript, and Python expose the same schemas. C, Zig, and PHP document their smaller supported subset in their own README files.",
        "",
        "Annotations use the MCP hints: `readOnlyHint=true` means the tool does not intentionally mutate Google Health state; `destructiveHint=true` means it can delete or overwrite data.",
        "",
    ]
    for title, grouped in tool_groups(tools):
        if not grouped:
            continue
        lines += [f"## {title}", ""]
        for tool in grouped:
            annotations = tool.get("annotations") or {}
            hints = []
            if annotations.get("readOnlyHint"):
                hints.append("read-only")
            if annotations.get("destructiveHint"):
                hints.append("destructive")
            suffix = f" ({', '.join(hints)})" if hints else ""
            lines += [f"### `{tool['name']}`{suffix}", "", tool.get("description", ""), ""]
            schema = tool.get("inputSchema") or {}
            properties = schema.get("properties") or {}
            required = set(schema.get("required") or [])
            if properties:
                lines += [
                    "| Parameter | Type | Required | Description |",
                    "|-----------|------|:--------:|-------------|",
                ]
                for name, prop in properties.items():
                    lines.append(
                        f"| `{md(name)}` | `{md(schema_type(prop))}` | "
                        f"{'yes' if name in required else 'no'} | {md(prop.get('description', '—'))} |"
                    )
                lines.append("")
            else:
                lines += ["No input parameters.", ""]
    return "\n".join(lines).rstrip() + "\n"


def generate_data_types() -> str:
    """Generate the complete data-type registry reference."""
    data_types = load_spec("data-types.json")
    by_category: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for item in data_types:
        by_category[item["category"]].append(item)

    lines = [
        "# Google Health Data Types",
        "",
        GENERATED_NOTE.strip(),
        "",
        f"The registry contains **{len(data_types)} data types**. Filter names are snake_case; API data-type IDs are kebab-case. `time_field` determines the AIP-160 filter field used by `list_data_points` and sync tools.",
        "",
        "## Capability matrix",
        "",
        "| Type | API | Category | Operations | List | Rollup | Daily rollup | Writable | Reconcilable | Time field | Page cap | Range days |",
        "|------|-----|----------|------------|:----:|:------:|:------------:|:--------:|:------------:|------------|---------:|-----------:|",
    ]
    for item in data_types:
        yes_no = lambda value: "yes" if value else "—"
        lines.append(
            f"| `{item['id']}` | `{item.get('api_version', 'v4')}` | {item['category']} | "
            f"{md(', '.join(item.get('operations', [])))} | {yes_no(item['listable'])} | "
            f"{yes_no(item['rollup'])} | {yes_no(item['daily_rollup'])} | {yes_no(item['writable'])} | "
            f"{yes_no(item['reconcilable'])} | `{item['time_field']}` | {item['page_cap']} | {item['rollup_range_days']} |"
        )

    for category in sorted(by_category):
        lines += ["", f"## {category.replace('_', ' ').title()}", ""]
        for item in by_category[category]:
            lines += [
                f"### `{item['id']}`",
                "",
                item["description"],
                "",
                f"- API channel: `{item.get('api_version', 'v4')}`",
                f"- Record type: `{item.get('record_type', 'unknown')}`",
                f"- Official operations: {', '.join(f'`{op}`' for op in item.get('operations', [])) or '—'}",
                f"- OAuth scopes: {', '.join(f'`{scope}`' for scope in item.get('scopes', [])) or '—'}",
                f"- Filter name: `{item['filter_name']}`",
                f"- Time field: `{item['time_field']}`",
                f"- Key fields: {', '.join(f'`{field}`' for field in item.get('key_fields', [])) or '—'}",
            ]
            gotchas = item.get("gotchas") or []
            if gotchas:
                lines.append("- Gotchas:")
                lines.extend(f"  - {gotcha}" for gotcha in gotchas)
            lines.append("")
    return "\n".join(lines).rstrip() + "\n"


def generate_protocol() -> str:
    """Generate the resource/prompt reference from canonical MCP metadata."""
    resources = load_spec("resources.json")
    templates = load_spec("resource-templates.json")
    prompts = load_spec("prompts.json")
    lines = [
        "# MCP Resources and Prompts",
        "",
        GENERATED_NOTE.strip(),
        "",
        "## Resources",
        "",
        "| URI | Name | MIME type | Description |",
        "|-----|------|-----------|-------------|",
    ]
    for resource in resources:
        lines.append(
            f"| `{resource['uri']}` | {md(resource['name'])} | `{resource['mimeType']}` | {md(resource['description'])} |"
        )
    lines += ["", "## Resource templates", "", "| URI template | Name | MIME type | Description |", "|--------------|------|-----------|-------------|"]
    for template in templates:
        lines.append(
            f"| `{template['uriTemplate']}` | {md(template['name'])} | `{template['mimeType']}` | {md(template['description'])} |"
        )
    lines += ["", "## Prompts", ""]
    for prompt in prompts:
        lines += [f"### `{prompt['name']}` — {prompt.get('title', prompt['name'])}", "", prompt.get("description", ""), ""]
        arguments = prompt.get("arguments") or []
        if arguments:
            lines += ["| Argument | Required | Description |", "|----------|:--------:|-------------|"]
            for arg in arguments:
                lines.append(
                    f"| `{arg['name']}` | {'yes' if arg.get('required') else 'no'} | {md(arg.get('description', '—'))} |"
                )
            lines.append("")
    return "\n".join(lines).rstrip() + "\n"


def main() -> None:
    """Write all generated reference pages atomically enough for documentation use."""
    DOCS.mkdir(exist_ok=True)
    outputs = {
        "tools.md": generate_tools(),
        "data-types.md": generate_data_types(),
        "mcp-resources-prompts.md": generate_protocol(),
    }
    for filename, content in outputs.items():
        path = DOCS / filename
        path.write_text(content)
        print(f"wrote {path.relative_to(ROOT)} ({len(content.splitlines())} lines)")


if __name__ == "__main__":
    main()
