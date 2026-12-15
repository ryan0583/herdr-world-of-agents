#!/usr/bin/env python3
"""Install Herdr World of Agents into Herdr.

Usage:
  python3 install.py [--layout-name <name>] [--with-claude-extras]

Copies the mods, the layout and the colour theme into Herdr's folder ($HERDR_APP_HOME, else ~/.config/herdr-app).
The woa-* mod folders are replaced; nothing else is touched, and your data (to-dos, settings, links) in data/ is
never changed. Then pick the layout in Herdr (Settings > Look, or `herdr-app do layout.switch`).

--layout-name <name>   install the layout under another name (it's Herdr-World-of-Agents otherwise)
--with-claude-extras   also install the Claude Code extras (helper tabs, spin-out skill) into ~/.claude;
                       see extras/claude/README.md. The hook still has to be added to your settings by you.
"""
import json
import os
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
APP_HOME = os.environ.get("HERDR_APP_HOME") or os.path.expanduser("~/.config/herdr-app")
LAYOUT = "Herdr-World-of-Agents"
CLAUDE_HOME = os.environ.get("CLAUDE_CONFIG_DIR") or os.path.expanduser("~/.claude")
SKIPPED = shutil.ignore_patterns("__pycache__", ".DS_Store", "team")


def install_mods():
    source = os.path.join(HERE, "mods")
    for name in sorted(os.listdir(source)):
        if not name.startswith("woa-"):
            continue
        target = os.path.join(APP_HOME, "mods", name)
        if os.path.exists(target):
            shutil.rmtree(target)
        shutil.copytree(os.path.join(source, name), target, ignore=SKIPPED)
        print(f"  mods/{name}")


def install_layout(layout_name):
    os.makedirs(os.path.join(APP_HOME, "layouts"), exist_ok=True)
    os.makedirs(os.path.join(APP_HOME, "themes"), exist_ok=True)
    shutil.copy(os.path.join(HERE, "layouts", f"{LAYOUT}.json"), os.path.join(APP_HOME, "layouts", f"{layout_name}.json"))
    print(f"  layouts/{layout_name}.json")
    shutil.copy(os.path.join(HERE, "themes", f"{LAYOUT}.json"), os.path.join(APP_HOME, "themes", f"{LAYOUT}.json"))
    print(f"  themes/{LAYOUT}.json")


def install_claude_extras():
    extras = os.path.join(HERE, "extras", "claude")
    scripts = os.path.join(CLAUDE_HOME, "woa")
    if os.path.exists(scripts):
        shutil.rmtree(scripts)
    shutil.copytree(os.path.join(extras, "scripts"), scripts, ignore=SKIPPED)
    print(f"  {scripts}")
    skill = os.path.join(CLAUDE_HOME, "skills", "woa-spin-out")
    if os.path.exists(skill):
        shutil.rmtree(skill)
    shutil.copytree(os.path.join(extras, "skills", "woa-spin-out"), skill, ignore=SKIPPED)
    print(f"  {skill}")
    hook = {"matcher": "Agent", "hooks": [{"type": "command", "command": f"python3 {scripts}/agent_redirect.py"}]}
    print("\nTo send Claude's open-ended subagents to Herdr tabs, add this to hooks.PreToolUse in "
          f"{CLAUDE_HOME}/settings.json, then start a new Claude session:\n")
    print(json.dumps(hook, indent=2))


def main(arguments):
    layout_name = LAYOUT
    extras = False
    while arguments:
        argument = arguments.pop(0)
        if argument == "--layout-name" and arguments:
            layout_name = arguments.pop(0)
        elif argument == "--with-claude-extras":
            extras = True
        else:
            print(__doc__)
            return 2
    if not os.path.isdir(APP_HOME):
        print(f"No Herdr folder at {APP_HOME}. Open Herdr once first (or set HERDR_APP_HOME).")
        return 1
    print(f"Installing into {APP_HOME}:")
    install_mods()
    install_layout(layout_name)
    if extras:
        print("\nClaude Code extras:")
        install_claude_extras()
    print(f"\nDone. Switch to it with: herdr-app do layout.switch '{json.dumps({'name': layout_name})}'")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
