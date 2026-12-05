#!/usr/bin/env python3
"""Milestone diagnostic & smoke-test runner for GaussBoard (Python 3 stdlib only)."""

from __future__ import annotations

import argparse
import datetime
import json
import os
import pathlib
import shutil
import subprocess
import sys
from typing import Any

# === CHANGE ONLY THIS CONFIG BLOCK FOR YOUR REPO ===
CONFIG: dict[str, Any] = {
    "app_name": "GaussBoard",
    "required_binaries": ["python", "node"],
    "required_files": [
        "AGENTS.md",
        "package.json",
        "main.js",
        "docs/PRODUCT.md",
        "docs/ARCHITECTURE.md",
        "docs/DECISIONS_AND_TRAPS.md",
        "docs/RUNBOOK.md",
        "docs/modules/implementation-plan.md",
    ],
    "json_files": ["package.json", "src/vendor/libraries.json"],
    "ports": [],
    "health_urls": [],
    "smoke_cmd": ["node", "scripts/smoke.js", "--new-features"],
    "lean_smoke_cmd": ["node", "scripts/i18n-check.js"],
    "log_files": [],
}
# === END CONFIG BLOCK ===

ROOT = pathlib.Path(__file__).resolve().parent.parent


def add_check(checks: list[dict[str, Any]], name: str, status: str, detail: str, fix: str = "") -> None:
    checks.append({"name": name, "status": status, "detail": detail, "fix": fix})


def run_checks(run_smoke: bool) -> dict[str, Any]:
    checks: list[dict[str, Any]] = []

    for bin_name in CONFIG["required_binaries"]:
        found = shutil.which(bin_name)
        if found:
            add_check(checks, f"bin:{bin_name}", "pass", found)
        else:
            add_check(checks, f"bin:{bin_name}", "fail", "Not found on PATH", f"Install '{bin_name}' on PATH.")

    for rel in CONFIG["required_files"]:
        p = ROOT / rel
        add_check(
            checks,
            f"file:{rel}",
            "pass" if p.is_file() else "fail",
            "Present" if p.is_file() else "Missing",
            "" if p.is_file() else f"Restore or create {rel}",
        )

    for rel in CONFIG["json_files"]:
        p = ROOT / rel
        if not p.is_file():
            add_check(checks, f"json:{rel}", "warn", "File not found (skipped)")
            continue
        raw = p.read_bytes()
        if raw.startswith(b"\xef\xbb\xbf"):
            add_check(checks, f"json:{rel}", "fail", "UTF-8 BOM detected", f"Re-save {rel} as UTF-8 without BOM.")
            continue
        try:
            json.loads(raw.decode("utf-8"))
            add_check(checks, f"json:{rel}", "pass", "Valid UTF-8 no-BOM JSON")
        except Exception as exc:
            add_check(checks, f"json:{rel}", "fail", f"Invalid JSON: {exc}", f"Fix JSON syntax in {rel}.")

    shared_dir = pathlib.Path(os.environ.get("LOCALAPPDATA", str(pathlib.Path.home() / "AppData" / "Local"))) / "SharedLibraries"
    add_check(
        checks,
        "shared:SharedLibraries",
        "pass" if shared_dir.is_dir() else "warn",
        str(shared_dir) if shared_dir.is_dir() else "SharedLibraries dir not found",
        "" if shared_dir.is_dir() else "Optional heavy engines resolve on demand when SharedLibraries is populated.",
    )

    has_nm = (ROOT / "node_modules").is_dir()
    add_check(
        checks,
        "deps:node_modules",
        "pass" if has_nm else "warn",
        "Present" if has_nm else "Absent (GitHub-First lean local mode)",
        "" if has_nm else "Run 'npm ci' locally only if running Electron smoke tests.",
    )

    if run_smoke:
        cmd = CONFIG["smoke_cmd"] if has_nm else CONFIG["lean_smoke_cmd"]
        proc = subprocess.run(cmd, cwd=str(ROOT), capture_output=True, text=True, check=False)
        add_check(
            checks,
            "smoke",
            "pass" if proc.returncode == 0 else "fail",
            (proc.stdout or proc.stderr).strip()[:200] or f"exit={proc.returncode}",
            "" if proc.returncode == 0 else f"Run {' '.join(cmd)} directly to inspect.",
        )

    statuses = {c["status"] for c in checks}
    overall = "fail" if "fail" in statuses else ("degraded" if "warn" in statuses else "ok")
    return {
        "app": CONFIG["app_name"],
        "status": overall,
        "timestamp": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "checks": checks,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=f"Diagnostic check for {CONFIG['app_name']}.")
    parser.add_argument("--json", action="store_true", help="Emit machine-readable JSON")
    parser.add_argument("--smoke", action="store_true", help="Run configured smoke command")
    parser.add_argument("--report", action="store_true", help="Write Markdown diagnostic report to Downloads")
    args = parser.parse_args()

    result = run_checks(args.smoke)

    if args.report:
        dl = pathlib.Path.home() / "Downloads"
        dl.mkdir(parents=True, exist_ok=True)
        report_path = dl / f"{CONFIG['app_name']} - Diagnostic Report.md"
        lines = [
            f"# {CONFIG['app_name']} - Diagnostic Report",
            f"- **Status:** `{result['status']}`",
            f"- **Timestamp:** `{result['timestamp']}`",
            "",
            "| Check | Status | Detail | Fix |",
            "| :--- | :--- | :--- | :--- |",
        ]
        for c in result["checks"]:
            lines.append(f"| `{c['name']}` | `{c['status'].upper()}` | {c['detail']} | {c['fix']} |")
        report_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
        if not args.json:
            print(f"Saved diagnostic report: {report_path}")

    if args.json:
        print(json.dumps(result, indent=2))
    else:
        print(f"{result['app']} Doctor: {result['status'].upper()}")
        for c in result["checks"]:
            line = f"  [{c['status'].upper():4}] {c['name']}: {c['detail']}"
            if c["fix"]:
                line += f" -> Fix: {c['fix']}"
            print(line)

    return 1 if result["status"] == "fail" else 0


if __name__ == "__main__":
    raise SystemExit(main())
