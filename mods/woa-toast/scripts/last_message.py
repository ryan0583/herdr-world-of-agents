#!/usr/bin/env python3
"""Print what a Claude Code agent last said, for the toast: last_message.py <terminal address>

Prints one line of JSON: {"text": "...", "tool": true|false}. `tool` is true when the last thing the agent did was ask
to use a tool (so it is waiting on a permission), and then the text describes that. Prints {"text": ""} for anything
it can't read (another kind of agent, a session that hasn't started).

The terminal's foreground process id gives <claude config>/sessions/<pid>.json, which names the session, and the
session's transcript is <claude config>/projects/<folder>/<session id>.jsonl, one JSON object per line. The Claude
config folder is $CLAUDE_CONFIG_DIR, else ~/.claude.
"""
import glob
import json
import os
import re
import shutil
import subprocess
import sys

CLAUDE_HOME = os.environ.get("CLAUDE_CONFIG_DIR") or os.path.expanduser("~/.claude")
SESSIONS = os.path.join(CLAUDE_HOME, "sessions")
PROJECTS = os.path.join(CLAUDE_HOME, "projects")
TAIL_BYTES = 600_000
MAX_CHARS = 200


def find_hc():
    # Herdr's installer puts hc in ~/.local/bin; a package manager puts it on the PATH.
    local = os.path.expanduser("~/.local/bin/hc")
    return local if os.path.exists(local) else (shutil.which("hc") or "hc")


def session_id(address):
    completed = subprocess.run([find_hc(), "get", address, "--json"], capture_output=True, text=True, timeout=10)
    detail = json.loads(completed.stdout)
    process_id = (detail.get("foreground") or {}).get("pid")
    with open(os.path.join(SESSIONS, f"{process_id}.json")) as handle:
        return json.load(handle)["sessionId"]


def tail_lines(path):
    with open(path, "rb") as handle:
        handle.seek(0, os.SEEK_END)
        size = handle.tell()
        handle.seek(max(0, size - TAIL_BYTES))
        data = handle.read().decode("utf-8", errors="replace")
    lines = data.splitlines()
    return lines[1:] if size > TAIL_BYTES else lines  # the first line may be cut off


def tidy(text):
    text = re.sub(r"```.*?```", " ", text, flags=re.S)  # code blocks say little in a toast
    text = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", text)  # a link reads as its words
    text = re.sub(r"[*_`#>]+", "", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text if len(text) <= MAX_CHARS else text[: MAX_CHARS - 1].rstrip() + "…"


def describe_tool(block):
    arguments = block.get("input") or {}
    detail = arguments.get("command") or arguments.get("file_path") or arguments.get("description") or arguments.get("url") or ""
    return tidy(f"Wants to use {block.get('name', 'a tool')}: {detail}" if detail else f"Wants to use {block.get('name', 'a tool')}")


def last_message(path):
    for line in reversed(tail_lines(path)):
        try:
            entry = json.loads(line)
        except ValueError:
            continue
        if entry.get("type") != "assistant":
            continue
        blocks = (entry.get("message") or {}).get("content")
        if not isinstance(blocks, list):
            continue
        for block in reversed(blocks):
            if block.get("type") == "text" and block.get("text", "").strip():
                return {"text": tidy(block["text"]), "tool": False}
            if block.get("type") == "tool_use":
                return {"text": describe_tool(block), "tool": True}
    return {"text": "", "tool": False}


def main():
    try:
        session = session_id(sys.argv[1])
        matches = glob.glob(os.path.join(PROJECTS, "*", f"{session}.jsonl"))
        print(json.dumps(last_message(matches[0]) if matches else {"text": "", "tool": False}))
    except (OSError, ValueError, KeyError, IndexError, subprocess.SubprocessError):
        print(json.dumps({"text": "", "tool": False}))


if __name__ == "__main__":
    main()
