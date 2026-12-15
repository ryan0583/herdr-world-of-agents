// Agents in grouped or priority views; parents take their most urgent sub-agent's place.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, terminals, panes, focused, spaces, run, theme, shared, setShared, setAgentOrder, openOverlay, closeOverlay, props, window, layout, appHome, readTextFile, writeTextFile, nextCommand, exec, home, checking, knownAgents, pickFolder } from "herdr";

// Spaces: each space can have its own default kind of agent. The agents list shows the selected space's agents only,
// and "+ New agent" starts that space's default kind in that space's folder. With no settings, the space buttons are
// just Herdr's own spaces and every space starts Claude. The folder button at the end of the row opens the system
// folder picker and makes a space there (named after the folder), saving it to woa-spaces.json.
//
// Optional settings in data/woa-spaces.json (the gear writes the "agent" of a space for you):
//   {
//     "spaces": [{ "name": "Work", "folder": "~/code/work", "agent": "claude" }],   buttons for spaces to create on first click
//     "agents": { "aider": { "label": "Aider", "argv": ["aider"] } },              extra kinds of agent, or changed built-ins
//     "defaultAgent": "claude"                                                    for spaces without their own
//   }
const BUILT_IN_KINDS = {
  claude: { label: "Claude", argv: ["claude"] },
  codex: { label: "Codex", argv: ["codex"] },
  opencode: { label: "OpenCode", argv: ["opencode"] },
};
const DEFAULT_SPACES = [];
const sameName = (first, second) => String(first ?? "").trim().toLowerCase() === String(second ?? "").trim().toLowerCase();

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// To the rail (on macOS wide enough for the traffic lights), or back to the width it had.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  // Mods edited before the rail went by width still read the flag.
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

// Drops what an agent puts before its title: a status glyph or spinner and the separator
// after it ("✦  Working", "⠋ - Thinking"), and Codex's blinking "[ ! ] " / "[ . ] " mark.
// Stops at an opening bracket or quote, so a title that starts with one ("[web] login") keeps it,
// and at an emoji ("🔴 login", "❤️ deploy"), except for known status marks.
const clean = (s) => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();

function leadPanes(all) {
  const leads = new Map();
  for (const p of all) {
    if (!p.terminal) continue;
    const current = leads.get(p.tab);
    // First agent, else first focused terminal, else first terminal in the tab.
    if (!current || (!current.program?.agent && (p.program?.agent || (!current.focused && p.focused)))) leads.set(p.tab, p);
  }
  return leads;
}

function title(tab, l) {
  const prog = l?.program?.name;
  const live = clean(l?.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((l?.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== (l?.terminal ?? l?.address) && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== l?.program?.key;
  return (tab.name === prog || !tab.named) && telling ? live : tab.name;
}
const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
// A sub-agent without a pane isn't in agents(): its raw word, error counting as
// blocked. It's never done: it reports to its parent, and the parent's done is the news.
// A kept sub-agent (one with a pane) is in agents() too: it keeps its own status, done included.
const kidStatus = (k, listed) => {
  if (listed.has(k.address)) return listed.get(k.address);
  const s = k.status;
  return s === "error" ? "blocked" : s === "done" ? "idle" : s;
};
const SORTS = [
  { id: "priority", label: "Priority", icon: "clock" },
  { id: "grouped", label: "Grouped by space", icon: "layers" },
];
const sortOf = () => SORTS.find((s) => s.id === shared("agents.sort")) ?? SORTS[0];
const SECTION = { 4: "Needs you", 3: "Done", 2: "Working", 1: "Idle" };
const SECTION_STATUS = { 4: "blocked", 3: "done", 2: "working" };
// Fill and border colours of the section bars, in the style of a classic football game's menus.
const SECTION_BAR = {
  "sec-4": ["#700020", "#a1a1ae"],
  "sec-2": ["#2f7a00", "#a1a1ae"],
  "sec-1": ["#000064", "#a1a1ae"],
  pinned: ["#702010", "#ff7a0e"],
};

// Every agent gets its own pixel-art footballer in a different kit (pixels/NN.svg) instead of its program's icon, so
// rows are easy to tell apart. Assigned once per agent and kept across restarts. Sub-agents wear their parent's kit
// (team_kit.py).
const GLYPHS = Array.from({ length: 24 }, (_, index) => String(index + 1).padStart(2, "0"));

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// The agent's icon from the app's program table: a one-color glyph or a picture.
function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

export default class Agents extends View {
  init(_props, cx) {
    if (props()?.sortMenu) return;
    if (props()?.spaceMenu) {
      // The space menu is a small popup: it only needs the settings, to show the current default, and which
      // kinds of agent are installed.
      this.spaceConfig = DEFAULT_SPACES;
      this.spaceConfigRaw = undefined;
      this.loadSpaces(cx);
      this.loadKnownAgents(cx);
      return;
    }
    this.folded = new Set();
    // Each agent's last state and when it changed (ms), kept across restarts.
    try { this.changed = JSON.parse(localStorage.getItem("changed") ?? "{}"); } catch { this.changed = {}; }
    if (!this.changed || typeof this.changed !== "object" || Array.isArray(this.changed)) this.changed = {};
    try { this.pendingPins = JSON.parse(localStorage.getItem("pins") ?? "[]"); } catch { this.pendingPins = []; }
    if (!Array.isArray(this.pendingPins)) this.pendingPins = [];
    if (!this.pendingPins.length) localStorage.removeItem("pins");
    this.migratingPins = new Set();
    cx.timer.every(30000, (cx) => cx.notify());
    this.spaceConfig = DEFAULT_SPACES;
    this.spaceConfigRaw = undefined;
    this.loadSpaces(cx);
    this.loadKnownAgents(cx);
    // Linked agents: data/woa-agent-links.json ({ "links": { "<child terminal>": "<parent terminal>" } }) says which
    // agent was spun out of which; extras/claude's link script writes it. A linked agent is shown nested under its parent.
    this.links = {};
    this.linksRaw = undefined;
    this.loadLinks(cx);
    cx.timer.every(5000, (cx) => { if (window()?.visible !== false) { this.loadSpaces(cx); this.loadLinks(cx); } });
    // Render stops while Herdr is hidden, so a new agent would have no footballer when its notification wants one.
    // Cheap: it only publishes when something changed.
    cx.timer.every(1000, (cx) => { this.assignGlyphs(agents().map((a) => a.address)); this.makeTeamKits(cx); });
    // Surviving a reboot: after one, herdr-core brings every terminal back as a plain shell, so we remember which agent
    // each was running (snapshot, every minute) and type the resume command into it (restore, once, on start).
    // See scripts/agent_state.py. Restore does nothing unless the machine rebooted since the last snapshot.
    if (!checking()) {
      const agentState = `${appHome()}/mods/woa-agents/scripts/agent_state.py`;
      let restored = false;
      exec("python3", [agentState, "restore", appHome()], { timeout: 180000 }).catch(() => {}).then(() => { restored = true; });
      cx.timer.every(60000, () => { if (restored) exec("python3", [agentState, "snapshot", appHome()]).catch(() => {}); });
    }
    // The new-agent key (keys.json: "woa-agents.new-agent") starts the selected space's default kind of agent.
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "new-agent") this.newAgent();
        if (command === "find") this.openFinder();
        cx.notify();
      }
    });
  }

  spacesPath() {
    return `${appHome()}/data/woa-spaces.json`;
  }

  // Picks up edits to data/woa-spaces.json (by hand, by an agent, or from the space menu).
  loadSpaces(cx) {
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(this.spacesPath());
        if (text !== null && text !== this.spaceConfigRaw) {
          const parsed = JSON.parse(text);
          // "~/code" means the home folder, as in a shell.
          const expand = (folder) => (typeof folder === "string" && /^~(\/|$)/.test(folder) ? home() + folder.slice(1) : folder);
          this.spaceConfig = (Array.isArray(parsed.spaces) ? parsed.spaces : []).map((entry) => ({ ...entry, folder: expand(entry.folder) }));
          this.extraKinds = parsed.agents && typeof parsed.agents === "object" && !Array.isArray(parsed.agents) ? parsed.agents : {};
          this.defaultKind = typeof parsed.defaultAgent === "string" ? parsed.defaultAgent : null;
          this.spaceConfigRaw = text;
          cx.notify();
        }
      } catch { /* keep the last good list */ }
    });
  }

  linksPath() {
    return `${appHome()}/data/woa-agent-links.json`;
  }

  loadLinks(cx) {
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(this.linksPath());
        if (text === null) return;
        if (text !== this.linksRaw) {
          const parsed = JSON.parse(text);
          if (parsed.links && typeof parsed.links === "object" && !Array.isArray(parsed.links)) {
            this.links = parsed.links;
            this.linksRaw = text;
            cx.notify();
          }
        }
      } catch { /* keep the last good links */ }
    });
  }

  // Cuts an agent loose from its parent: it goes back to being a top-level row.
  unlinkAgent(cx, address) {
    delete this.links[address];
    cx.notify();
    cx.spawn(async () => {
      try {
        const path = this.linksPath();
        const text = await readTextFile(path);
        const data = text === null ? { links: {} } : JSON.parse(text);
        delete data.links[address];
        this.linksRaw = `${JSON.stringify(data, null, 2)}\n`;
        await writeTextFile(path, this.linksRaw, text);
      } catch { /* the next read puts the link back, which is the safe failure */ }
    });
  }

  currentSpace() {
    return spaces().find((space) => space.active) ?? null;
  }

  // The settings entry for a space, matched by name (or by folder).
  configFor(space) {
    if (!space) return null;
    return this.spaceConfig.find((entry) => sameName(entry.name, space.name)) ?? this.spaceConfig.find((entry) => entry.folder && entry.folder === space.folder) ?? null;
  }

  // Every kind of agent: the ones Herdr knows (with whether each is installed), or a few built-in ones until Herdr
  // has said, then any from the settings (which can also change one of those).
  kinds() {
    const kinds = this.known
      ? Object.fromEntries(this.known.map((program) => [program.key, { label: program.name, argv: program.run, installed: program.installed }]))
      : { ...BUILT_IN_KINDS };
    for (const [id, kind] of Object.entries(this.extraKinds ?? {})) {
      if (Array.isArray(kind?.argv) && kind.argv.length) kinds[id] = { label: String(kind.label ?? id), argv: kind.argv.map(String), own: true };
    }
    return kinds;
  }

  // A kind by id, falling back to the settings' default, then Claude.
  kind(id) {
    const kinds = this.kinds();
    return kinds[id] ?? kinds[this.defaultKind] ?? kinds.claude ?? BUILT_IN_KINDS.claude;
  }

  kindFor(space) {
    return this.kind(this.configFor(space)?.agent);
  }

  // Herdr's list of agents people can start, and whether each is installed (Herdr asks the shell agents start in).
  loadKnownAgents(cx) {
    cx.spawn(async (cx) => {
      try {
        const known = (await knownAgents()).filter((program) => Array.isArray(program.run) && program.run.length);
        if (known.length) this.known = known;
      } catch { /* keep the built-in kinds */ }
      cx.notify();
    });
  }

  // "+": pick a folder with the system's picker, and make a space there, named after the folder, starting this
  // layout's default agent. It's saved in the settings, so its button comes back if the space is closed. A folder
  // that already has a space just goes to it.
  newSpace(cx) {
    cx.spawn(async (cx) => {
      let folder;
      try { folder = await pickFolder({ prompt: "Make space" }); } catch { return; }
      if (!folder) return;
      folder = folder.replace(/\/+$/, "") || "/";
      const existing = spaces().find((space) => space.folder === folder);
      if (existing) { run("space.select", { id: existing.id }); return; }
      const base = folder.split("/").filter(Boolean).pop() ?? "Home";
      // Two folders with the same last part (work/api, personal/api) get "api" and "api 2".
      const taken = new Set([...spaces().map((space) => space.name), ...this.spaceConfig.map((entry) => entry.name)].map((name) => String(name ?? "").toLowerCase()));
      let name = base;
      for (let count = 2; taken.has(name.toLowerCase()); count += 1) name = `${base} ${count}`;
      run("space.new", { name, folder, argv: this.kind(null).argv });
      try {
        const path = this.spacesPath();
        const text = await readTextFile(path);
        const data = text === null ? {} : JSON.parse(text);
        data.spaces = Array.isArray(data.spaces) ? data.spaces : [];
        data.spaces.push({ name, folder });
        await writeTextFile(path, `${JSON.stringify(data, null, 2)}\n`, text);
      } catch { /* the space is made either way; it just won't come back by itself */ }
      this.loadSpaces(cx);
    });
  }

  // Only the selected space's agents are listed (everything, when no space is selected).
  forSpace(list, space) {
    return space ? list.filter((agent) => agent.space === space.id) : list;
  }

  // The space buttons: configured spaces first (created when you first click one), then any other existing space.
  spaceEntries() {
    const live = spaces();
    const entries = this.spaceConfig.map((entry) => {
      const existing = live.find((space) => sameName(space.name, entry.name)) ?? live.find((space) => entry.folder && space.folder === entry.folder);
      return { name: entry.name, folder: entry.folder, agent: entry.agent, id: existing?.id ?? null };
    });
    for (const space of live) {
      if (!entries.some((entry) => entry.id === space.id)) entries.push({ name: space.name, folder: space.folder, agent: this.configFor(space)?.agent, id: space.id });
    }
    return entries;
  }

  openSpace(entry) {
    if (entry.id) { run("space.select", { id: entry.id }); return; }
    const kind = this.kind(entry.agent);
    run("space.new", { name: entry.name, ...(entry.folder ? { folder: entry.folder } : {}), argv: kind.argv });
  }

  // The session finder lists the selected space's sessions (those started in its folder), with a switch for all.
  openFinder() {
    const space = this.currentSpace();
    const folder = this.configFor(space)?.folder ?? space?.folder;
    openOverlay({ mod: "woa-sessions", kind: "dialog", width: 680, height: 640, props: space && folder ? { spaceId: space.id, spaceName: space.name, folder } : {} });
  }

  newAgent() {
    const space = this.currentSpace();
    const folder = this.configFor(space)?.folder;
    run("tab.new", { ...(space ? { space: space.id } : {}), ...(folder ? { folder } : {}), argv: this.kindFor(space).argv });
  }

  // Saves a space's default kind of agent: re-reads the file, changes one entry, writes only if it's unchanged.
  saveDefaultAgent(cx, name, agentKind) {
    cx.spawn(async () => {
      try {
        const path = this.spacesPath();
        const text = await readTextFile(path);
        const data = text === null ? {} : JSON.parse(text);
        data.spaces = Array.isArray(data.spaces) ? data.spaces : DEFAULT_SPACES.map((entry) => ({ ...entry }));
        let entry = data.spaces.find((candidate) => sameName(candidate.name, name));
        if (!entry) {
          entry = { name, folder: spaces().find((space) => sameName(space.name, name))?.folder ?? "" };
          data.spaces.push(entry);
        }
        entry.agent = agentKind;
        await writeTextFile(path, `${JSON.stringify(data, null, 2)}\n`, text);
      } catch { /* leave the setting as it was */ }
      closeOverlay(props().overlay);
    });
  }

  // "Close space" in the gear's menu: ends the space and its agents, and forgets it in the settings, so its button
  // goes too (otherwise a space made with the folder button would come back as a "+").
  closeSpace(cx, name, id) {
    cx.spawn(async () => {
      if (id) run("space.close", { id, confirmed: true });
      try {
        const path = this.spacesPath();
        const text = await readTextFile(path);
        if (text !== null) {
          const data = JSON.parse(text);
          if (Array.isArray(data.spaces)) {
            data.spaces = data.spaces.filter((entry) => !sameName(entry.name, name));
            await writeTextFile(path, `${JSON.stringify(data, null, 2)}\n`, text);
          }
        }
      } catch { /* the space is closed either way */ }
      closeOverlay(props().overlay);
    });
  }

  // One button per space (a small orange count shows agents waiting on you in a space you're not looking at), and
  // a gear for the selected space's settings: its default kind of agent, and closing it.
  spaceRow(t, every, space) {
    const entries = this.spaceEntries();
    const waiting = (id) => every.filter((agent) => agent.space === id && (agent.status === "blocked" || agent.status === "done" || this.attention?.[agent.address])).length;
    return h_flex()
      .mx(8)
      .mt(10)
      .mb(6)
      .gap(4)
      .flex_none()
      .items_center()
      .children(entries.map((entry) => {
        const selected = Boolean(entry.id) && entry.id === space?.id;
        const badge = entry.id && !selected ? waiting(entry.id) : 0;
        const kind = this.kind(entry.agent);
        return h_flex()
          .id(`space-${entry.name}`)
          .flex_1()
          .min_w(0)
          .h(28)
          .px(8)
          .gap(6)
          .items_center()
          .justify_center()
          .border(1)
          .border_color(selected ? "#ffffff" : "#6a6a9a")
          .bg(selected ? t.raised : t.surface)
          .text_size(12)
          .text_color(selected ? t.foreground : t.muted)
          .cursor_pointer()
          .hover((style) => style.bg(t.hover))
          .tooltip(entry.id ? `Go to ${entry.name}` : `Start the ${entry.name} space with a ${kind.label} agent`)
          .on_click(() => this.openSpace(entry))
          .child(div().truncate().child(entry.name))
          .when(badge > 0, (element) => element.child(h_flex().flex_none().px(5).h(16).items_center().bg("#ff7a0e").text_size(11).text_color("#000020").child(String(badge))))
          .when(!entry.id, (element) => element.child(div().flex_none().text_color(t.dim).child("+")));
      }))
      .child(
        div()
          .id("space-new")
          .flex_none()
          .p(5)
          .text_color(t.dim)
          .cursor_pointer()
          .hover((style) => style.text_color(t.foreground))
          .tooltip("New space: pick its folder")
          .on_click((_event, cx) => this.newSpace(cx))
          .child(svg("mods/workspace-chrome/folder-plus.svg").size(14)),
      )
      .child(
        div()
          .id("space-settings")
          .flex_none()
          .p(5)
          .text_color(t.dim)
          .cursor_pointer()
          .hover((style) => style.text_color(t.foreground))
          .tooltip("This space's settings: default agent, or close it")
          // Tall enough for every kind it will offer (installed ones, your own, and the current one): the heading,
          // then 31px a row, then the divider and "Close space".
          .on_click(() => {
            if (!space) return;
            const rows = Object.values(this.kinds()).filter((kind) => kind.installed !== false || kind.own).length + 1;
            openOverlay({ mod: "woa-agents", kind: "popup", width: 230, height: 46 + 31 * rows + 42, props: { spaceMenu: space.name, spaceId: space.id } });
          })
          .child(svg("mods/workspace-chrome/settings.svg").size(14)),
      );
  }

  // The little menu behind the gear: which kind of agent "+ New agent" starts in this space, and "Close space"
  // (two clicks, like closing an agent).
  spaceMenu(t) {
    const name = props().spaceMenu;
    const spaceId = props().spaceId;
    const agentCount = agents().filter((agent) => agent.space === spaceId).length;
    const armed = this.confirmSpaceClose === true;
    const kinds = this.kinds();
    const chosen = this.spaceConfig.find((entry) => sameName(entry.name, name))?.agent;
    const current = kinds[chosen] ? chosen : kinds[this.defaultKind] ? this.defaultKind : "claude";
    // Kinds whose program isn't installed are left out (until the check is back, all are shown). Your own kinds
    // from the settings and the current choice always show.
    const offered = Object.entries(kinds).filter(([id, kind]) => kind.installed !== false || kind.own || id === current);
    return v_flex()
      .w_full()
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).child(`Default agent for ${name}`))
      .children(offered.map(([id, kind]) => h_flex()
        .id(`kind-${id}`)
        .h(31)
        .px(8)
        .gap(9)
        .rounded(7)
        .items_center()
        .text_color(t.foreground)
        .hover((el) => el.bg(t.hover))
        .on_click((_event, cx) => this.saveDefaultAgent(cx, name, id))
        .child(div().flex_1().child(kind.label))
        .when(id === current, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(14).flex_none().text_color(t.foreground)))))
      .child(div().mx(8).my(5).h(1).bg(t.border))
      .child(h_flex()
        .id("space-close")
        .h(31)
        .px(8)
        .rounded(7)
        .items_center()
        .when(armed, (el) => el.bg("#f00000").text_color("#ffffff"))
        .when(!armed, (el) => el.text_color("#ff4040").hover((style) => style.bg(t.hover)))
        .on_click((_event, cx) => {
          if (!armed) { this.confirmSpaceClose = true; cx.notify(); return; }
          this.closeSpace(cx, name, spaceId);
        })
        .child(armed
          ? (agentCount > 0 ? `Sure? Ends its ${agentCount} agent${agentCount === 1 ? "" : "s"}` : "Sure?")
          : "Close space"));
  }

  // Gives each live agent a character nobody else live has. Agents that are gone free theirs.
  assignGlyphs(addresses) {
    if (!this.glyphs) {
      try { this.glyphs = JSON.parse(localStorage.getItem("sprites") ?? "{}"); } catch { this.glyphs = {}; }
      if (!this.glyphs || typeof this.glyphs !== "object" || Array.isArray(this.glyphs)) this.glyphs = {};
    }
    const live = new Set(addresses);
    let changed = false;
    for (const address of Object.keys(this.glyphs)) {
      if (!live.has(address)) { delete this.glyphs[address]; changed = true; }
    }
    const taken = new Set(Object.values(this.glyphs));
    for (const address of addresses) {
      if (this.glyphs[address]) continue;
      const free = GLYPHS.find((glyph) => !taken.has(glyph)) ?? GLYPHS[Object.keys(this.glyphs).length % GLYPHS.length];
      this.glyphs[address] = free;
      taken.add(free);
      changed = true;
    }
    if (changed) { try { localStorage.setItem("sprites", JSON.stringify(this.glyphs)); } catch {} }
    // Let other panels (the to-do list shows a linked agent as its footballer) see who is which. Only on a
    // real change: setting shared state redraws every panel.
    const published = JSON.stringify(this.glyphs);
    if (published !== this.publishedSprites) {
      this.publishedSprites = published;
      setShared("woa.sprites", { ...this.glyphs });
    }
  }

  // Team kits: the sprite for player `own` wearing `kit`'s kit (pixels/team/, made on first use by
  // team_kit.py). Until it's made, the player's own sprite.
  // Render can't start work, so it only asks (state "wanted"); makeTeamKits, on the 1s timer, makes them.
  teamSprite(own, kit) {
    if (!own || !kit || own === kit) return own;
    const name = `team/${own}k${kit}`;
    this.teamKits ??= new Map();
    const state = this.teamKits.get(name);
    if (state === "ready") return name;
    if (!state) this.teamKits.set(name, { own, kit });
    return own;
  }

  makeTeamKits(cx) {
    for (const [name, state] of this.teamKits ?? []) {
      if (typeof state !== "object") continue;
      this.teamKits.set(name, "making");
      cx.spawn(async (cx) => {
        const file = `${appHome()}/mods/woa-agents/pixels/${name}w2.svg`;
        const exists = async () => { try { return (await readTextFile(file)) !== null; } catch { return false; } };
        if (!(await exists())) {
          try { await exec("python3", [`${appHome()}/mods/woa-agents/team_kit.py`, state.own, state.kit]); } catch { /* checked below */ }
        }
        // The last pose written is w2, so once it's there they all are.
        this.teamKits.set(name, (await exists()) ? "ready" : "failed");
        cx.notify();
      });
    }
  }

  // Attention queue: Herdr turns "done" into "idle" the moment you look at an agent, which
  // is exactly when it is easiest to forget it. So an agent that finishes (working to done or idle) or
  // gets blocked stays queued, and shows as done or blocked, until you send it another prompt (it goes
  // back to working) or click "Mark handled". Kept in localStorage so it survives restarts.
  loadAttention() {
    if (this.attention) return;
    const read = (key) => {
      try {
        const value = JSON.parse(localStorage.getItem(key) ?? "{}");
        return value && typeof value === "object" && !Array.isArray(value) ? value : {};
      } catch { return {}; }
    };
    this.attention = read("attention");
    this.lastStatus = read("lastStatus");
  }

  saveAttention() {
    try {
      localStorage.setItem("attention", JSON.stringify(this.attention));
      localStorage.setItem("lastStatus", JSON.stringify(this.lastStatus));
    } catch {}
  }

  observeAttention(list) {
    this.loadAttention();
    const now = Date.now();
    const live = new Set(list.map((a) => a.address));
    let changed = false;
    for (const store of [this.attention, this.lastStatus]) {
      for (const address of Object.keys(store)) {
        if (!live.has(address)) { delete store[address]; changed = true; }
      }
    }
    for (const a of list) {
      const previous = this.lastStatus[a.address];
      if (a.status === "working") {
        if (this.attention[a.address]) { delete this.attention[a.address]; changed = true; }
      } else if (!this.attention[a.address]) {
        const finished = (a.status === "done" || a.status === "idle") && (previous === "working" || (previous === undefined && a.status === "done"));
        const stuck = a.status === "blocked" && previous !== "blocked";
        if (finished || stuck) { this.attention[a.address] = { reason: stuck ? "blocked" : "finished", since: now }; changed = true; }
      }
      if (previous !== a.status) { this.lastStatus[a.address] = a.status; changed = true; }
    }
    if (changed) this.saveAttention();
  }

  dismissAttention(address) {
    this.loadAttention();
    if (this.attention[address]) {
      delete this.attention[address];
      this.saveAttention();
    }
  }

  // Stamps agents whose state changed. Done and idle count as one: looking at a
  // finished agent turns done into idle, and looking isn't the agent doing anything.
  track(list, now) {
    let dirty = false;
    for (const a of list) {
      const s = a.status === "done" ? "idle" : a.status;
      if (this.changed[a.address]?.s === s) continue;
      this.changed[a.address] = { s, at: now };
      dirty = true;
    }
    if (!dirty) return;
    // Gone and old: the list alone is empty right after a start.
    const listed = new Set(list.map((a) => a.address));
    for (const [k, c] of Object.entries(this.changed)) if (!listed.has(k) && now - c.at > 30 * 86400000) delete this.changed[k];
    localStorage.setItem("changed", JSON.stringify(this.changed));
  }

  // Keep offline pins until their terminal returns, and keep each pending until
  // core echoes the label so a failed write doesn't erase the old pin.
  migratePins(all) {
    const listed = new Map(all.filter((t) => t.state === "live").map((t) => [t.address, t]));
    const pending = this.pendingPins.filter((address) => {
      const terminal = listed.get(address);
      if (!terminal) return true;
      if (terminal.labels?.["herdr.pinned"]) return false;
      if (!this.migratingPins.has(address)) {
        this.migratingPins.add(address);
        run("terminal.pin", { terminal: address, pinned: true });
      }
      return true;
    });
    if (pending.length === this.pendingPins.length) return;
    this.pendingPins = pending;
    if (pending.length) localStorage.setItem("pins", JSON.stringify(pending));
    else localStorage.removeItem("pins");
  }

  since(a) {
    return this.changed[a.address]?.at ?? 0;
  }

  rank(a) {
    return RANK[a.status] ?? 0;
  }

  sortMenu(t) {
    const on = sortOf().id;
    return v_flex()
      .w_full()
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).child("Sort agents"))
      .children(SORTS.map((s) => h_flex()
        .id(`sort-${s.id}`)
        .h(31)
        .px(8)
        .gap(9)
        .rounded(7)
        .items_center()
        .text_color(t.foreground)
        .hover((el) => el.bg(t.hover))
        .on_click(() => {
          setShared("agents.sort", s.id);
          closeOverlay(props().overlay);
        })
        .child(svg(`mods/workspace-chrome/${s.icon}.svg`).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().child(s.label))
        .when(s.id === on, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(14).flex_none().text_color(t.foreground)))));
  }

  peek(addr) {
    run("terminal.peek", { terminal: addr });
  }

  // Live sub-agents of `addr`, depth first, each with the tree lines in front of it.
  tree(all, addr, lead = []) {
    const kids = all.filter((k) => k.parent === addr && k.state === "live");
    return kids.flatMap((k, i) => {
      const last = i === kids.length - 1;
      return [
        { t: k, lines: [...lead, last ? "└" : "├"] },
        ...this.tree(all, k.address, [...lead, last ? "" : "│"]),
      ];
    });
  }

  // A kept sub-agent in its own tab (such as one from extras/claude's delegate script) goes by its tab's
  // name, then the agent's own title, before the core's terminal name.
  subName(k) {
    const agent = this.everyByAddress?.get(k.address);
    const tab = agent ? this.tabNames?.get(agent.tab) : null;
    if (tab?.named && tab.name && !/^\d+$/.test(tab.name)) return tab.name;
    const live = clean(agent?.title);
    if (live && live !== agent?.program?.name) return live;
    return k.name || k.template || k.program?.name || k.address;
  }

  subRow(t, s, shown, compact) {
    const k = s.t;
    const st = kidStatus(k, this.listed);
    const pic = icon(k.program, 14, t.foreground);
    const on = k.address === shown;
    return h_flex()
      .id(`sub-${k.address}`)
      .pl(39)
      .pr(8)
      .rounded(8)
      .h(26)
      .flex_none()
      .gap(0)
      .items_center()
      .text_size(12.5)
      .when(on, (el) => el.bg(t.raised))
      .hover((s) => s.bg(t.hover))
      .on_click(() => (this.listed.has(k.address) ? run("pane.focus", { terminal: k.address }) : this.peek(k.address)))
      .children(s.lines.map(l => div().self_start().mt(-4).w(9).h(17).mr(4).flex_none()
        .when(Boolean(l), el => el.border_l(1.5).border_color(t.input))
        .when(l === "└" || l === "├", el => el.border_b(1.5).rounded_bl(6))))
      .when(Boolean(pic), el => el.child(div().mr(8).child(pic)))
      .child(div().flex_1().truncate().text_color(on ? t.foreground : t.muted).child(this.subName(k)))
      .child(this.status(t, { status: st }, compact));
  }

  // Compact: a ! for blocked where a header already says "Needs you".
  status(t, a, compact = false) {
    const color = t[a.status] ?? t.dim;
    if (a.status === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).mx(1).flex_none().text_color(t.working).spin(900);
    if (a.status === "blocked" && compact) return div().size(14).flex_none().rounded(4).bg(t.blocked + "26").text_size(10.5).font_bold().text_color(t.blocked).flex().items_center().justify_center().child("!");
    if (a.status === "blocked") return div().flex_none().px(6).h(18).rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).flex().items_center().child("Needs you");
    // Idle: a ring; done: a dot.
    if (a.status === "idle") return div().size(7).mx(3).flex_none().rounded(4).border(1.5).border_color(t.idle ?? t.dim);
    return div().size(7).mx(3).flex_none().rounded(4).bg(a.status === "done" ? color : t.dim + "00");
  }

  render(cx) {
    const t = theme();
    if (props()?.sortMenu) return this.sortMenu(t);
    if (props()?.spaceMenu) return this.spaceMenu(t);
    const collapsed = narrow();
    const sort = sortOf();
    // Sprites and the attention queue follow every agent in every space, so a footballer stays the same one when
    // you switch space, and an agent waiting on you in another space isn't forgotten. Only the list is filtered.
    const every = agents();
    this.assignGlyphs(every.map((a) => a.address));
    this.observeAttention(every);
    const space = this.currentSpace();
    // The to-do list starts agents too: tell it this space's default kind. Only on a real change, since setting
    // shared state redraws every panel.
    const argv = this.kindFor(space).argv;
    if (JSON.stringify(argv) !== this.sharedArgv) { this.sharedArgv = JSON.stringify(argv); setShared("woa.defaultArgv", argv); }
    // Queued agents keep showing as done (waving, in the Done section) even after Herdr says idle.
    const everyShown = every.map((a) => (this.attention[a.address] && a.status === "idle" ? { ...a, status: "done" } : a));
    let list = this.forSpace(everyShown, space);
    this.listed = new Map(list.map((a) => [a.address, a.status]));
    const all = terminals();
    this.migratePins(all);
    const shown = focused()?.agent;
    const now = Date.now();
    this.track(list, now);
    // A kept sub-agent (one with a pane) is in agents() too: where a tree shows
    // it, it gets no row of its own, unless it's pinned.
    const nested = new Set(collapsed ? [] : list.flatMap((a) => this.tree(all, a.address).map((s) => s.t.address)));
    // Kept sub-agents still need labels: they're drawn as full rows under their parent.
    const withNested = list;
    const keptRows = new Map(withNested.map((a) => [a.address, a]));
    // Sub-agents that have been drawn as full rows; forgotten once their terminal is gone.
    this.keptSeen ??= new Set();
    const liveTerminals = new Set(all.map((terminal) => terminal.address));
    for (const address of this.keptSeen) if (!liveTerminals.has(address)) this.keptSeen.delete(address);
    list = list.filter((a) => a.pinned || !nested.has(a.address));
    // Linked agents: an agent spun out of another (data/woa-agent-links.json) is nested under its
    // top-most parent that is in this list, unless it's pinned or the sidebar is the narrow rail. Grandchildren
    // sit flat under the top parent. A cycle in the file just leaves its members as top-level rows.
    const labelled = list;
    const present = new Map(list.map((a) => [a.address, a]));
    const rootOf = (address) => {
      const seen = new Set([address]);
      let current = address;
      for (;;) {
        const parent = this.links?.[current];
        if (!parent || !present.has(parent) || present.get(current)?.pinned) return current;
        if (seen.has(parent)) return address;
        seen.add(parent);
        current = parent;
      }
    };
    const roots = new Map(list.map((a) => [a.address, collapsed ? a.address : rootOf(a.address)]));
    const family = (address) => labelled.filter((k) => k.address !== address && roots.get(k.address) === address).sort((x, y) => x.seq - y.seq);
    list = list.filter((a) => roots.get(a.address) === a.address);
    const tabCounts = new Map();
    for (const a of withNested) tabCounts.set(a.tab, (tabCounts.get(a.tab) ?? 0) + 1);
    const byPriority = sort.id === "priority";
    // A helper's done is its own row's news: it doesn't pull a working parent out of Working.
    const kidRank = (k) => { const s = kidStatus(k, this.listed); return RANK[s === "done" ? "idle" : s] ?? 0; };
    // A linked agent's news does pull its parent up: that is how a hidden child gets noticed.
    const urgency = new Map(list.map((a) => [a.address, Math.max(this.rank(a), ...this.tree(all, a.address).map((s) => kidRank(s.t)), ...family(a.address).map((k) => this.rank(k)))]));
    const rankOf = (a) => urgency.get(a.address);
    if (byPriority) list = [...list].sort((x, y) => rankOf(y) - rankOf(x) || this.since(y) - this.since(x) || y.seq - x.seq);
    const pinned = list.filter((a) => a.pinned);
    const rest = list.filter((a) => !a.pinned);
    list = [...pinned, ...rest];
    setAgentOrder(list.flatMap((a) => [a, ...family(a.address)]).map((a) => a.address));

    const withKids = (a, i) => {
      const subs = collapsed ? [] : this.tree(all, a.address);
      const linked = family(a.address);
      const r = row(a, i, subs, linked);
      if (this.folded.has(a.address)) return [r];
      // A sub-agent with its own pane (one started in its own tab, or one you kept) is drawn exactly
      // like a main agent, footballer and all, just indented with a connector. Others keep the small sub-row.
      const count = subs.length + linked.length;
      return [
        r,
        ...subs.flatMap((s, n) => {
          const kept = keptRows.get(s.t.address);
          if (kept) { this.keptSeen.add(s.t.address); return [row(kept, i, [], [], { last: n === count - 1, team: a.address })]; }
          // One that had a full row and is now closing drops out of agents() a moment before its terminal goes:
          // hide it then, instead of flashing the small sub-row with the plain Claude icon.
          if (this.keptSeen.has(s.t.address)) return [];
          return [this.subRow(t, s, shown, byPriority)];
        }),
        ...linked.map((k, n) => row(k, i, [], [], { last: subs.length + n === count - 1, team: a.address })),
      ];
    };

    // The fold chevron; folded, the count too, colored by the most urgent one.
    const fold = (a, subs, linked) => {
      const sts = [...subs.map((s) => kidStatus(s.t, this.listed)), ...linked.map((k) => k.status)];
      const top = sts.reduce((m, s) => ((RANK[s] ?? 0) > (RANK[m] ?? 0) ? s : m), null);
      const open = !this.folded.has(a.address);
      return div()
        .id(`fold-${a.address}`)
        .h(18)
        .px(3)
        .gap(3)
        .flex()
        .items_center()
        .rounded(4)
        .text_size(11)
        .text_color(open ? t.dim : (t[top] ?? t.dim))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          open ? this.folded.add(a.address) : this.folded.delete(a.address);
          cx.notify();
        })
        .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11).flex_none())
        .when(!open, (el) => el.child(String(sts.length)));
    };

    // A row reads "space \u00b7 detail": the detail is a tab someone named or the
    // agent's own title, never an automatic tab number unless two rows would
    // otherwise read the same.
    // Read the pane snapshot once: every host read copies the whole list into JS.
    const leads = leadPanes(panes());
    const tabs = new Map(spaces().flatMap(s => s.tabs).map(tab => [tab.id, tab]));
    this.tabNames = tabs;
    this.everyByAddress = new Map(every.map((a) => [a.address, a]));
    const labels = new Map(withNested.map(a => {
      const tab = tabs.get(a.tab);
      const many = tabCounts.get(a.tab) > 1;
      return [a.address, tab ? title(many ? { ...tab, named: false } : tab, many ? a : leads.get(a.tab)) : (a.title || a.program?.name || "")];
    }));
    const label = (a) => labels.get(a.address);
    const detail = new Map(withNested.map(a => [a.address, /^\d+$/.test(label(a)) ? null : label(a)]));
    const seen = {};
    for (const a of withNested) { const k = `${a.space_name}\u0000${detail.get(a.address) ?? ""}`; seen[k] = (seen[k] ?? 0) + 1; }
    for (const a of withNested) {
      if (detail.get(a.address) == null && seen[`${a.space_name}\u0000`] > 1) detail.set(a.address, label(a));
    }

    // `linked`: agents spun out of this one, listed under it. `link`: this row is one of them ({ last }).
    const row = (a, i, subs = [], linked = [], link = null) => {
      // A sub-agent is its own player in its parent's kit: same team.
      const glyph = this.teamSprite(this.glyphs?.[a.address], link?.team ? this.glyphs?.[link.team] : null);
      // Two poses stacked and swapped natively (no timer, no re-render). Swinging the opacity well
      // past 0 and 1 (it clamps) leaves each pose fully on or off for nearly the whole cycle, so the
      // swap is over in a few milliseconds: a hard switch, no ghosting. `hop` adds a one-pixel bounce
      // per step (twice per cycle).
      const flip = (suffix, from, to, period, hop) => {
        const element = image(`mods/woa-agents/pixels/${glyph}${suffix}.svg`)
          .id(`anim-${suffix}-${a.address}`)
          .absolute().top(0).left(0).w(26).h(26)
          .loop("opacity", { from, to, period });
        return hop ? element.loop("top", { from: 0, to: -1, period: period / 2 }) : element;
      };
      const animation = (first, second, period, hop) => div().id(`anim-${a.address}`).relative().w(26).h(26).flex_none()
        .child(flip(first, 5, -4, period, hop))
        .child(flip(second, -4, 5, period, hop));
      // Working agents run. Blocked and done agents wave, as in "over here, I need you".
      const waiting = a.status === "blocked" || a.status === "done";
      const pic = glyph && a.status === "working"
        ? animation("a", "b", 440, true)
        : glyph && waiting
          ? animation("w1", "w2", 700, false)
          : glyph
            ? image(`mods/woa-agents/pixels/${glyph}.svg`).w(26).h(26).flex_none()
            : icon(a.program, 16, t.foreground);
      const more = detail.get(a.address);
      // An agent on another machine (`vps/t7`) says which.
      const machine = a.address.includes("/") ? a.address.split("/")[0] : null;
      if (collapsed) {
        return h_flex()
          .id(`ag-${a.address}`)
          .h(26)
          .mx(6)
          .px(2)
          .rounded(6)
          .flex_none()
          .items_center()
          .gap(4)
          .when(a.focused, (el) => el.bg(t.selected))
          .hover((s) => s.bg(t.hover))
          .on_click(() => run("pane.focus", { pane: a.pane }))
          .child(div().flex_1().min_w(0).whitespace_nowrap().text_right().text_color(a.focused ? t.foreground : t.muted).child(String(i + 1)))
          .child(h_flex().w(14).flex_none().items_center().justify_center().child(this.status(t, a, true)));
      }
      const isPinned = a.pinned;
      const pin = div()
        .id(`pin-${a.address}`)
        .flex_none()
        .p(2)
        .rounded(4)
        .text_color(t.dim)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(isPinned ? "Unpin" : "Pin to the top")
        .on_click((_e, cx) => {
          cx.stop_propagation();
          run("terminal.pin", { terminal: a.address, pinned: !isPinned });
          // The row moves away from under the pointer, and no hover-out comes.
          this.hovered = null;
          cx.notify();
        })
        .child(svg(`mods/workspace-chrome/${isPinned ? "pin-off" : "pin"}.svg`).size(13));
      const handled = div()
        .id(`handled-${a.address}`)
        .flex_none()
        .p(2)
        .rounded(4)
        .text_color(t.dim)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("Mark handled")
        .on_click((_e, cx) => {
          cx.stop_propagation();
          this.dismissAttention(a.address);
          this.hovered = null;
          cx.notify();
        })
        .child(svg("mods/workspace-chrome/check.svg").size(13));
      // Close this agent and its tab. Two clicks (the first arms it, the second closes), and
      // moving the pointer off the row disarms it, so a stray click can't kill a working agent.
      const tabCount = spaces().find((s) => s.id === a.space)?.tabs.length ?? 1;
      const armed = this.confirmClose === a.address;
      const closeButton = (armed
        ? div().px(5).h(20).flex().items_center().border(1).border_color("#ff4040").bg("#f00000").text_size(11).text_color("#ffffff").child("Sure?")
        : div().p(2).text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)).child(svg("mods/workspace-chrome/x.svg").size(13)))
        .id(`close-${a.address}`)
        .flex_none()
        .rounded(4)
        .cursor_pointer()
        .tooltip(armed ? "Click again to close this agent and its tab" : "Close this agent and its tab")
        .on_click((_e, cx) => {
          cx.stop_propagation();
          if (this.confirmClose !== a.address) { this.confirmClose = a.address; cx.notify(); return; }
          this.confirmClose = null;
          this.hovered = null;
          // The last tab in a space closes the space too, so in that case let Herdr ask first.
          run("tab.close", tabCount > 1 ? { id: a.tab, confirmed: true } : { id: a.tab });
          cx.notify();
        });
      // Under a space header the space goes without saying; an automatic tab number says nothing.
      // never prefix the row with its space name, even in priority or pinned.
      const full = false;
      const name = full ? a.space_name || label(a) : more ?? (/^\d+$/.test(label(a)) ? a.program?.name || label(a) : label(a));
      // Classic football game menu look: each agent is a bordered navy button, white capitals.
      const hasKids = subs.length + linked.length > 0;
      const unlink = div()
        .id(`unlink-${a.address}`)
        .flex_none()
        .px(4)
        .rounded(4)
        .text_size(10.5)
        .text_color(t.dim)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("Unlink from the agent it was spun out of")
        .on_click((_e, cx) => {
          cx.stop_propagation();
          this.unlinkAgent(cx, a.address);
          this.hovered = null;
        })
        .child("unlink");
      const body = h_flex()
        .id(`ag-${a.address}`)
        .px(8)
        .h(34)
        .mb(3)
        .flex_none()
        .items_center()
        .gap(9)
        .border(1)
        .border_color(a.focused ? "#ffffff" : "#6a6a9a")
        .bg(a.focused ? t.raised : t.surface)
        .text_size(13)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_hover((on, cx) => {
          if (on) this.hovered = a.address;
          else if (this.hovered === a.address) { this.hovered = null; if (this.confirmClose === a.address) this.confirmClose = null; }
          cx.notify();
        })
        .on_click(() => run("pane.focus", { pane: a.pane }))
        .when(Boolean(pic), el => el.child(div().id(`agent-fold-${a.address}`)
          .when(hasKids, el => el.on_click((_e, cx) => {
            cx.stop_propagation();
            this.folded.has(a.address) ? this.folded.delete(a.address) : this.folded.add(a.address);
            cx.notify();
          })).child(pic)))
        .child(h_flex().flex_1().min_w(0).gap(5).items_center()
          .child(div().id(`ag-name-${a.address}`).min_w(0).flex_1().truncate().text_color(t.foreground).tooltip(String(name)).child(String(name)))
          .when(full && Boolean(more), el => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`\u00b7 ${more}`))))
        .when(Boolean(machine), el => el.child(div().text_size(10).text_color(t.dim).child(machine)))
        // Hover buttons go left of the fold chevron, so the chevron stays put at the right edge.
        .when(this.hovered === a.address && Boolean(this.attention?.[a.address]), el => el.child(handled))
        .when(this.hovered === a.address && Boolean(link), el => el.child(unlink))
        .when(this.hovered === a.address, el => el.child(pin))
        .when(this.hovered === a.address, el => el.child(closeButton))
        .when(hasKids, el => el.child(fold(a, subs, linked)));
      if (!link) return body;
      // A linked agent hangs off its parent: a line down the left edge, with a tick at each row and a curve at the last.
      const line = "#6080ff";
      const connector = div()
        .w(16)
        .h(link.last ? 17 : 37)
        .ml(6)
        .flex_none()
        .border_l(1.5)
        .border_color(line)
        .when(link.last, (el) => el.border_b(1.5).rounded_bl(6))
        .when(!link.last, (el) => el.child(div().mt(17).w(12).border_t(1.5).border_color(line)));
      return h_flex().w_full().flex_none().items_start().child(connector).child(body.flex_1().min_w(0));
    };

    // Groups in list order: spaces (grouped) or priority sections. Agents of a
    // space are next to each other in agents(), so neighbours make a group.
    const groups = pinned.length ? [{ id: "pinned", label: "Pinned", status: null, members: pinned }] : [];
    for (const a of rest) {
      const r = rankOf(a) || RANK.idle;
      // Blocked (4) and done (3) agents share one "Needs you" section, since both are
      // waiting on you. The list is sorted by rank, so blocked ones come first and set its colour.
      const bucket = r >= 3 ? 4 : r;
      const id = byPriority ? `sec-${bucket}` : `sp-${a.space}`;
      if (groups.at(-1)?.id === id) groups.at(-1).members.push(a);
      else groups.push({ id, label: byPriority ? SECTION[bucket] : a.space_name || "", status: byPriority ? SECTION_STATUS[r] : null, members: [a] });
    }

    // A group's header; it folds the group. Folded, it says how many and the most urgent state.
    const header = (g) => {
      const open = !this.folded.has(g.id);
      const top = g.members.reduce((m, a) => ((RANK[a.status] ?? 0) > (RANK[m] ?? 0) ? a.status : m), null);
      // Classic football game menu look: each section is a coloured bar with white capitals.
      const [fill, edge] = SECTION_BAR[g.id] ?? ["#000064", "#a1a1ae"];
      return h_flex()
        .id(g.id)
        .mt(8)
        .mb(5)
        .px(10)
        .h(28)
        .flex_none()
        .gap(8)
        .items_center()
        .text_size(12)
        .border(1)
        .border_color(edge)
        .bg(fill)
        .cursor_pointer()
        .on_click((_e, cx) => {
          open ? this.folded.add(g.id) : this.folded.delete(g.id);
          cx.notify();
        })
        .child(div().truncate().text_color("#ffffff").child(String(g.label)))
        .when(byPriority || !open, (el) => el.child(div().text_color("#afafba").child(String(g.members.length))))
        .child(div().flex_1())
        .when(!open, (el) => el
          .when(!byPriority && top && top !== "idle", (el) => el.child(this.status(t, { status: top }, true)))
          .child(svg("mods/workspace-chrome/chevron-right.svg").size(11).flex_none().text_color(t.dim)));
    };
    const rows = collapsed
      ? list.flatMap(withKids)
      : groups.flatMap((g) => [header(g), ...(this.folded.has(g.id) ? [] : g.members.flatMap(withKids))]);

    return v_flex()
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .border_t(1)
      .border_color(t.border)
      .text_size(13)
      .when(!collapsed, (el) => el.child(this.spaceRow(t, every, space)))
      // One click starts the selected space's default kind of agent in a new tab of that space
      // (the same as the new-agent key).
      .when(!collapsed, (el) =>
        el.child(
          h_flex().mx(8).mb(4).gap(6).flex_none()
            .child(
              h_flex()
                .id("ag-new")
                .flex_1()
                .h(30)
                .items_center()
                .justify_center()
                .border(1)
                .border_color("#a1a1ae")
                .bg("#2f7a00")
                .hover((s) => s.bg("#45a200"))
                .cursor_pointer()
                .text_size(13)
                .text_color("#ffffff")
                .tooltip(`Start a new ${this.kindFor(space).label} agent in ${space?.name ?? "this space"} (cmd-shift-c)`)
                .on_click(() => this.newAgent())
                .child(`+ New ${this.kindFor(space).label} agent`),
            )
            // Search every past session by name, person or topic, and resume one.
            .child(
              h_flex()
                .id("ag-find")
                .flex_none()
                .w(72)
                .h(30)
                .items_center()
                .justify_center()
                .border(1)
                .border_color("#a1a1ae")
                .bg("#000064")
                .hover((s) => s.bg("#0000a0"))
                .cursor_pointer()
                .text_size(13)
                .text_color("#ffffff")
                .tooltip("Find an old session by name, person or topic, and resume it")
                .on_click(() => this.openFinder())
                .child("Find"),
            ),
        ),
      )
      .when(list.length === 0 && !collapsed, (el) =>
        el.child(div().px(12).text_size(12).text_color(t.dim).child("No agent status yet. Agents show up here when they report their status. Older versions and agents inside tmux may not.")),
      )
      .child(v_flex().id("ag-list").flex_1().min_h(0).px(collapsed ? 0 : 8).overflow_y_scrollbar().mode("always").children(rows))
      .when(collapsed, (el) =>
        el.child(
          h_flex()
            .h(28)
            .items_center()
            .justify_center()
            .child(
              div()
                .id("collapse")
                .text_size(13)
                .text_color(t.dim)
                .hover((s) => s.text_color(t.foreground))
                .on_click(toggleSidebar)
                .child("»"),
            ),
        ),
      );
  }
}
