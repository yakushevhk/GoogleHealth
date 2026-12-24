#!/usr/bin/env python3
"""Local packaging verification without publishing anything to a registry."""

import json
import os
import select
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REPORT = ROOT / "docs" / "packaging-report.json"
BUN_BIN = str(Path.home() / ".bun/bin")
NODE_BIN = "/opt/node-v22/bin"


def run(cmd, cwd=None, timeout=240, env=None):
    started = time.time()
    proc = subprocess.run(cmd, check=False, cwd=cwd, env=env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=timeout)
    return {
        "command": " ".join(str(x) for x in cmd),
        "cwd": str(cwd) if cwd else None,
        "exit_code": proc.returncode,
        "seconds": round(time.time() - started, 2),
        "output_tail": proc.stdout[-2000:],
    }


def env_path():
    env = dict(os.environ)
    env["PATH"] = f"{BUN_BIN}:{NODE_BIN}:{env.get('PATH', '')}"
    env.setdefault("GOOGLE_CLIENT_ID", "synthetic-packaging-client")
    env.setdefault("GOOGLE_CLIENT_SECRET", "synthetic-packaging-secret")
    env.setdefault("GOOGLE_REFRESH_TOKEN", "synthetic-packaging-refresh")
    return env


def mcp_initialize(cmd, cwd, env):
    proc = subprocess.Popen(cmd, cwd=cwd, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    try:
        proc.stdin.write(json.dumps({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-11-25", "capabilities": {}, "clientInfo": {"name": "packaging", "version": "1"}}}) + "\n")
        proc.stdin.flush()
        ready, _, _ = select.select([proc.stdout], [], [], 8)
        line = proc.stdout.readline() if ready else ""
        return proc.returncode is None and '"result"' in line
    except (OSError, ValueError):
        return False
    finally:
        proc.kill()
        proc.wait()


def check_npm(report):
    env = env_path()
    pack = run(["npm", "pack", "--ignore-scripts"], ROOT / "ts", env=env)
    report["steps"].append(pack)
    if pack["exit_code"] != 0:
        report["npm"] = {"passed": False, "reason": "npm pack failed"}
        return
    tarballs = sorted((ROOT / "ts").glob("google-health-mcp-ts-*.tgz"), key=lambda p: p.stat().st_mtime)
    tarball = tarballs[-1]
    with tarfile.open(tarball) as tf:
        names = tf.getnames()
    files_ok = "package/src/index.ts" in names and not any(name.endswith(".test.ts") for name in names)
    install = {"passed": False}
    try:
        with tempfile.TemporaryDirectory() as td:
            install_result = run(["npm", "install", "--ignore-scripts", str(tarball)], td, timeout=240, env=env)
            report["steps"].append(install_result)
            bin_path = Path(td) / "node_modules" / ".bin" / "google-health-mcp-ts"
            if install_result["exit_code"] == 0 and bin_path.exists():
                install = {"passed": mcp_initialize([str(bin_path)], td, env), "bin": str(bin_path.name), "files_ok": files_ok, "file_count": len(names)}
    finally:
        tarball.unlink(missing_ok=True)
    install.setdefault("files_ok", files_ok)
    install.setdefault("file_count", len(names))
    install["passed"] = bool(install.get("passed")) and files_ok
    report["npm"] = install


def check_python(report):
    py = ROOT / "py"
    with tempfile.TemporaryDirectory() as td:
        build = run([str(py / ".venv/bin/python"), "-m", "build", "--outdir", td], py, timeout=240)
        report["steps"].append(build)
        wheel = next(Path(td).glob("*.whl"), None)
        sdist = next(Path(td).glob("*.tar.gz"), None)
        result = {"build_passed": build["exit_code"] == 0, "wheel": wheel.name if wheel else None, "sdist": sdist.name if sdist else None}
        if wheel:
            with zipfile.ZipFile(wheel) as zf:
                names = zf.namelist()
            result["wheel_has_package"] = any(n.startswith("google_health_mcp/server.py") for n in names)
            result["wheel_has_entrypoint"] = any(n.endswith("entry_points.txt") for n in names)
        if sdist:
            with tarfile.open(sdist) as tf:
                names = tf.getnames()
            result["sdist_has_package"] = any(n.endswith("google_health_mcp/server.py") for n in names)
            result["sdist_has_pyproject"] = any(n.endswith("pyproject.toml") for n in names)
        # Validate installation in an isolated venv. Dependencies resolve from the configured pip index;
        # this is local installation verification only and does not publish artifacts.
        if wheel and build["exit_code"] == 0:
            venv_dir = Path(td) / "venv"
            python_exe = sys.executable if sys.version_info >= (3, 11) else shutil.which("python3.11")
            if not python_exe:
                result["venv_error"] = "Python >=3.11 executable not found"
            else:
                subprocess.run([python_exe, "-m", "venv", str(venv_dir)], check=True, stdout=subprocess.DEVNULL)
            if (venv_dir / "bin/python").exists():
                vpy = venv_dir / "bin/python"
                install = run([str(vpy), "-m", "pip", "install", str(wheel)], td, timeout=240)
                report["steps"].append(install)
                test_env = dict(os.environ, GOOGLE_CLIENT_ID="synthetic", GOOGLE_CLIENT_SECRET="synthetic", GOOGLE_REFRESH_TOKEN="synthetic")
                import_check = run([str(vpy), "-c", "import google_health_mcp.server; print('import-ok')"], td, timeout=30, env=test_env)
                report["steps"].append(import_check)
                result["venv_install_passed"] = install["exit_code"] == 0
                result["venv_import_passed"] = import_check["exit_code"] == 0 and "import-ok" in import_check["output_tail"]
        result["passed"] = all(result.get(k) for k in ["build_passed", "wheel", "sdist", "wheel_has_package", "wheel_has_entrypoint", "sdist_has_package", "sdist_has_pyproject", "venv_install_passed", "venv_import_passed"])
        report["python"] = result


def check_native(report):
    rust = run(["cargo", "build", "--release"], ROOT, timeout=600)
    go_env = dict(os.environ, PATH=f"/usr/local/go/bin:{os.environ.get('PATH', '')}")
    go = run(["go", "build", "-o", "google-health-mcp", "."], ROOT / "go", timeout=240, env=go_env)
    report["steps"].extend([rust, go])
    rust_bin = ROOT / "target/release/google-health-mcp"
    go_bin = ROOT / "go/google-health-mcp"
    report["rust"] = {"passed": rust["exit_code"] == 0 and rust_bin.exists(), "artifact": "target/release/google-health-mcp", "bytes": rust_bin.stat().st_size if rust_bin.exists() else 0}
    report["go"] = {"passed": go["exit_code"] == 0 and go_bin.exists(), "artifact": "go/google-health-mcp", "bytes": go_bin.stat().st_size if go_bin.exists() else 0}


def main():
    report = {"schema": "google-health-packaging-check/v1", "published": False, "steps": []}
    check_npm(report)
    check_python(report)
    check_native(report)
    passed = all(report[key]["passed"] for key in ["npm", "python", "rust", "go"])
    report["passed"] = passed
    REPORT.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n")
    print(f"packaging check: {'PASS' if passed else 'FAIL'}; npm={report['npm']['passed']} python={report['python']['passed']} rust={report['rust']['passed']} go={report['go']['passed']}")
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
