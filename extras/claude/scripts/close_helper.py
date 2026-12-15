#!/usr/bin/env python3
"""Close a finished helper's Herdr tab. Run by the parent agent once it has read the helper's results.

Usage:
  close_helper.py <helper terminal> [<helper terminal> ...]

Only closes terminals whose Herdr parent is the calling agent (HC_TERMINAL_ID), so it can't close someone else's
tab by mistake. It closes the helper's tab and removes the finished terminal from `hc ls --all`. Prints one line of
JSON per helper.
"""
import json
import os
import sys
import time

from common import HC, run, run_json


def close(helper, caller):
    details = run_json([HC, "get", helper, "--json"])
    if details.get("parent") != caller:
        raise RuntimeError(f"{helper} isn't a helper of {caller}, so it was left open")
    tab = (details.get("labels") or {}).get("herdr.tab")
    if not tab:
        raise RuntimeError(f"{helper} has no Herdr tab")
    run(["herdr-app", "do", "tab.close", json.dumps({"id": tab, "confirmed": True})], timeout=30)
    # With --keep the finished terminal hangs around in `hc ls --all`; tidy it up (best effort).
    # The kill from tab.close lands a moment later, and rm refuses a live terminal, so retry briefly.
    removed = False
    for _attempt in range(10):
        try:
            run([HC, "rm", helper], timeout=30)
            removed = True
            break
        except Exception:
            time.sleep(0.5)
    return {"closed": helper, "tab": tab, "removed": removed}


def main(helpers):
    if not helpers:
        print(__doc__)
        return 2
    caller = os.environ.get("HC_TERMINAL_ID")
    if not caller:
        print(json.dumps({"error": "not running inside a Herdr terminal (no HC_TERMINAL_ID)"}))
        return 1
    failed = False
    for helper in helpers:
        try:
            print(json.dumps(close(helper, caller)))
        except Exception as error:
            failed = True
            print(json.dumps({"helper": helper, "error": str(error)}))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
