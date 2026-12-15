#!/usr/bin/env python3
"""Print which Herdr terminal, tab and space the calling process is running in.

Herdr sets HC_TERMINAL_ID in every terminal it starts. If that's missing (an older Herdr, or a process that dropped
its environment), we walk up the process's parent chain and match each ancestor against the shell and foreground
process ids that herdr-core reports for every terminal.

Output is one line of JSON: {"terminal", "tab", "space", "title"}. Exits 1 with {"error": ...} if no terminal
matches (for example, not running inside Herdr).
"""
import json
import os
import subprocess
import sys

from common import HC, run_json


def describe(detail):
    labels = detail.get("labels", {})
    return {"terminal": detail["address"], "tab": labels.get("herdr.tab"), "space": labels.get("herdr.space"), "title": detail.get("title")}


def ancestor_process_ids(start):
    """The start process id, then its parent, its grandparent, and so on up to 1."""
    chain = []
    current = start
    while current and current > 1 and current not in chain:
        chain.append(current)
        completed = subprocess.run(["ps", "-o", "ppid=", "-p", str(current)], capture_output=True, text=True, timeout=5)
        output = completed.stdout.strip()
        current = int(output) if output.isdigit() else 0
    return chain


def main():
    terminal = os.environ.get("HC_TERMINAL_ID")
    if terminal:
        print(json.dumps(describe(run_json([HC, "get", terminal, "--json"]))))
        return 0

    chain = ancestor_process_ids(os.getpid())
    candidates = {}
    for entry in run_json([HC, "ls", "--json"]).get("terminals", []):
        detail = run_json([HC, "get", entry["address"], "--json"])
        for process_id in (detail.get("pid"), (detail.get("foreground") or {}).get("pid")):
            if process_id:
                candidates[process_id] = detail
    # Closest ancestor first, so a nested terminal wins over its outer one.
    for process_id in chain:
        if process_id in candidates:
            print(json.dumps(describe(candidates[process_id])))
            return 0
    print(json.dumps({"error": "no Herdr terminal found among this process's ancestors", "checked": chain}))
    return 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as error:
        print(json.dumps({"error": str(error)}))
        sys.exit(1)
