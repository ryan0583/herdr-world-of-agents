#!/usr/bin/env python3
"""Index Claude Code sessions for the session finder: session_index.py [<index file>]

Writes the index (default ~/.cache/woa-sessions/index.json): one record per session with its name (the one you gave
it, else the one Claude generated), its folder, when it was last active, and the prompts YOU typed in it (trimmed).
Nothing Claude said or any tool output is kept, so the index stays small and searching it finds the people and topics
you mentioned. Sessions are read from $CLAUDE_CONFIG_DIR/projects, else ~/.claude/projects.

It is incremental: it remembers how far into each session file it has read and only reads what was added since,
so running it again is quick.
"""
import glob
import json
import os
import re
import sys
import time

PROJECTS_DIRECTORY = os.path.join(os.environ.get("CLAUDE_CONFIG_DIR") or os.path.expanduser("~/.claude"), "projects")
DEFAULT_INDEX_PATH = os.path.expanduser("~/.cache/woa-sessions/index.json")
LINE_PATTERN = re.compile(r'"type"\s*:\s*"(user|custom-title|ai-title|agent-name)"')
MAX_PROMPT_CHARACTERS = 400
KEPT_AT_EACH_END = 40  # of a long session's prompts: the first 40 and the last 40


def load_previous(index_path):
    try:
        with open(index_path) as handle:
            return {record["path"]: record for record in json.load(handle)["sessions"]}
    except (OSError, ValueError, KeyError):
        return {}


def prompt_text(entry):
    """The text of a prompt the human typed, or None for tool results, hooks, commands and the like."""
    if entry.get("isSidechain") or entry.get("isMeta"):
        return None
    origin = entry.get("origin")
    if isinstance(origin, dict) and origin.get("kind") not in (None, "human"):
        return None
    message = entry.get("message")
    if not isinstance(message, dict) or message.get("role") != "user":
        return None
    content = message.get("content")
    if isinstance(content, list):
        if any(isinstance(block, dict) and block.get("type") == "tool_result" for block in content):
            return None
        content = " ".join(block.get("text", "") for block in content if isinstance(block, dict) and block.get("type") == "text")
    if not isinstance(content, str):
        return None
    text = " ".join(content.split())
    if not text or text.startswith(("<", "Caveat:", "[Request interrupted")):
        return None
    return text[:MAX_PROMPT_CHARACTERS]


def read_new(path, record):
    """Reads what was appended to the session file since last time, updating the record."""
    size = os.path.getsize(path)
    start = record["offset"] if record["offset"] <= size else 0
    if start == 0:
        record.update(custom="", agent="", generated="", cwd=record.get("cwd", ""), prompts=[], count=0)
    with open(path, "rb") as handle:
        handle.seek(start)
        data = handle.read()
    # A line still being written has no newline yet: leave it for next time.
    end = data.rfind(b"\n") + 1
    for raw in data[:end].splitlines():
        line = raw.decode("utf-8", errors="replace")
        match = LINE_PATTERN.search(line[:600])
        if not match:
            continue
        try:
            entry = json.loads(line)
        except ValueError:
            continue
        kind = match.group(1)
        if kind == "custom-title":
            record["custom"] = entry.get("customTitle", "") or record["custom"]
        elif kind == "agent-name":
            record["agent"] = entry.get("agentName", "") or record["agent"]
        elif kind == "ai-title":
            record["generated"] = entry.get("aiTitle", "") or record["generated"]
        else:
            if not record["cwd"] and entry.get("cwd"):
                record["cwd"] = entry["cwd"]
            text = prompt_text(entry)
            if text:
                record["prompts"].append(text)
                record["count"] += 1
    record["offset"] = start + end
    prompts = record["prompts"]
    if len(prompts) > KEPT_AT_EACH_END * 2:
        record["prompts"] = prompts[:KEPT_AT_EACH_END] + prompts[-KEPT_AT_EACH_END:]


def main(arguments):
    index_path = os.path.expanduser(arguments[0]) if arguments else DEFAULT_INDEX_PATH
    previous = load_previous(index_path)
    sessions = []
    for path in glob.glob(os.path.join(PROJECTS_DIRECTORY, "*", "*.jsonl")):
        stat = os.stat(path)
        record = previous.get(path) or {"path": path, "offset": 0, "cwd": ""}
        record.setdefault("custom", "")
        record.setdefault("agent", "")
        record.setdefault("generated", "")
        record.setdefault("prompts", [])
        record.setdefault("count", 0)
        if stat.st_size != record.get("size") or stat.st_mtime != record.get("mtime"):
            read_new(path, record)
            record["size"] = stat.st_size
            record["mtime"] = stat.st_mtime
        record["id"] = os.path.basename(path)[: -len(".jsonl")]
        record["project"] = os.path.basename(os.path.dirname(path))
        record["name"] = record["custom"] or record["agent"] or record["generated"] or (record["prompts"][0][:60] if record["prompts"] else record["id"][:8])
        record["named"] = bool(record["custom"] or record["agent"])
        record["lastActive"] = int(stat.st_mtime)
        sessions.append(record)
    sessions.sort(key=lambda record: -record["lastActive"])
    os.makedirs(os.path.dirname(index_path), exist_ok=True)
    temporary = index_path + ".tmp"
    with open(temporary, "w") as handle:
        json.dump({"updated": int(time.time()), "sessions": sessions}, handle)
    os.replace(temporary, index_path)
    print(f"indexed {len(sessions)} sessions")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
