#!/usr/bin/env python3
"""PreToolUse hook on Claude Code's Agent tool: inside Herdr, open-ended helpers run in their own Herdr tab.

So every "go and investigate" helper is visible in the agents panel, nested under the agent that started it, this
denies Agent calls for the open-ended subagent types and tells Claude to use delegate.py instead. Narrow,
mechanical types (web fetching, code-review reviewers, claude-code-guide and so on) still run as normal subagents.
Helpers can't start helpers of their own: they hand the request back to their parent.

Outside Herdr (no HC_TERMINAL_ID), or with WOA_ALLOW_SUBAGENTS=1 in the environment, it allows everything.
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import HANDOFFS, HC  # noqa: E402

SCRIPTS = os.path.dirname(os.path.abspath(__file__))

# Subagent types that become Herdr tabs. An empty or missing type means general-purpose.
REDIRECTED_TYPES = {"", "general-purpose", "explore", "plan", "claude", "fork"}

REASON = f"""Inside Herdr, open-ended helpers run in their own Herdr tab so they can be seen in the agents panel, not as built-in subagents. Do this instead:
1. Write the helper's brief with the Write tool to {HANDOFFS}/<YYYY-MM-DD-HHMM>-<short-slug>.md. The helper starts cold: include the task, what done looks like, and every bit of context it needs (paths, repos, findings so far). No secrets.
2. Run, on its own: python3 {SCRIPTS}/delegate.py "<Short tab name>" <brief path> --cwd <folder to work in>
   It prints {{"terminal", "tab", "result_file"}}. For several helpers in parallel, start them all first.
3. Wait with: {HC} wait --children all  (one wait per tool call; on reason "timeout" just wait again in a new call; on reason "message" end the call to receive it).
4. Read each result_file with the Read tool and carry on. If a result has a "Needs another agent" section, decide whether
   the work is worth it and start a helper for it the same way (helpers can't start their own).
5. Close each helper you're done with: python3 {SCRIPTS}/close_helper.py <terminal> [<terminal> ...]
   Only keep one open if you're going to send it more work ({HC} send <terminal> "<follow-up>"), and close it once that's done too.
   After a close, Herdr types an "<hc> ... exited" note into this chat. That's expected, ignore it."""

HELPER_REASON = """You are a helper agent (started by the agent in terminal {parent}), and helpers don't start agents or subagents of their own, so the panel stays one level deep.
Do the parts you can yourself. For work that really needs another agent, add a section headed "Needs another agent" to your results file, with a ready-to-use brief for each one (task, what done looks like, and all the context it needs). Your parent decides whether to start them."""


def main():
    try:
        payload = json.load(sys.stdin)
    except ValueError:
        return 0
    if payload.get("tool_name") != "Agent":
        return 0
    if not os.environ.get("HC_TERMINAL_ID") or os.environ.get("WOA_ALLOW_SUBAGENTS") == "1":
        return 0
    subagent_type = str((payload.get("tool_input") or {}).get("subagent_type") or "").strip().lower()
    if subagent_type not in REDIRECTED_TYPES:
        return 0
    helper_of = os.environ.get("HERDR_HELPER_OF")
    print(json.dumps({
        "hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "permissionDecision": "deny",
            "permissionDecisionReason": HELPER_REASON.format(parent=helper_of) if helper_of else REASON,
        }
    }))
    return 0


if __name__ == "__main__":
    sys.exit(main())
