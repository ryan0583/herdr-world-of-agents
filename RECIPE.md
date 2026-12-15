# Herdr World of Agents

You run several coding agents at once, and the Herdr window looks like the menu screens of an old-school football game: deep navy, white capitals, chunky bordered buttons and orange highlights. Every agent is a little pixel-art footballer in its own kit. The footballer runs while the agent works, and waves when it needs you. A to-do list and your open GitHub pull requests sit on the right.

![Herdr World of Agents](preview.png)

## What you see

Three columns, left to right. The whole window is `#000020` navy, with `JetBrains Mono` 14px terminals and `Geist` for the interface. There is no titlebar (the macOS traffic lights sit at 12px, 16px).

1. **Left rail, 26px wide.** A thin strip with one small panel icon (14px) near the top, 54px down, clear of the logo row. It hides and shows the agents column.
2. **Agents column, 268px wide.** It holds two things, one above the other.
   - **Logo row, 46px high.** A chrome-gradient picture logo (116px by 34px) on the left. On the right, the words `WORLD OF AGENTS` in 14px `Jersey 15`, in dim grey-purple `#8585a2`. On macOS, outside fullscreen, the logo starts 76px in so it clears the traffic lights.
   - **Agents panel, filling the rest.** Top to bottom:
     - One button per space, side by side, each 28px high. The selected one has a white border and a `#000064` fill. The others have a `#6a6a9a` border and a `#000040` fill. A folder-plus icon follows (make a space) and then a gear (this space's default agent).
     - A green button, `+ New Claude agent` (or whichever kind the space uses), 30px high, `#2f7a00`. Next to it a navy `Find` button, 72px wide.
     - The agent list, in coloured section bars (28px high, white 12px text, count on the right, `#a1a1ae` border): `Pinned` (`#702010`, orange `#ff7a0e` border), `Needs you` (`#700020`), `Working` (`#2f7a00`) and `Idle` (`#000064`).
     - Each agent is a 34px bordered button: its footballer (26px by 26px) and its name in 13px white. The focused agent has a white border and a `#000064` fill.
3. **Work area.** The active tab's terminal panes fill the middle: `#000020` panes with a 1px border, a 1px orange focus border, 10px rounded corners and 8px gaps. Terminal padding is 14px, 12px.
4. **Right panel, 400px wide** (280px to 900px), split in half. Top is the to-do list. Bottom is the pull requests panel. Both use the same bordered-button style as the agents.
5. **Right rail, 26px wide**, the same as the left one, hiding and showing the right panel.

The palette is in the theme (see Built from): navy `#000020`, `#000040`, `#000064`, white text, orange accent `#ff7a0e`, green `#45a200` and `#70d000`, red `#f00000`.

## How it behaves

**Agent statuses.**

- **Working:** the footballer runs. Two poses swap about every 440 milliseconds, with a one-pixel hop on each step.
- **Blocked** (needs your permission or an answer): the footballer waves, swapping two waving poses every 700 milliseconds. The agent sits in the `Needs you` section.
- **Done:** it waves too, and also sits in `Needs you`. Herdr turns done into idle the moment you look at the agent, so the panel keeps its own queue. An agent that finishes, or gets blocked, stays shown as done or blocked until you send it another prompt or press `Mark handled` (the tick on hover).
- **Idle:** the footballer stands still, in the `Idle` section.
- A sub-agent in its own pane is drawn like a main agent, indented under its parent. A small sub-agent without a pane is a 26px row with a working spinner (12px, `#70d000`), a red exclamation-mark pill (under the `Needs you` bar) or a red `Needs you` pill for blocked, or a ring for idle. A small sub-agent never shows as done, because it reports to its parent.
- A parent takes the urgency of its most urgent sub-agent. A working parent is not pulled out of `Working` by a helper that is only done.
- Sorting is by urgency, then most recent change. Pinned agents come first.

**Footballers.** Each live agent gets its own player out of 24, kept across restarts. When an agent goes, its player is free again. A sub-agent, or an agent linked to a parent, wears its parent's kit: the player's own hair and skin with the parent's shirt, shorts, socks and boots.

**Clicks and hovers (agents).**

- Click a row: focus that agent's pane.
- Click the footballer: fold or unfold its sub-agents (only when it has some). A chevron at the right edge does the same, and shows a count when folded.
- Click a section bar: fold the section.
- Hover a row: buttons appear for `Mark handled` (only when queued), `unlink` (only on a linked agent), pin and close. Close takes two clicks: the first turns it into a red `Sure?`, the second closes the agent and its tab. Moving the pointer off the row disarms it.
- `+ New agent`: starts the selected space's default kind of agent in a new tab of that space, in the space's folder if it has one. Kinds are Claude, Codex, OpenCode and whatever Herdr knows is installed, plus your own.
- The space buttons: click to go to that space. A space from the settings that does not exist yet shows a `+` and is made on first click. A small orange count shows agents waiting on you in a space you are not looking at.
- Folder-plus: opens the system folder picker. It makes a space named after the folder (`api`, then `api 2` if the name is taken) and starts the default agent there.
- Gear: a small popup to choose the selected space's default agent. Kinds that are not installed are left out. Below a divider, a red `Close space`: the first click turns it into `Sure? Ends its N agents` on a `#f00000` fill, and the second closes the space (`space.close`, confirmed) and removes it from `woa-spaces.json`, so its button goes too.
- `Find`: opens the session finder (below).

**Session finder.** A 680px by 640px dialog titled `Find a session`. Type to search every Claude Code session by name or by what you typed in it. A word in the name counts for more than one in a prompt, and every word must match. Up and down move the selection, Enter or a click opens it, Escape closes. It shows 150 results at most. Opened from a space, it lists only sessions started in that space's folder, with a switch between `<space> only` and `All spaces`. A session whose agent is already open shows a green `Open` tag, and opening it focuses that agent. Otherwise it opens a new tab running `claude --resume <session id>` in the session's folder.

**To-do list.** Type and press Enter to add an item. A link in the text becomes the item's link and is taken out of the visible text. Click an item to tick it. Ticked items go into a collapsible `Done` bar with a two-click `Clear`. Hover an item for: start an agent on it, link a running agent (a picker popup), edit in place, move up, move down, delete (two clicks). Starting an agent opens a new tab running the space's default agent, with the first message `Let's work on this one from my to-do list: <text>` and the link. The first new agent to appear within 60 seconds is linked to the item. A linked agent shows as its footballer on the item, and clicking it jumps there. Ticking, deleting or clearing an item closes its agent's tab. The list re-reads its file every 2 seconds, so an agent can edit it too.

**Pull requests.** Your open GitHub PRs (up to 50), refreshed every 3 minutes and when you click the orange header. Sections: `Needs you`, `Waiting` and `Drafts` (folded by default). A PR needs you when any of these is true: changes requested; an unanswered review from a person; open Copilot findings; a pending Chromatic baseline; failing CI; approved and not merged. Each row says why. Otherwise it is waiting (`No reviews yet` or `Waiting on a reviewer`). Click a PR to open it in the browser. Drafts untouched for about six months are hidden.

**Notifications.** Nothing pops up inside Herdr for a finished or blocked agent while Herdr is in front. When it is not in front, the agent's footballer and its name show in a system notification (title is the agent's name, subtitle is `Finished` or `Needs you`, plus the space name if there is more than one space). The body is what a Claude Code agent last said, cut to 200 characters, or what tool it wants to use. Other agents just say `Finished` or `Needs you`. The in-app toast has a 4px stripe: red `#f00000` for needs you, orange `#ff7a0e` for finished, blue `#0000f0` for anything else.

**After a reboot.** A reboot kills agents, and Herdr brings each terminal back as a plain shell. The panel saves what each agent was running every minute, and on start, after a reboot, types the resume command into the matching shell: `claude --resume <session id>` for Claude Code, `opencode --continue` for OpenCode. Other agents are not resumed.

**Right panel setting.** `Right panel` in Settings > Look: `To-dos and pull requests` (default), `To-dos`, `Pull requests` or `Nothing`.

**Sprite poses.** Each of the 24 players has five 13 by 13 pixel pictures: `NN.svg` (standing: idle, and the small pictures in the to-do list), `NNa.svg` and `NNb.svg` (the two running poses, for working), and `NNw1.svg` and `NNw2.svg` (the two waving poses, for blocked and done). The notification uses `NNw1` (as a picture in the toast, and as `png/NN.png` in the system notification).

## Built from

**Files.** Copy or build these into Herdr's folder (`~/.config/herdr-app`, or `$HERDR_APP_HOME`):

- `layouts/Herdr-World-of-Agents.json`
- `themes/Herdr-World-of-Agents.json`
- `mods/woa-agents/`, `mods/woa-brand/`, `mods/woa-edge/`, `mods/woa-prs/`, `mods/woa-sessions/`, `mods/woa-toast/`, `mods/woa-todo/`

Every mod's `mod.json` has `"place": "none"` (they are only placed by the layout). `woa-sessions` adds `"overlay": { "width": 680, "height": 640 }`. `woa-agents` was cloned from Herdr's `agents` mod (version 0.1.18).

**Layout.** `row` root, with `background: "canvas"`, `theme: "Herdr-World-of-Agents"`, `font: "JetBrains Mono"`, `font_size: 14`, `ui_font: "Geist"`, `terminal_padding: [14, 12]`, `divider: { width: 1, color: "border" }`, `titlebar: "none"`, `traffic_lights: [12, 16]`, `toast: "woa-toast"`. Its `options.right_panel` is a `choice` (default `both`), with `set` for `todos` (hide `prs`), `prs` (hide `todos`) and `none` (hide `panel` and `rail-right`).

Children, in order. Every divider is `{ width: 1, color: "border" }`.

| id | type | content or children | size |
| --- | --- | --- | --- |
| `rail-left` | block | mod `woa-edge`, props `{ target: "sidebar", side: "left" }`, background `chrome` | 26px |
| `sidebar` | column | `brand` then `agents`, background `chrome`, min 44, max 480, `resizable: false` | 268px |
| `work` | column | `work-body` row, `resizable: false` | fills |
| `brand` (in `sidebar`) | block | mod `woa-brand`, `window_drag: true` | 46px |
| `agents` (in `sidebar`) | block | mod `woa-agents`, min 90 | weight 1 |
| `main` (in `work-body`) | block | `{ tab: "active", pane: { background: "background", border: { width: 1, color: "border" }, focus: { width: 1, color: "accent" }, radius: 10, gap: 8 } }` | fills |
| `panel` (in `work-body`) | column | `todos` then `prs` | 400px, min 280, max 900 |
| `todos` (in `panel`) | block | mod `woa-todo`, min 120 | weight 1 |
| `prs` (in `panel`) | block | mod `woa-prs`, min 120 | weight 1 |
| `rail-right` (in `work-body`) | block | mod `woa-edge`, props `{ target: "panel", side: "right" }`, background `chrome` | 26px |

**Theme** (`themes/Herdr-World-of-Agents.json`). `background #000020`, `foreground #ffffff`, `selection #0000a0`, `cursor #ffffff`. ANSI 0 to 15: `#303060 #f00000 #45a200 #ffc800 #2040ff #a040c0 #00a5e5 #afafba #5d5d89 #ff4040 #70d000 #ffff40 #6080ff #d070f0 #40d8ff #ffffff`. Colours: `canvas #000020`, `chrome #000020`, `surface #000040`, `popover #000040`, `raised #000064`, `hover #000058`, `selected #000070`, `border #1c1c5c`, `input #a1a1ae`, `foreground #ffffff`, `muted #afafba`, `dim #8585a2`, `accent #ff7a0e`, `accent_foreground #000020`, `solid #45a200`, `solid_foreground #ffffff`, `working #70d000`, `blocked #f00000`, `done #ff7a0e`, `idle #5d5d89`, `unknown #5d5d89`.

**Mods.** All are `View` classes using `gpui-kit` and `gpui-base`, and take colours from `theme()`.

- **`woa-brand`.** No props. The picture `mods/woa-brand/herdr.png` plus text in `Jersey 15`. The font file is `mods/woa-brand/fonts/Jersey15-Regular.ttf` (SIL Open Font Licence, with its licence text next to it). Herdr loads `.ttf` files in a mod's `fonts/` folder.
- **`woa-edge`.** Props `target` (a layout node id) and `side` (`left` or `right`). One button that calls `run("layout.toggle", { id: target })`. Icons: `panel-left.svg`, `panel-right.svg`. Tooltips: `Show or hide the agents (cmd-b)` and `Show or hide the to-dos and pull requests (cmd-shift-b)`.
- **`woa-agents`.** The main panel, about 1,100 lines. No props, except that the same mod draws its own popups (`spaceMenu`, `sortMenu`). Uses `agents`, `terminals`, `panes`, `focused`, `spaces`, `layout`, `theme`, `shared`, `setShared`, `setAgentOrder`, `openOverlay`, `closeOverlay`, `props`, `window`, `appHome`, `home`, `readTextFile`, `writeTextFile`, `nextCommand`, `exec`, `checking`, `knownAgents`, `pickFolder`. Also `localStorage` for `changed`, `pins`, `sprites`, `attention` and `lastStatus`. Commands: `woa-agents.new-agent` and `woa-agents.find`. Shared state it publishes: `woa.sprites` (agent address to player number), `woa.defaultArgv` (the space's agent argv), `agents.sort`, `sidebar.width`, `sidebar.collapsed`. It runs `run(...)` with `pane.focus`, `tab.new`, `tab.close`, `space.select`, `space.new`, `terminal.pin`, `terminal.peek`, `layout.resize`. Below 160px wide the sidebar draws a compact rail: a number and a status mark per agent. A `»` button unfolds it (to the saved width, or 268px).
- **`woa-agents/scripts/agent_state.py`.** `snapshot` and `restore` (see How it behaves). Runs `hc ls --json`, `hc get <address> --json` and `hc send <address> <command>`. Saves to `data/woa-agent-state.json`.
- **`woa-agents/team_kit.py <player> <kit>`.** Makes `pixels/team/<player>k<kit><pose>.svg` for the poses none, `a`, `b`, `w1` and `w2`. In each sprite, the head rows 0 to 4 keep the player's own hair, skin and eyes. Every other pixel comes from the kit player's sprite. The panel asks for it on first use, and shows the plain sprite until it exists.
- **`woa-todo`.** No props, except `pick` (an item id) which draws the agent picker popup (340px wide). Data in `data/woa-todos.json`: `{ "lists": [ { "name", "items": [ { "id", "text", "url"?, "agent"?, "done", "created" } ] } ] }`. The default list is named `TO DO`. Each change re-reads the file and writes only if nobody changed it meanwhile. Icons in the mod folder: `chain.svg`, `link.svg`, `pencil.svg`, `play.svg`, `up.svg`. Bars: header `#0000c8`, other lists `#000064`, done `#2f5a00`.
- **`woa-prs`.** No props. Runs `gh api user --jq .login`, `gh search prs --author @me --state open --limit 50`, and `gh pr view <number> --repo <owner/repo> --json reviewDecision,reviews,comments,statusCheckRollup` for each PR. Ignores logins ending in `[bot]`, `github-actions` and `chromatic-com`, and checks matching `chromatic`, `complete` or `^UI (Tests|Review)$`. Reads `data/woa-prs.json` for more.
- **`woa-sessions`.** Props from the agents panel: `spaceId`, `spaceName`, `folder`. Runs `scripts/session_index.py` each time it opens, then reads `~/.cache/woa-sessions/index.json`. The index holds each session's name, folder, last-active time and the prompts you typed (400 characters each, the first 40 and last 40 of a long session). It keeps nothing Claude said.
- **`woa-toast`.** Named in the layout's `toast` field. Reads the notification props `title`, `body` and the `agent.focus` action. Runs `scripts/last_message.py <terminal address>` (which runs `hc get <address> --json`), then `open -a <terminal-notifier.app> --args ...` on macOS or `notify-send` on Linux.

**Shipped Herdr mods it leans on.** Icons from `mods/workspace-chrome/`: `check.svg`, `x.svg`, `chevron-down.svg`, `chevron-right.svg`, `pin.svg`, `pin-off.svg`, `spinner.svg`, `folder-plus.svg`, `settings.svg`, `clock.svg`, `layers.svg`.

**Art.** 24 players in `mods/woa-agents/pixels/`: `01` to `24`, each with `NN.svg`, `NNa.svg`, `NNb.svg`, `NNw1.svg` and `NNw2.svg`. All are 13 by 13 pixel grids (`viewBox="0 0 13 13"`, `shape-rendering="crispEdges"`, one `<rect>` per pixel), drawn at 26px (the picker and the toast use 22px and 39px). Notification pictures are `mods/woa-toast/png/01.png` to `24.png`, the `w1` pose scaled up 8 times (104px by 104px) with a transparent background. Optional helper scripts for these are in `tools/`: `make_notification_images.py` (needs Pillow) and `make_brand_logo.py`.

**Optional data files** in `data/` (examples in `examples/`):

- `woa-spaces.json`: `{ "spaces": [ { "name", "folder", "agent" } ], "agents": { "<id>": { "label", "argv" } }, "defaultAgent": "claude" }`. A leading `~` in a folder means the home folder.
- `woa-prs.json`: `{ "skipOwners": [...], "ignoredReviewers": [...], "ignoredChecks": [...] }`. The last two are regular expressions.

**Key binding** (not shipped): `"cmd-shift-c": "woa-agents.new-agent"` in `keys.json`.

## Watch out

- **The theme is a separate file.** The layout names `"theme": "Herdr-World-of-Agents"`, and that file lives in `themes/Herdr-World-of-Agents.json`, outside `layouts/` and `mods/`. Copy it to `~/.config/herdr-app/themes/` as well. If you do not, the terminal colours and every `t.*` colour fall back to something else, and the look is wrong.
- **What reaches the network.** Only the `gh` CLI, and only from the pull requests panel. It talks to GitHub with your own `gh` login. Nothing else in the mods fetches anything. Opening a link hands the URL to your browser.
- **What runs programs.**
  - `python3` runs `agent_state.py` (`restore` once on start, `snapshot` every minute), `team_kit.py` (on first use of a team kit), `session_index.py` (each time the finder opens) and `last_message.py` (each time a notification is sent).
  - Those scripts run `hc` (`ls`, `get`, and `send`). `hc send` types a resume command into a terminal after a reboot.
  - `gh` (the pull requests panel, every 3 minutes).
  - `open -a <terminal-notifier.app>` on macOS, or `notify-send` on Linux, for system notifications. On macOS the app is looked for in `/opt/homebrew/opt/terminal-notifier/` and then `/usr/local/opt/terminal-notifier/`.
  - `open` (macOS) or `xdg-open` (Linux) to open a pull request or a to-do link in your browser.
- **What reads or writes outside the mods' own folders.**
  - Claude Code's folder (`$CLAUDE_CONFIG_DIR`, else `~/.claude`): `sessions/<pid>.json` (to find a session id), and every transcript in `projects/*/<session id>.jsonl`. `last_message.py` reads the end of one transcript. `session_index.py` reads all of them, for the prompts you typed.
  - `~/.cache/woa-sessions/index.json`: written by the session finder.
  - Herdr's `data/` folder: `woa-spaces.json` (read, and written by the gear and folder-plus), `woa-prs.json` (read only), `woa-todos.json` (read and written), `woa-agent-links.json` (read, and written by `unlink`) and `woa-agent-state.json` (read and written by `agent_state.py`).
  - `/proc/stat` or `sysctl -n kern.boottime`, to tell when the machine booted.
  - `localStorage`, for sprites, pins and the attention queue.
- **The optional settings files.** `data/woa-spaces.json` and `data/woa-prs.json` are not needed. With no files, everything works: spaces are just Herdr's own, and every space starts Claude. The gear and folder-plus button create `woa-spaces.json` for you. `woa-prs.json` is only ever written by hand.
- **The pull requests panel needs `gh`**, installed and signed in (`gh auth login`). Without it the panel says `Couldn't load: this panel needs the GitHub CLI (gh)`. Hide the panel with the `Right panel` setting if you do not use GitHub. The Chromatic and Copilot checks are built in and fit GitHub repos that use them. They are harmless otherwise.
- **Needs Python 3** on the path, for the four scripts. Without it, the panels still draw but reboot recovery, the session finder and last-message text do nothing.
- **Reboot recovery only resumes Claude Code and OpenCode.** For Claude Code it needs `~/.claude/sessions/<pid>.json`, which Claude Code keeps while it runs. OpenCode resumes its last session in that folder. Any other agent comes back as a plain shell.
- **System notifications on macOS need `terminal-notifier`** (`brew install terminal-notifier`). It must be launched as an app, with `open -a`, or macOS refuses it. Without it, and without `notify-send` on Linux, you get no system notification at all.
- **Sprites are an exact build.** Each file is a 13 by 13 pixel grid with one `<rect>` per pixel and no gaps, because `team_kit.py` reads them with a pattern for `<rect x y width="1" height="1" fill="#rrggbb"/>`. A different format breaks team kits. The kit swap is decided by colour: rows 0 to 4 are the head, and colours used there count as the player's own.
- **24 players, then they repeat.** With more than 24 live agents, players are reused.
- **Pose swapping has no timer.** The two poses are stacked and their opacity is looped natively (`.loop("opacity", ...)`), so there is no re-render. Do not replace it with a timer that redraws the list.
- **The tooltips name three keys that this build does not set.** `cmd-b` (hide agents), `cmd-shift-b` (hide the right panel) and `cmd-shift-c` (new agent). The first two must exist in your `keys.json` as `layout.toggle:sidebar` and `layout.toggle:panel`. The third is yours to add (above). The layout works by mouse without any of them.
- **The agents sidebar has `resizable: false`.** You cannot drag it. It only goes narrow when Herdr folds it (below 160px).
- **A sort menu exists but nothing opens it.** The code can list agents grouped by space (`agents.sort` set to `grouped`), but there is no button for it. The list is always sorted by priority.
- **Mod names are tied to paths.** Pictures are loaded as `mods/woa-agents/pixels/...`, `mods/woa-edge/...`, `mods/woa-todo/...`, `mods/woa-brand/herdr.png` and `mods/woa-toast/png/...`. Rename a mod and you must change those paths and the `mod` names in the layout.
- **Claude Code extras are not part of this layout.** `extras/claude/` has optional hooks and a skill that start helper agents in their own tabs, nested under their parent. The layout works without them.

## Done when

1. `herdr-app check` passes for each of the seven `woa-*` mods.
2. `herdr-app do layout.switch '{"name": "Herdr-World-of-Agents"}'` gives a navy window with no titlebar, a 26px rail on each side, a 268px agents column and a 400px right panel.
3. The theme loads: the terminal background is `#000020` and the focused pane has a 1px orange border.
4. The logo row shows the logo and `WORLD OF AGENTS` in `Jersey 15`.
5. Start two agents. Each gets a different footballer. The one working runs, and a finished or blocked one waves and sits in `Needs you`.
6. Pressing the `Mark handled` tick, or sending the agent a prompt, clears the wave.
7. The `+ New agent` button opens a new tab with the space's default agent. The `Find` button opens the session finder, and typing narrows the list.
8. Add a to-do with a link in it. The link icon appears. Start an agent on it, and the agent's footballer shows on the item. Tick the item and the agent's tab closes.
9. With `gh` signed in, the pull requests panel lists your open PRs under `Needs you`, `Waiting` and `Drafts`. Without `gh` it says what is missing.
10. The two rail buttons hide and show the agents column and the right panel. The `Right panel` setting changes what the right side shows.
11. Make the window lose focus, then finish an agent. A system notification appears with its footballer and its name.
