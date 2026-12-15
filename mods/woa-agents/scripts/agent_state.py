#!/usr/bin/env python3
"""Keep Herdr's agents alive across a reboot.

herdr-core keeps agents running when Herdr closes, but a reboot kills them: each terminal comes back as a plain shell in
its last folder, with the same address and the same tab. So we remember what each agent was running, and type the
resume command into the matching shell after a reboot. The woa-agents mod runs this for you.

  agent_state.py snapshot [<app home>]   remember each live agent (the mod runs it every minute)
  agent_state.py restore [<app home>]    after a reboot, resume the agents that were running (the mod runs it on start)

<app home> is Herdr's folder (default: $HERDR_APP_HOME, else ~/.config/herdr-app). State lives in
<app home>/data/woa-agent-state.json:
  {"boot": <seconds the machine booted at>, "agents": {"<terminal address>": {"kind", "session", "cwd", "name"}}}

Claude Code: <claude config>/sessions/<pid>.json (kept by Claude Code for every running instance) gives the session id
for a process id, and herdr-core reports each terminal's foreground process id. OpenCode has no such file, so it
resumes the last session in its folder. Other agents aren't resumed.
"""
import json
import os
import re
import shutil
import subprocess
import sys
import time

CLAUDE_SESSIONS = os.path.join(os.environ.get("CLAUDE_CONFIG_DIR") or os.path.expanduser("~/.claude"), "sessions")
AGENT_KINDS = {"claude-code": "claude", "opencode": "opencode"}


def find_hc():
    # Herdr's installer puts hc in ~/.local/bin; a package manager puts it on the PATH.
    local = os.path.expanduser("~/.local/bin/hc")
    return local if os.path.exists(local) else (shutil.which("hc") or "hc")


HC = find_hc()


def state_path(app_home):
    home = app_home or os.environ.get("HERDR_APP_HOME") or os.path.expanduser("~/.config/herdr-app")
    return os.path.join(home, "data", "woa-agent-state.json")


def run(arguments, timeout=20):
    return subprocess.run(arguments, capture_output=True, text=True, timeout=timeout)


def boot_time():
    """When the machine last booted, in seconds: macOS (sysctl) or Linux (/proc/stat). 0 if neither works."""
    try:
        with open("/proc/stat") as handle:
            for line in handle:
                if line.startswith("btime "):
                    return int(line.split()[1])
    except OSError:
        pass
    try:
        match = re.search(r"sec = (\d+)", run(["sysctl", "-n", "kern.boottime"]).stdout)
        return int(match.group(1)) if match else 0
    except (OSError, subprocess.SubprocessError):
        return 0


def terminals():
    completed = run([HC, "ls", "--json"])
    if completed.returncode != 0:
        return []
    return json.loads(completed.stdout).get("terminals", [])


def read_state(path):
    try:
        with open(path) as handle:
            state = json.load(handle)
        if isinstance(state.get("agents"), dict):
            return state
    except (OSError, ValueError):
        pass
    return {"boot": 0, "agents": {}}


def write_state(path, state):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    temporary = path + ".tmp"
    with open(temporary, "w") as handle:
        json.dump(state, handle, indent=2)
    os.replace(temporary, path)


def claude_session(process_id):
    try:
        with open(os.path.join(CLAUDE_SESSIONS, f"{process_id}.json")) as handle:
            data = json.load(handle)
        return data.get("sessionId"), data.get("name")
    except (OSError, ValueError):
        return None, None


def snapshot(path):
    state = read_state(path)
    current_boot = boot_time()
    if not current_boot:
        return "can't tell when the machine booted, so nothing is saved"
    # A reboot happened and restore hasn't run yet: the old records are what restore needs, so don't overwrite them.
    if state["boot"] and state["boot"] != current_boot:
        return "restore pending, left alone"
    agents = {}
    for entry in terminals():
        kind = AGENT_KINDS.get(entry.get("agent"))
        if entry.get("state") != "live" or not kind:
            continue
        record = {"kind": kind, "cwd": entry.get("cwd"), "session": None, "name": None}
        if kind == "claude":
            detail = json.loads(run([HC, "get", entry["address"], "--json"]).stdout)
            process_id = (detail.get("foreground") or {}).get("pid")
            session, name = claude_session(process_id) if process_id else (None, None)
            if not session:
                # Not readable right now (starting up): keep what we knew about this terminal.
                previous = state["agents"].get(entry["address"])
                if previous and previous.get("kind") == "claude":
                    agents[entry["address"]] = previous
                continue
            record["session"], record["name"] = session, name
        agents[entry["address"]] = record
    write_state(path, {"boot": current_boot, "agents": agents})
    return f"saved {len(agents)} agents"


def resume_command(record):
    if record["kind"] == "claude" and record.get("session"):
        return f"claude --resume {record['session']}"
    if record["kind"] == "opencode":
        return "opencode --continue"
    return None


def restore(path, wait_seconds=90):
    state = read_state(path)
    current_boot = boot_time()
    if not current_boot or not state["agents"] or state["boot"] == current_boot:
        return "nothing to restore"
    pending = dict(state["agents"])
    restored = []
    deadline = time.time() + wait_seconds
    while pending and time.time() < deadline:
        live = {entry["address"]: entry for entry in terminals() if entry.get("state") == "live"}
        for address, record in list(pending.items()):
            entry = live.get(address)
            if not entry:
                continue  # its terminal hasn't come back yet (or its tab was closed): keep waiting until the deadline
            if entry.get("agent") in AGENT_KINDS:
                pending.pop(address)  # something already runs here
                continue
            command = resume_command(record)
            if command:
                # A shell with no agent in it reports "silent" (not "idle"), so there's no status to wait on.
                completed = run([HC, "send", address, command])
                if completed.returncode == 0:
                    restored.append(f"{address}: {command}")
                    pending.pop(address)
            else:
                pending.pop(address)
        if pending:
            time.sleep(3)
    # Whatever is left never came back; stop trying. Mark this boot handled either way.
    write_state(path, {"boot": current_boot, "agents": {}})
    return f"restored {len(restored)}, gave up on {len(pending)}: " + "; ".join(restored)


if __name__ == "__main__":
    action = sys.argv[1] if len(sys.argv) > 1 else ""
    path = state_path(sys.argv[2] if len(sys.argv) > 2 else None)
    if action == "snapshot":
        print(snapshot(path))
    elif action == "restore":
        print(restore(path))
    else:
        print(__doc__)
        sys.exit(2)
