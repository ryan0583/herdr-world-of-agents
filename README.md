# Herdr World of Agents

A layout and theme for [Herdr](https://herdr.dev), styled like an old-school football game's menus. Every agent gets its own pixel-art footballer, and the footballer runs while the agent works and waves when it needs you.

## What's in it

- **Agents panel (left).** One row per agent, grouped into Needs you, Working and Idle, with buttons for your spaces along the top. Sub-agents sit indented under their parent, wearing their parent's kit. "+ New agent" starts the space's default kind of agent (Claude, Codex, OpenCode, or your own), and "Find" searches your Claude Code sessions.
- **To-do list (right, top).** Start an agent on an item, or link one that's already running. Ticking off, deleting or clearing an item closes its agent's tab.
- **Pull requests (right, bottom).** Your open GitHub PRs, split into what needs you (changes requested, unanswered reviews, failing CI, ready to merge) and what's waiting on someone else.
- **Notifications.** The agent's footballer and what it last said. When Herdr isn't in front you get a system notification too.
- **Reboot recovery.** herdr-core brings terminals back after a reboot as plain shells. The panel remembers what each agent was running and resumes Claude Code and OpenCode agents.

## Install

```sh
git clone <this repo>
cd herdr-world-of-agents
python3 install.py
herdr-app do layout.switch '{"name": "Herdr-World-of-Agents"}'
```

The installer copies the `woa-*` mods, the layout and the colour theme into Herdr's folder (`~/.config/herdr-app`, or `$HERDR_APP_HOME`). It never touches your data, so running it again to update is safe.

You need Python 3 (the panels use a few small scripts). Some things are optional:

- [`gh`](https://cli.github.com), signed in, for the Pull requests panel. Without it, the panel says so. You can also hide the panel in Settings > Look ("Right panel").
- On macOS, `brew install terminal-notifier` for system notifications with the footballer in them. On Linux, `notify-send`.
- Pillow (`pip install pillow`), only if you want to rebuild the images in `tools/`.

## Settings

Everything works with no settings at all. To make a space, click the folder button next to the space buttons and pick a folder. The space is named after the folder, starts your default agent there, and gets a button from then on.

These files in `~/.config/herdr-app/data/` change things if you want (there are examples in `examples/`):

- `woa-spaces.json`: space buttons for spaces you haven't made yet (with their folder), each space's default kind of agent, and extra kinds of agent. The gear next to the space buttons sets a space's default for you, and closes the space (which also forgets it here).
- `woa-prs.json`: GitHub owners to leave out, and reviewers or CI checks to ignore.

To start a new agent with a key, add a binding to `~/.config/herdr-app/keys.json`, for example `"cmd-shift-c": "woa-agents.new-agent"`.

## Claude Code extras

`extras/claude/` has optional Claude Code add-ons: helpers run in their own tabs (nested under the agent that started them, and closed when they're done), and a skill to spin a side topic out into its own agent. See [extras/claude/README.md](extras/claude/README.md).

## Licence

MIT, see [LICENSE](LICENSE).

## Credits

The tagline font is [Jersey 15](https://fonts.google.com/specimen/Jersey+15), under the SIL Open Font License (`mods/woa-brand/fonts/OFL-Jersey15.txt`).
