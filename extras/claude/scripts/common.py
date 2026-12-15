"""Shared bits for the Claude Code extras: where hc and Herdr's data live."""
import json
import os
import shutil
import subprocess


def find_hc():
    """herdr-core's CLI: Herdr's installer puts it in ~/.local/bin, a package manager on the PATH."""
    local = os.path.expanduser("~/.local/bin/hc")
    return local if os.path.exists(local) else (shutil.which("hc") or "hc")


HC = find_hc()
APP_HOME = os.environ.get("HERDR_APP_HOME") or os.path.expanduser("~/.config/herdr-app")
LINKS_PATH = os.path.join(APP_HOME, "data", "woa-agent-links.json")
HANDOFFS = os.path.expanduser("~/.claude/handoffs")


def run(arguments, timeout=60):
    completed = subprocess.run(arguments, capture_output=True, text=True, timeout=timeout)
    if completed.returncode != 0:
        raise RuntimeError(f"{os.path.basename(arguments[0])} failed: {completed.stderr.strip() or completed.stdout.strip()}")
    return completed.stdout


def run_json(arguments, timeout=60):
    return json.loads(run(arguments, timeout))
