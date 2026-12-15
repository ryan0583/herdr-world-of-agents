#!/usr/bin/env python3
"""Start a helper Claude agent in its own Herdr tab, as a Herdr sub-agent of the calling agent.

Used instead of Claude Code's built-in Agent tool for open-ended helpers (the hook agent_redirect.py sends Claude
here), so every helper is visible in the agents panel, nested under the agent that started it, in its kit.

Usage:
  delegate.py <name> <brief file> [--cwd <folder>]

- <name>: short tab name for the helper, e.g. "Find auth callers".
- <brief file>: a Markdown file with the helper's task (write it first).
- --cwd: the folder to start it in (default: the caller's current folder).

The helper is told to write its findings to <brief file minus .md>-result.md and then tell the parent with
`hc send`. The parent collects results with `hc wait --children all`, then closes the helper with close_helper.py
unless it has follow-up work for it.

Prints one line of JSON: {"terminal", "tab", "result_file"}.
"""
import json
import os
import re
import sys
import uuid

from common import HC, run, run_json


def main(arguments):
    folder = os.getcwd()
    if "--cwd" in arguments:
        index = arguments.index("--cwd")
        folder = os.path.expanduser(arguments[index + 1])
        arguments = arguments[:index] + arguments[index + 2:]
    if len(arguments) != 2:
        print(__doc__)
        return 2
    name, brief = arguments
    brief = os.path.abspath(os.path.expanduser(brief))
    if not os.path.isfile(brief):
        raise RuntimeError(f"brief file not found: {brief}")

    # Helpers don't start helpers: they hand the request back to their parent instead (one level only).
    if os.environ.get("HERDR_HELPER_OF"):
        raise RuntimeError(
            "you are a helper, and helpers can't start agents. Add a 'Needs another agent' section with a brief "
            "to your results file, so the parent can start it."
        )
    parent = os.environ.get("HC_TERMINAL_ID")
    if not parent:
        raise RuntimeError("not running inside a Herdr terminal (no HC_TERMINAL_ID)")
    space = run_json([HC, "get", parent, "--json"]).get("labels", {}).get("herdr.space")
    if not space:
        raise RuntimeError(f"parent terminal {parent} has no Herdr space")

    result_file = re.sub(r"\.md$", "", brief) + "-result.md"
    task = (
        f"Read {brief} and do what it says. You are a helper started by the agent in terminal {parent}. "
        "Do not start any agents or subagents of your own (it is blocked). If part of the work needs another agent, "
        "do what you can, and add a section headed 'Needs another agent' to your results with a ready-to-use brief "
        "for each one, so the parent can start them. "
        f"When you are done (or stuck), write your findings to {result_file}, "
        f"then run: {HC} send {parent} \"Helper '{name}' finished, results in {result_file}\" "
        "and stop. Your parent will either send you a follow-up or close this tab."
    )
    # Core names are 1-32 of a-z 0-9 - _ and unique among live terminals; the panel shows it on the row.
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:23] or "helper"
    slug = f"{slug}-{uuid.uuid4().hex[:4]}"
    tab = "tb" + uuid.uuid4().hex
    output = run([
        HC, "run", "--bg", "--json", "--keep", "--outlive-parent",
        "--parent", parent,
        "--name", slug,
        "--cwd", folder,
        "--label", f"herdr.space={space}",
        "--label", f"herdr.tab={tab}",
        # The marker reaches the helper's own hooks, so agent_redirect.py knows it's a helper.
        "--", "env", f"HERDR_HELPER_OF={parent}", "claude", task,
    ])
    terminal = json.loads(output).get("address")
    # A tab id Herdr doesn't know becomes a new, unnamed tab: give it the helper's name.
    try:
        run(["herdr-app", "do", "tab.rename", json.dumps({"id": tab, "name": name})], timeout=20)
    except Exception:
        pass
    print(json.dumps({"terminal": terminal, "tab": tab, "result_file": result_file}))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except Exception as error:
        print(json.dumps({"error": str(error)}))
        sys.exit(1)
