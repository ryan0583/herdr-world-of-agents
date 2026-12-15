// Session finder: search every Claude Code session by its name or by what you typed in it, and resume it in a new
// tab (or jump to it if it's already open). Opened from the "Find" button in the agents list.
//
// The data comes from ~/.cache/woa-sessions/index.json, which scripts/session_index.py brings up to date each
// time the finder opens. It holds each session's name, folder, last-active time and the prompts you typed, nothing
// Claude said.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { exec, run, agents, props, closeOverlay, theme, home, appHome, readTextFile } from "herdr";

const MAX_RESULTS = 150;
const BORDER = "#a1a1ae";
const ROW_BORDER = "#6a6a9a";

// "3 days ago", from a Unix time in seconds.
function ago(seconds) {
  const elapsed = Math.max(0, Date.now() / 1000 - seconds);
  if (elapsed < 90) return "just now";
  if (elapsed < 3600) return `${Math.round(elapsed / 60)}m ago`;
  if (elapsed < 86400) return `${Math.round(elapsed / 3600)}h ago`;
  if (elapsed < 14 * 86400) return `${Math.round(elapsed / 86400)}d ago`;
  return `${Math.round(elapsed / (7 * 86400))}w ago`;
}

const lastPart = (path) => String(path ?? "").split("/").filter(Boolean).pop() ?? "";
// An agent's terminal title starts with a status glyph for some programs, so compare without leading symbols.
const plain = (text) => String(text ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim().toLowerCase();

export default class SessionFinder extends View {
  init(_props, cx) {
    this.sessions = null;
    this.query = "";
    this.selected = 0;
    this.error = null;
    // Opened from a space, the finder only lists sessions started inside that space's folder, until you ask for all.
    const given = props() ?? {};
    this.spaceName = given.spaceName ?? null;
    this.spaceFolder = given.folder ? String(given.folder).replace(/\/+$/, "") : null;
    this.spaceId = given.spaceId ?? null;
    this.everywhere = !this.spaceFolder;
    this.inputFocused = true;
    this.scroll = ScrollHandle.new();
    this.input = InputState.new({ placeholder: "Search by name, person or topic..." });
    this.input.on("change", (_event, cx) => {
      this.query = this.input.value();
      this.selected = 0;
      // A new search starts from the top of the list.
      try { this.scroll.scroll_to_item(0); } catch { /* nothing drawn yet */ }
      cx.notify();
    });
    this.input.on("submit", (_event, cx) => this.open(this.results()[this.selected]));
    this.input.on("focus", (_event, cx) => { this.inputFocused = true; cx.notify(); });
    this.input.on("blur", (_event, cx) => { this.inputFocused = false; cx.notify(); });
    this.input.focus();
    cx.timer.after(400, () => this.input.focus());
    this.handle = cx.focus_handle();
    this.load(cx);
  }

  // Brings the index up to date (quick: it only reads what was added since last time), then reads it.
  load(cx) {
    cx.spawn(async (cx) => {
      try {
        const index = `${home()}/.cache/woa-sessions/index.json`;
        await exec("python3", [`${appHome()}/mods/woa-sessions/scripts/session_index.py`, index], { timeout: 120000 }).catch(() => null);
        const text = await readTextFile(index);
        if (text === null) throw new Error("no Claude Code sessions found");
        this.sessions = JSON.parse(text).sessions.map((session) => ({
          ...session,
          searchable: `${session.name} ${lastPart(session.cwd)} ${session.prompts.join(" ")}`.toLowerCase(),
        }));
      } catch (error) {
        this.error = String(error?.message ?? error);
      }
      // The list opens at the top, on the newest session. The request is made from render, once the rows
      // exist (a request made before they're drawn finds nothing to scroll to).
      this.resetScroll = true;
      cx.notify();
    });
  }

  scoped() {
    return Boolean(this.spaceFolder) && !this.everywhere;
  }

  // A session belongs to the space if it was started in the space's folder or anywhere below it.
  inSpace(session) {
    if (!this.scoped()) return true;
    if (session.cwd) return session.cwd === this.spaceFolder || session.cwd.startsWith(`${this.spaceFolder}/`);
    // A few sessions never recorded their folder. Claude names each project folder after the path (slashes and
    // dots become dashes), so compare that instead.
    const encoded = this.spaceFolder.replace(/[/.]/g, "-");
    return session.project === encoded || String(session.project ?? "").startsWith(`${encoded}-`);
  }

  tokens() {
    return this.query.toLowerCase().split(/\s+/).filter(Boolean);
  }

  // Every word must appear somewhere; a word in the name counts for more than one in a prompt. Newest first.
  results() {
    const tokens = this.tokens();
    const scored = [];
    for (const session of this.sessions ?? []) {
      if (!this.inSpace(session)) continue;
      let score = 0;
      const name = session.name.toLowerCase();
      for (const token of tokens) {
        if (name.includes(token)) score += 10;
        else if (session.searchable.includes(token)) score += 3;
        else { score = -1; break; }
      }
      if (score >= 0) scored.push({ session, score });
    }
    scored.sort((first, second) => second.score - first.score || second.session.lastActive - first.session.lastActive);
    return scored.map((entry) => entry.session);
  }

  // A live agent already showing this session (its title or tab is the session's name).
  liveAgent(session) {
    const name = session.name.toLowerCase();
    return agents().find((agent) => plain(agent.title) === name || plain(agent.tab_name) === name) ?? null;
  }

  open(session) {
    if (!session) return;
    const live = this.liveAgent(session);
    if (live) run("pane.focus", { pane: live.pane });
    else run("tab.new", { name: session.name.slice(0, 40), ...(this.spaceId ? { space: this.spaceId } : {}), ...(session.cwd ? { folder: session.cwd } : {}), argv: ["claude", "--resume", session.id] });
    closeOverlay(props().overlay);
  }

  // A line of what you typed that matches the search (or your first prompt when nothing is searched).
  snippet(session) {
    const tokens = this.tokens();
    const hit = tokens.length ? session.prompts.find((prompt) => tokens.every((token) => prompt.toLowerCase().includes(token)) || prompt.toLowerCase().includes(tokens[0])) : null;
    const text = hit ?? session.prompts[0] ?? "";
    if (!hit || !tokens.length) return text.slice(0, 120);
    const at = Math.max(0, text.toLowerCase().indexOf(tokens[0]) - 40);
    return `${at > 0 ? "..." : ""}${text.slice(at, at + 120)}`;
  }

  key(event, cx) {
    if (event.key === "escape") { closeOverlay(props().overlay); cx.stop_propagation(); return; }
    const count = Math.min(MAX_RESULTS, this.results().length);
    // Moving the selection also scrolls it into view.
    const move = (next) => { this.selected = next; this.scroll.scroll_to_item(next); cx.notify(); };
    if (event.key === "down" && count) move((this.selected + 1) % count);
    if (event.key === "up" && count) move((this.selected - 1 + count) % count);
  }

  row(session, index, t) {
    const selected = index === this.selected;
    const live = this.liveAgent(session);
    return v_flex()
      .id(`session-${session.id}`)
      .flex_none()
      .px(10)
      .py(6)
      .gap(2)
      .border(1)
      .border_color(selected ? "#ffffff" : ROW_BORDER)
      .bg(selected ? t.raised : t.surface)
      .cursor_pointer()
      .hover((style) => style.bg(t.hover))
      .on_click(() => this.open(session))
      .child(
        h_flex().gap(8).items_center()
          .child(div().flex_1().min_w(0).truncate().text_size(14).text_color(t.foreground).child(session.name))
          .when(Boolean(live), (element) => element.child(
            h_flex().flex_none().px(6).h(18).items_center().border(1).border_color(BORDER).bg("#2f7a00").text_size(11).text_color("#ffffff").child("Open"),
          ))
          .child(div().flex_none().text_size(12).text_color(t.dim).child(ago(session.lastActive))),
      )
      .child(
        h_flex().gap(8)
          .child(div().flex_none().text_size(12).text_color("#ffb070").child(lastPart(session.cwd) || "?"))
          .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(this.snippet(session))),
      );
  }

  render(_cx) {
    const t = theme();
    if (this.resetScroll && this.sessions) {
      this.resetScroll = false;
      this.scroll.scroll_to_item(0);
    }
    const results = this.sessions ? this.results() : [];
    const shown = results.slice(0, MAX_RESULTS);
    let body;
    if (this.error) body = [div().px(12).py(8).text_size(13).text_color("#ff7a0e").child(`Couldn't read the session index: ${this.error}`)];
    else if (!this.sessions) body = [div().px(12).py(8).text_size(13).text_color(t.dim).child("Indexing your sessions...")];
    else if (shown.length === 0) {
      const none = this.scoped() && !this.tokens().length
        ? `No Claude sessions have been started in ${this.spaceName}'s folder yet. (OpenCode keeps its sessions elsewhere, so they aren't listed.) Click the green button to look in every space.`
        : this.scoped() ? `No sessions in ${this.spaceName} match that. Click the green button to search every space.` : "No sessions match that.";
      body = [div().px(12).py(8).text_size(13).text_color(t.dim).child(none)];
    }
    else body = shown.map((session, index) => this.row(session, index, t));
    const summary = !this.sessions ? "" : results.length > MAX_RESULTS
      ? `Showing the first ${MAX_RESULTS} of ${results.length}. Type more to narrow it down`
      : `${results.length} session${results.length === 1 ? "" : "s"}${this.scoped() ? ` in ${this.spaceName}` : ""}`;
    // A switch between this space's sessions and everyone's (only when opened from a space).
    const scope = this.spaceFolder
      ? h_flex()
        .id("session-scope")
        .flex_none()
        .px(8)
        .h(22)
        .items_center()
        .border(1)
        .border_color(BORDER)
        .bg(this.everywhere ? "#000064" : "#2f7a00")
        .text_size(12)
        .text_color("#ffffff")
        .cursor_pointer()
        .tooltip(this.everywhere ? `Only ${this.spaceName}'s sessions` : "Include sessions from every space")
        .on_click((_event, cx) => {
          this.everywhere = !this.everywhere;
          this.selected = 0;
          this.resetScroll = true;
          cx.notify();
        })
        .child(this.everywhere ? "All spaces" : `${this.spaceName} only`)
      : null;    return v_flex()
      .id("woa-sessions")
      .track_focus(this.handle)
      .on_key_down((event, cx) => this.key(event, cx))
      .w_full()
      .h_full()
      .p(14)
      .gap(8)
      .bg(t.popover)
      .text_color(t.foreground)
      .child(
        h_flex().h(28).px(10).items_center().gap(8).flex_none().border(1).border_color(BORDER).bg("#0000c8")
          .child(div().flex_1().text_size(13).text_color("#ffffff").child("Find a session"))
          .child(div().text_size(11).text_color("#afafba").child("Enter to open · Esc to close")),
      )
      .child(
        h_flex().flex_none().child(
          Input.new(this.input).w_full().h(34).px(10).border_1()
            .border_color(this.inputFocused ? "#ffffff" : ROW_BORDER).bg(t.surface).text_size(13).text_color(t.foreground),
        ),
      )
      .child(
        h_flex().flex_none().items_center().gap(8)
          .child(div().flex_1().text_size(12).text_color(t.dim).child(summary))
          .when(Boolean(scope), (element) => element.child(scope)),
      )
      .child(v_flex().id("session-list").flex_1().min_h(0).gap(4).overflow_y_scrollbar().track_scroll(this.scroll).children(body));
  }
}
