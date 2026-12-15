# Claude Code extras

Optional. The theme works without these. They make Claude Code's helpers visible in the agents panel.

## What you get

- **Helpers in their own tabs.** When Claude would start an open-ended subagent (general-purpose, Explore, Plan), a hook stops it and has Claude start a helper agent in a new Herdr tab instead. The helper shows nested under its parent, in the parent's kit, so you can see what it's doing and step in. When it's finished, it writes its results to a file and messages the parent, and the parent closes its tab. Narrow subagents (web fetching, code reviewers and so on) still run as normal.
- **One level only.** Helpers can't start helpers. If one needs more help, it writes a brief for it in its results and the parent decides.
- **`/woa-spin-out` skill.** Hands a side topic in your chat to a new agent in its own tab, with a short brief, and nests it under your chat.

## Install

```sh
python3 install.py --with-claude-extras
```

That copies the scripts to `~/.claude/woa/` and the skill to `~/.claude/skills/woa-spin-out/`, then prints a hook entry. Add it to `hooks.PreToolUse` in `~/.claude/settings.json` yourself (the installer doesn't edit your settings). Hooks only load in new Claude sessions.

To let one session use normal subagents anyway, start it with `WOA_ALLOW_SUBAGENTS=1`.

## Files

- `scripts/agent_redirect.py`: the PreToolUse hook.
- `scripts/delegate.py`: starts a helper in its own tab.
- `scripts/close_helper.py`: closes a finished helper's tab (only the caller's own helpers).
- `scripts/link_child.py`: records that one agent was spun out of another, for the panel.
- `scripts/whoami.py`: which Herdr terminal, tab and space the caller is in.
- `skills/woa-spin-out/SKILL.md`: the spin-out skill.
