#!/usr/bin/env python3
"""Delivery Brain — environment bootstrap. Stdlib only (no pip deps).

Checks required software, installs the project's own dependencies, and configures
the app so it's ready to run. It does NOT silently sudo-install system runtimes:
missing tools are reported with the exact per-OS install command; pass
--install-system to attempt them via the detected package manager.

Usage:
  python3 setup/setup.py            # check -> install deps -> configure -> verify
  python3 setup/setup.py check      # just report prerequisite status
  python3 setup/setup.py --install-system   # also try to install missing tools
  python3 setup/setup.py --self-test        # unit-check the version logic
"""
import argparse
import platform
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent  # delivery-brain/
OS = platform.system()  # 'Darwin' | 'Linux' | 'Windows'

# name, version flag, minimum, why, per-OS install command
TOOLS = [
    {"cmd": "node", "flag": "-v", "min": (20, 0, 0), "why": "runs the app + native better-sqlite3",
     "install": {"Darwin": "brew install node", "Linux": "sudo apt-get install -y nodejs npm",
                 "Windows": "winget install OpenJS.NodeJS.LTS"}},
    {"cmd": "npm", "flag": "-v", "min": (9, 0, 0), "why": "installs JS dependencies",
     "install": {"Darwin": "brew install node", "Linux": "sudo apt-get install -y npm",
                 "Windows": "winget install OpenJS.NodeJS.LTS"}},
    {"cmd": "git", "flag": "--version", "min": (2, 0, 0), "why": "worktree-isolated multi-agent build",
     "install": {"Darwin": "brew install git", "Linux": "sudo apt-get install -y git",
                 "Windows": "winget install Git.Git"}},
]


def parse_version(text):
    """First dotted number in arbitrary tool output -> (major, minor, patch)."""
    m = re.search(r"(\d+)\.(\d+)\.(\d+)", text)
    if not m:
        m = re.search(r"(\d+)\.(\d+)", text)  # e.g. "2.39"
        return (int(m.group(1)), int(m.group(2)), 0) if m else None
    return tuple(int(g) for g in m.groups())


def meets(found, minimum):
    return found is not None and found >= minimum


def run(cmd, cwd=ROOT):
    print(f"  $ {' '.join(cmd)}")
    return subprocess.run(cmd, cwd=cwd).returncode == 0


def check(install_system=False):
    print(f"Checking prerequisites ({OS})...")
    missing = []
    for t in TOOLS:
        path = shutil.which(t["cmd"])
        found = None
        if path:
            try:
                out = subprocess.run([t["cmd"], t["flag"]], capture_output=True, text=True).stdout
                found = parse_version(out)
            except Exception:
                pass
        ok = meets(found, t["min"])
        ver = ".".join(map(str, found)) if found else "not found"
        need = ".".join(map(str, t["min"]))
        print(f"  [{'ok ' if ok else 'MISS'}] {t['cmd']:5} {ver:>10}  (need >= {need}) — {t['why']}")
        if not ok:
            missing.append(t)

    for t in missing:
        hint = t["install"].get(OS, "see the tool's website")
        if install_system:
            print(f"Installing {t['cmd']}: {hint}")
            run(hint.split())
        else:
            print(f"  -> install {t['cmd']}: {hint}")

    if missing and not install_system:
        print("\nInstall the missing tools above (or re-run with --install-system), then continue.")
        return False
    return True


def install():
    print("Installing project dependencies (npm)...")
    if not run(["npm", "install", "--no-audit", "--no-fund"]):
        print("  npm install failed — see output above.")
        return False
    return True


def configure():
    print("Configuring project...")
    env, example = ROOT / ".env", ROOT / ".env.example"
    if not env.exists() and example.exists():
        env.write_text(example.read_text())
        print("  created .env from .env.example — add your ANTHROPIC_API_KEY")
    else:
        print("  .env present (or no example) — skipped")
    (ROOT / "data").mkdir(exist_ok=True)
    print("  ensured data/ exists")
    return True


def verify():
    print("Verifying (offline gate self-check)...")
    return run(["npm", "test"])


def self_test():
    assert parse_version("v22.14.0") == (22, 14, 0)
    assert parse_version("git version 2.39.5") == (2, 39, 5)
    assert parse_version("10.8") == (10, 8, 0)
    assert parse_version("no numbers here") is None
    assert meets((22, 0, 0), (20, 0, 0)) and not meets((18, 9, 9), (20, 0, 0))
    assert not meets(None, (1, 0, 0))
    print("ok — version parse + compare hold")


def main():
    ap = argparse.ArgumentParser(description="Delivery Brain environment bootstrap")
    ap.add_argument("step", nargs="?", default="all", choices=["all", "check", "install", "configure", "verify"])
    ap.add_argument("--install-system", action="store_true", help="attempt to install missing system tools")
    ap.add_argument("--self-test", action="store_true", help="unit-check the version logic and exit")
    args = ap.parse_args()

    if args.self_test:
        self_test()
        return

    steps = {"check": lambda: check(args.install_system), "install": install,
             "configure": configure, "verify": verify}
    order = ["check", "install", "configure", "verify"] if args.step == "all" else [args.step]
    for name in order:
        if not steps[name]():
            print(f"\nStopped at: {name}")
            sys.exit(1)
    print("\nDone. Start the app:  cd delivery-brain && npm start")


if __name__ == "__main__":
    main()
