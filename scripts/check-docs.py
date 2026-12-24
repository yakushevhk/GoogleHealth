#!/usr/bin/env python3
"""Documentation consistency checks for the public repository.

Checks are intentionally static and deterministic: required docs exist, implementation
claims stay truthful, local Markdown links resolve, example env files contain no
prefilled secrets, and onboarding mentions the isolated synthetic path.
"""

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REQUIRED = [
    "README.md",
    "START.md",
    "SECURITY.md",
    "CHANGELOG.md",
    ".env.example",
    "docker-compose.demo.yml",
    "demo/synthetic-fixtures.json",
    "demo/golden/summary-2026-01-02.json",
    "docs/mock-conformance.md",
    "docs/release-validation.md",
    "docs/mock-conformance-report.json",
    "docs/reliability-report.json",
    "docs/packaging-report.json",
    "docs/competitive-gap-analysis.md",
    "docs/benchmarks.md",
    "docs/benchmark-latest.json",
    "docs/behavioral-conformance.md",
]

failures = []

for rel in REQUIRED:
    if not (ROOT / rel).exists():
        failures.append(f"missing required file: {rel}")

readme = (ROOT / "README.md").read_text() if (ROOT / "README.md").exists() else ""
start = (ROOT / "START.md").read_text() if (ROOT / "START.md").exists() else ""

for phrase in [
    "15 core tools / 50-type metadata",
    "35 tools / 50 types",
    "check-mock-conformance.py",
    "docker-compose.demo.yml",
]:
    if phrase not in readme:
        failures.append(f"README missing truthful onboarding phrase: {phrase}")

for phrase in [
    "fully isolated synthetic demo",
    "GOOGLE_HEALTH_API_BASE",
    "GOOGLE_OAUTH_TOKEN_URL",
    "read-only scopes by default",
    "not** presented as full implementations",
]:
    if phrase not in start:
        failures.append(f"START missing required onboarding guidance: {phrase}")

if "partial implementations" not in readme or "full 35-tool surface" in readme.split("C, Zig, and PHP", 1)[-1][:200]:
    failures.append("README partial-implementation scope is unclear")

# .env.example must contain only empty values or documented demo comments.
env_example = (ROOT / ".env.example").read_text() if (ROOT / ".env.example").exists() else ""
for line in env_example.splitlines():
    stripped = line.strip()
    if not stripped or stripped.startswith("#"):
        continue
    if "=" not in stripped:
        failures.append(f".env.example malformed line: {line}")
        continue
    key, value = stripped.split("=", 1)
    secret_keys = {"GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REFRESH_TOKEN", "MCP_API_KEY"}
    if key in secret_keys and value.strip() and not value.strip().startswith("#"):
        failures.append(f".env.example prefills secret-like {key}")

# Resolve ordinary relative Markdown links, ignoring anchors, external URLs, and mailtos.
for md in [ROOT / "README.md", ROOT / "START.md", *sorted((ROOT / "docs").glob("*.md"))]:
    text = md.read_text()
    for match in re.finditer(r"\[[^\]]+\]\(([^)\s]+)(?:\s+[^)]*)?\)", text):
        target = match.group(1).split("#", 1)[0]
        if not target or re.match(r"^[a-z]+:", target):
            continue
        if target.startswith("<") or target.endswith(">"):
            target = target.strip("<>")
        resolved = (md.parent / target).resolve()
        try:
            resolved.relative_to(ROOT)
        except ValueError:
            failures.append(f"{md.relative_to(ROOT)} link escapes repository: {target}")
            continue
        if not resolved.exists():
            failures.append(f"{md.relative_to(ROOT)} broken local link: {target}")

# Screenshot references used by README must exist and be non-empty.
for rel in re.findall(r"docs/assets/[A-Za-z0-9_.-]+\.(?:png|svg)", readme):
    path = ROOT / rel
    if not path.exists() or path.stat().st_size == 0:
        failures.append(f"missing/empty README asset: {rel}")

# Golden/report JSON must be valid and synthetic marker data must not look like real credentials.
for rel in ["docs/mock-conformance-report.json", "docs/reliability-report.json", "docs/packaging-report.json"]:
    path = ROOT / rel
    if path.exists():
        try:
            json.loads(path.read_text())
        except json.JSONDecodeError as exc:
            failures.append(f"invalid report JSON {rel}: {exc}")

for path in sorted((ROOT / "demo" / "golden").glob("*.json")):
    try:
        json.loads(path.read_text())
    except json.JSONDecodeError as exc:
        failures.append(f"invalid golden JSON {path.relative_to(ROOT)}: {exc}")

combined = "\n".join(p.read_text(errors="ignore") for p in [ROOT / "demo/synthetic-fixtures.json", ROOT / ".env.example"])
for pattern in [r"ya29\.[A-Za-z0-9_-]{20,}", r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----", r"AIza[0-9A-Za-z_-]{20,}"]:
    if re.search(pattern, combined):
        failures.append(f"credential-looking value matched {pattern}")

if failures:
    print("docs check: FAIL")
    for failure in failures:
        print(f"- {failure}")
    sys.exit(1)
print(f"docs check: PASS ({len(REQUIRED)} required files, links/assets/env/golden validation)")
