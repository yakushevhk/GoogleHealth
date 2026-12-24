#!/usr/bin/env python3
"""Build and smoke-test the TypeScript implementation from a fresh local git clone.

The clone is created from the current repository commit, never from the dirty working
tree. It installs only the TypeScript dependency set, starts the isolated mock through
the conformance harness, and verifies discovery→summary→beta pagination for one full
implementation. This is a packaging/onboarding guard rather than a substitute for the
seven-language matrix in the main checkout.
"""

import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BUN = Path.home() / ".bun/bin/bun"


def run(cmd, cwd, env=None):
    print("+", " ".join(map(str, cmd)))
    subprocess.run([str(x) for x in cmd], cwd=cwd, env=env, check=True)


def main():
    with tempfile.TemporaryDirectory(prefix="googlehealth-clean-smoke-") as tmp:
        clone = Path(tmp) / "repo"
        run(["git", "clone", "--depth", "1", f"file://{ROOT}", str(clone)], ROOT)
        run([BUN, "install", "--frozen-lockfile"], clone / "ts")
        env = dict(os.environ)
        env["PATH"] = f"{BUN.parent}:{env.get('PATH', '')}"
        run([sys.executable, "scripts/check-mock-conformance.py", "--implementation", "typescript"], clone, env)
    print("clean clone smoke: PASS")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
