// To-do list, with an agent linked to each item if you like: start one on an item, or link one that's running.
// Ticking off, deleting or clearing an item closes its linked agent's tab.
//
// Kept in data/woa-todos.json so an agent can read and write the same file:
//   { "lists": [ { "name": "...", "items": [ { "id", "text", "url"?, "agent"?, "done", "created" } ] } ] }
// ("agent" is the terminal address of the agent linked to the item, such as "t1m".)
// Every change re-reads the file, applies the change and writes it back only if nobody else changed it
// in between, so edits from an agent and from this panel don't overwrite each other.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { exec, run, agents, spaces, shared, openOverlay, closeOverlay, props, theme, window, appHome, readTextFile, writeTextFile, nextCommand } from "herdr";

const POLL_MILLISECONDS = 2000;
const START_TIMEOUT_MILLISECONDS = 60000;
const URL_PATTERN = /https?:\/\/[^\s>|]+/;
const BORDER = "#a1a1ae";
const ROW_BORDER = "#6a6a9a";

// The agent picker's popup: tall enough for every row (34px each) plus its heading and Unlink, up to a limit. Past the
// limit the agent rows scroll, in a list whose own height is the popup's minus PICKER_CHROME (padding, heading, Unlink).
const PICKER_MAX_HEIGHT = 520;
const PICKER_CHROME = 100;
const PICKER_ROW_GAP = 4;
const PICKER_ROW_STEP = 30 + PICKER_ROW_GAP;
const pickerHeight = (rows) => Math.min(PICKER_MAX_HEIGHT, PICKER_CHROME + Math.max(rows, 1) * PICKER_ROW_STEP);

function parse(text) {
  if (text === null) return { lists: [{ name: "TO DO", items: [] }] };
  const data = JSON.parse(text);
  if (!data || !Array.isArray(data.lists) || data.lists.length === 0) throw new Error("todos.json has no lists");
  for (const list of data.lists) {
    if (!Array.isArray(list.items)) list.items = [];
  }
  return data;
}

function findItem(data, id) {
  for (const list of data.lists) {
    const index = list.items.findIndex((item) => item.id === id);
    if (index >= 0) return { list, index, item: list.items[index] };
  }
  return null;
}

export default class TodoList extends View {
  init(_props, cx) {
    this.path = `${appHome()}/data/woa-todos.json`;
    this.data = null;
    this.raw = undefined;
    this.error = null;
    this.queue = Promise.resolve();
    // The same mod also draws the little agent picker, opened from an item's link button.
    if (props()?.pick) {
      this.pickItem = props().pick;
      this.pickScroll = 0;
      this.reload(cx);
      return;
    }
    this.pendingStart = null;
    this.showDone = false;
    this.hovered = null;
    this.confirmDelete = null;
    this.confirmClear = false;
    this.inputFocused = false;
    // Editing an item's text in place: the id being edited, and the box it's edited in. Enter or clicking away saves.
    this.editing = null;
    this.editInput = InputState.new({});
    this.editInput.on("submit", (_event, cx) => this.commitEdit(cx));
    this.editInput.on("blur", (_event, cx) => this.commitEdit(cx));
    this.input = InputState.new({ placeholder: "Add a to-do (paste a link to attach it)" });
    this.input.on("submit", (_event, cx) => this.add(cx));
    this.input.on("focus", (_event, cx) => { this.inputFocused = true; cx.notify(); });
    this.input.on("blur", (_event, cx) => { this.inputFocused = false; cx.notify(); });
    cx.timer.every(POLL_MILLISECONDS, (cx) => {
      if (window()?.visible === false) return;
      this.resolvePending(cx);
      this.reload(cx);
    });
    this.reload(cx);
    // `herdr-app do todo-list.picker` opens the link picker for the first open item (to look at it without clicking).
    cx.spawn(async () => {
      for (;;) {
        const command = await nextCommand();
        const first = (this.data?.lists ?? []).flatMap((list) => list.items).find((candidate) => !candidate.done);
        if (command === "picker" && first) this.openPicker(first);
      }
    });
  }

  // Picks up changes made outside the panel (an agent editing the file, say).
  reload(cx) {
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(this.path);
        if (text !== this.raw) {
          this.data = parse(text);
          this.raw = text;
        }
        this.error = null;
      } catch (error) {
        this.error = String(error?.message ?? error);
      }
      cx.notify();
    });
  }

  // Changes run one at a time, each re-reading the file first, and write only if the file is unchanged.
  change(cx, apply, onDone) {
    const work = async () => {
      try {
        const text = await readTextFile(this.path);
        const data = parse(text);
        apply(data);
        const next = `${JSON.stringify(data, null, 2)}\n`;
        await writeTextFile(this.path, next, text);
        this.data = data;
        this.raw = next;
        this.error = null;
      } catch (error) {
        this.error = String(error?.message ?? error);
      }
    };
    this.queue = this.queue.then(work);
    cx.spawn(async (cx) => {
      await this.queue;
      if (onDone) onDone();
      cx.notify();
    });
  }

  // Starts a new agent on an item, with the item as its first message: the selected space's default kind, which
  // the agents panel shares (Claude without it). Herdr doesn't say which agent it made, so we remember who was
  // there already and link the first new one that reports in.
  start(item) {
    this.pendingStart = { id: item.id, before: new Set(agents().map((agent) => agent.address)), since: Date.now() };
    const brief = `Let's work on this one from my to-do list: ${item.text}${item.url ? `\n\nLink: ${item.url}` : ""}`;
    const argv = shared("woa.defaultArgv");
    run("tab.new", { name: String(item.text).slice(0, 100), argv: Array.isArray(argv) && argv.length ? argv : ["claude"], task: brief });
  }

  resolvePending(cx) {
    const pending = this.pendingStart;
    if (!pending) return;
    if (Date.now() - pending.since > START_TIMEOUT_MILLISECONDS) { this.pendingStart = null; return; }
    const created = agents().find((agent) => !pending.before.has(agent.address));
    if (!created) return;
    this.pendingStart = null;
    this.change(cx, (data) => {
      const found = findItem(data, pending.id);
      if (found) found.item.agent = created.address;
    });
  }

  agentLabel(agent) {
    const name = agent.tab_name ?? "";
    return !name || /^\d+$/.test(name) ? agent.title || name || agent.address : name;
  }

  openPicker(item) {
    const count = agents().length + (item.agent ? 1 : 0);
    openOverlay({ mod: "woa-todo", kind: "popup", width: 340, height: pickerHeight(count), props: { pick: item.id } });
  }

  // The picker: your running agents, and Unlink if the item already has one. Clicking links and closes.
  pickMenu() {
    const t = theme();
    const item = (this.data?.lists ?? []).flatMap((list) => list.items).find((candidate) => candidate.id === this.pickItem);
    const sprites = shared("woa.sprites") ?? {};
    const choices = agents();
    const close = () => closeOverlay(props().overlay);
    const choice = (id, label, sprite, current, action) => h_flex()
      .id(id)
      .h(30)
      .px(8)
      .gap(8)
      .items_center()
      .flex_none()
      .border(1)
      .border_color(current ? "#ffffff" : ROW_BORDER)
      .bg(current ? t.raised : t.surface)
      .text_size(13)
      .text_color(t.foreground)
      .cursor_pointer()
      .hover((style) => style.bg(t.hover))
      .on_click((_event, cx) => action(cx))
      .when(Boolean(sprite), (element) => element.child(image(`mods/woa-agents/pixels/${sprite}.svg`).w(22).h(22).flex_none()))
      .child(div().flex_1().min_w(0).truncate().child(label));
    const link = (address) => (cx) => this.change(cx, (data) => {
      const found = findItem(data, this.pickItem);
      if (found) found.item.agent = address;
    }, close);
    const unlink = (cx) => this.change(cx, (data) => {
      const found = findItem(data, this.pickItem);
      if (found) delete found.item.agent;
    }, close);
    // The heading and Unlink stay put; the agents between them scroll when there are more than fit. The built-in
    // scroll area wasn't getting the wheel inside this popup, so the wheel is handled here: it moves a pixel offset,
    // and the list shows the rows that fall in the window (a row at a time).
    const popupHeight = pickerHeight(choices.length + (item?.agent ? 1 : 0));
    const visibleRows = Math.max(1, Math.floor((popupHeight - PICKER_CHROME + PICKER_ROW_GAP) / PICKER_ROW_STEP));
    const maxScroll = Math.max(0, (choices.length - visibleRows) * PICKER_ROW_STEP);
    const first = Math.min(Math.floor((this.pickScroll ?? 0) / PICKER_ROW_STEP), Math.max(0, choices.length - visibleRows));
    const shown = choices.slice(first, first + visibleRows);
    return v_flex()
      .id("todo-picker")
      .w_full()
      .p(8)
      .gap(4)
      .bg(t.popover)
      .text_color(t.foreground)
      .child(div().px(2).pb(4).flex_none().text_size(12).text_color(t.dim).child(
        maxScroll > 0 ? `Link an agent (${first + 1}-${first + shown.length} of ${choices.length}, scroll)` : "Link an agent to this to-do",
      ))
      .child(
        v_flex()
          .id("todo-picker-list")
          .gap(PICKER_ROW_GAP)
          .overflow_hidden()
          .on_scroll_wheel((event, cx) => {
            this.pickScroll = Math.max(0, Math.min((this.pickScroll ?? 0) - event.delta.y, maxScroll));
            cx.notify();
          })
          .children(shown.map((agent) => choice(`pick-${agent.address}`, this.agentLabel(agent), sprites[agent.address], item?.agent === agent.address, link(agent.address))))
          .when(choices.length === 0, (element) => element.child(div().px(2).py(6).text_size(12).text_color(t.dim).child("No agents running"))),
      )
      .when(Boolean(item?.agent), (element) => element.child(choice("pick-none", "Unlink", null, false, unlink)));
  }

  add(cx) {
    let text = this.input.value().trim();
    if (!text) return;
    this.input.set_value("");
    // A link in the text becomes the item's link, and stays out of the visible text.
    const url = text.match(URL_PATTERN)?.[0];
    if (url) text = text.replace(url, "").replace(/\s+/g, " ").replace(/\s*-\s*$/, "").trim() || "Link";
    this.change(cx, (data) => {
      data.lists[0].items.push({
        id: Math.random().toString(36).slice(2, 10),
        text,
        ...(url ? { url } : {}),
        done: false,
        created: Date.now(),
      });
    });
  }

  startEdit(cx, item) {
    this.editing = item.id;
    this.confirmDelete = null;
    this.editInput.set_value(String(item.text));
    cx.notify();
    // The box has to be on screen before it can take the keyboard.
    cx.timer.after(50, () => this.editInput.focus());
  }

  // Saves the edit. Like adding, a link typed into the text becomes the item's link. Empty text keeps the old text.
  commitEdit(cx) {
    const id = this.editing;
    if (!id) return;
    this.editing = null;
    let text = this.editInput.value().trim();
    const url = text.match(URL_PATTERN)?.[0];
    if (url) text = text.replace(url, "").replace(/\s+/g, " ").replace(/\s*-\s*$/, "").trim();
    cx.notify();
    if (!text && !url) return;
    this.change(cx, (data) => {
      const found = findItem(data, id);
      if (!found) return;
      if (text) found.item.text = text;
      if (url) found.item.url = url;
    });
  }

  // An item's work is over when it's ticked off, deleted or cleared, so its linked agent's tab
  // closes too. Only a live agent; the last tab in a space closes the space, so then Herdr asks first.
  closeLinkedAgents(addresses) {
    const live = new Map(agents().map((agent) => [agent.address, agent]));
    for (const address of new Set(addresses)) {
      const agent = live.get(address);
      if (!agent?.tab) continue;
      const tabCount = spaces().find((space) => space.id === agent.space)?.tabs.length ?? 1;
      run("tab.close", tabCount > 1 ? { id: agent.tab, confirmed: true } : { id: agent.tab });
    }
  }

  toggle(cx, id) {
    const closing = [];
    this.change(cx, (data) => {
      const found = findItem(data, id);
      if (!found) return;
      found.item.done = !found.item.done;
      if (found.item.done && found.item.agent) closing.push(found.item.agent);
    }, () => this.closeLinkedAgents(closing));
  }

  remove(cx, id) {
    const closing = [];
    this.change(cx, (data) => {
      const found = findItem(data, id);
      if (!found) return;
      if (found.item.agent) closing.push(found.item.agent);
      found.list.items.splice(found.index, 1);
    }, () => this.closeLinkedAgents(closing));
  }

  // Swaps with the next open item in that direction (done items are shown elsewhere, so they're skipped).
  move(cx, id, direction) {
    this.change(cx, (data) => {
      const found = findItem(data, id);
      if (!found) return;
      const { items } = found.list;
      let target = found.index + direction;
      while (target >= 0 && target < items.length && items[target].done) target += direction;
      if (target < 0 || target >= items.length) return;
      [items[found.index], items[target]] = [items[target], items[found.index]];
    });
  }

  clearDone(cx) {
    const closing = [];
    this.change(cx, (data) => {
      for (const list of data.lists) {
        for (const item of list.items) if (item.done && item.agent) closing.push(item.agent);
        list.items = list.items.filter((item) => !item.done);
      }
    }, () => this.closeLinkedAgents(closing));
  }

  smallButton(id, tooltip, icon, action) {
    const t = theme();
    return div()
      .id(id)
      .flex_none()
      .p(2)
      .text_color(t.dim)
      .cursor_pointer()
      .hover((style) => style.bg(t.hover).text_color(t.foreground))
      .tooltip(tooltip)
      .on_click((_event, cx) => { cx.stop_propagation(); action(cx); })
      .child(svg(icon).size(13));
  }

  row(item, t, openItems) {
    const position = openItems.indexOf(item);
    const hovered = this.hovered === item.id;
    const armed = this.confirmDelete === item.id;
    const checkbox = div()
      .size(15)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .border(1)
      .border_color(BORDER)
      .bg(item.done ? "#45a200" : "#000020")
      .when(item.done, (element) => element.child(svg("mods/workspace-chrome/check.svg").size(11).text_color("#ffffff")));
    const remove = armed
      ? h_flex().id(`todo-sure-${item.id}`).flex_none().px(5).h(20).items_center().border(1).border_color("#ff4040").bg("#f00000")
        .text_size(11).text_color("#ffffff").cursor_pointer().tooltip("Click again to delete")
        .on_click((_event, cx) => { cx.stop_propagation(); this.confirmDelete = null; this.hovered = null; this.remove(cx, item.id); })
        .child("Sure?")
      : this.smallButton(`todo-delete-${item.id}`, "Delete", "mods/workspace-chrome/x.svg", (cx) => { this.confirmDelete = item.id; cx.notify(); });
    // A linked agent shows as its footballer (the same one as in the agents list); clicking it jumps there.
    const liveAgent = item.agent ? agents().find((agent) => agent.address === item.agent) : null;
    const sprite = liveAgent ? (shared("woa.sprites") ?? {})[liveAgent.address] : null;
    const chip = liveAgent
      ? div()
        .id(`todo-agent-${item.id}`)
        .flex_none()
        .cursor_pointer()
        .tooltip(`Go to ${this.agentLabel(liveAgent)}`)
        .on_click((_event, cx) => { cx.stop_propagation(); run("pane.focus", { pane: liveAgent.pane }); })
        .child(sprite ? image(`mods/woa-agents/pixels/${sprite}.svg`).w(26).h(26) : div().size(10).rounded_full().bg("#45a200"))
      : null;
    // What shows on hover, in order.
    const editing = this.editing === item.id;
    const toolbar = [];
    // The buttons stay out of the way while the text is being edited.
    if (!editing) {
    if (hovered && !item.done && !liveAgent) toolbar.push(this.smallButton(`todo-start-${item.id}`, "Start an agent on this", "mods/woa-todo/play.svg", () => this.start(item)));
    if (hovered && !item.done) toolbar.push(this.smallButton(`todo-attach-${item.id}`, liveAgent ? "Change the linked agent" : "Link an existing agent", "mods/woa-todo/chain.svg", () => this.openPicker(item)));
    toolbar.push(...(hovered ? [this.smallButton(`todo-edit-${item.id}`, "Edit", "mods/woa-todo/pencil.svg", (cx) => this.startEdit(cx, item))] : []));
    if (hovered && !item.done && position > 0) toolbar.push(this.smallButton(`todo-up-${item.id}`, "Move up", "mods/woa-todo/up.svg", (cx) => this.move(cx, item.id, -1)));
    if (hovered && !item.done && position >= 0 && position < openItems.length - 1) toolbar.push(this.smallButton(`todo-down-${item.id}`, "Move down", "mods/workspace-chrome/chevron-down.svg", (cx) => this.move(cx, item.id, 1)));
    if (hovered || armed) toolbar.push(remove);
    }
    // How far from the row's right edge the strip sits: past the padding, border, and the fixed link and agent icons.
    const fixedWidth = (item.url ? 17 : 0) + (chip ? 26 : 0) + (item.url && chip ? 8 : 0);
    const toolbarRight = 8 + 1 + fixedWidth + (fixedWidth ? 8 : 0);
    return h_flex()
      .id(`todo-${item.id}`)
      .relative()
      .mx(8)
      .mb(3)
      .px(8)
      .min_h(30)
      .py(4)
      .gap(8)
      .flex_none()
      .items_center()
      .border(1)
      .border_color(ROW_BORDER)
      .bg(t.surface)
      .text_size(13)
      .cursor_pointer()
      .hover((style) => style.bg(t.hover))
      .on_hover((on, cx) => {
        if (on) this.hovered = item.id;
        else if (this.hovered === item.id) { this.hovered = null; if (this.confirmDelete === item.id) this.confirmDelete = null; }
        cx.notify();
      })
      .on_click((_event, cx) => { if (!editing) this.toggle(cx, item.id); })
      .child(checkbox)
      // One line, cut off with an ellipsis, so the row is the same height whatever the hover buttons do.
      .child(editing
        ? div().id(`todo-edit-box-${item.id}`).flex_1().min_w(0).on_click((_event, cx) => cx.stop_propagation()).child(
          Input.new(this.editInput).w_full().h(22).px(4).border_1().border_color("#ffffff").bg("#000020").text_size(13).text_color(t.foreground),
        )
        : div().id(`todo-text-${item.id}`).flex_1().min_w(0).truncate().text_color(item.done ? t.dim : t.foreground).tooltip(String(item.text)).child(String(item.text)))
      .when(Boolean(item.url), (element) => element.child(
        this.smallButton(`todo-link-${item.id}`, "Open the link", "mods/woa-todo/link.svg", () => { exec(window()?.platform === "macos" ? "open" : "xdg-open", [item.url]).catch(() => {}); }),
      ))
      .when(Boolean(chip), (element) => element.child(chip))
      // The hover buttons are laid over the end of the text, just left of the link and agent icons, which never
      // move. (Absolute, so they don't take part in the row's layout.)
      .when(toolbar.length > 0, (element) => element.child(
        h_flex().absolute().top(0).bottom(0).right(toolbarRight).px(6).gap(2).items_center().bg(t.hover).children(toolbar),
      ));
  }

  bar(id, label, count, fill, extra) {
    return h_flex()
      .id(id)
      .mx(8)
      .mt(6)
      .mb(5)
      .px(10)
      .h(26)
      .gap(8)
      .items_center()
      .flex_none()
      .border(1)
      .border_color(BORDER)
      .bg(fill)
      .text_size(12)
      .child(div().text_color("#ffffff").flex_1().truncate().child(String(label)))
      .child(div().text_color("#afafba").child(String(count)))
      .when(Boolean(extra), (element) => element.child(extra));
  }

  render(_cx) {
    if (this.pickItem) return this.pickMenu();
    const t = theme();
    const lists = this.data?.lists ?? [];
    const openByList = lists.map((list) => list.items.filter((item) => !item.done));
    const openCount = openByList.reduce((total, items) => total + items.length, 0);
    const done = lists.flatMap((list) => list.items.filter((item) => item.done));

    const header = this.bar("todo-header", "To-do", openCount, "#0000c8");
    const field = h_flex().flex_none().px(8).mb(6).child(
      Input.new(this.input)
        .w_full()
        .h(30)
        .px(8)
        .border_1()
        .border_color(this.inputFocused ? "#ffffff" : ROW_BORDER)
        .bg(t.surface)
        .text_size(13)
        .text_color(t.foreground),
    );

    const body = [];
    if (this.error) body.push(div().px(12).py(6).text_size(11).text_color("#ff7a0e").child(`Trouble with the list: ${this.error}`));
    if (this.data) {
      lists.forEach((list, index) => {
        if (lists.length > 1) body.push(this.bar(`todo-list-${index}`, list.name, openByList[index].length, "#000064"));
        body.push(...openByList[index].map((item) => this.row(item, t, openByList[index])));
      });
      if (openCount === 0 && done.length === 0) body.push(div().px(12).py(8).text_size(12).text_color(t.dim).child("Nothing to do"));
      if (done.length > 0) {
        const clear = h_flex()
          .id("todo-clear")
          .flex_none()
          .px(6)
          .h(18)
          .items_center()
          .border(1)
          .border_color(this.confirmClear ? "#ff4040" : BORDER)
          .bg(this.confirmClear ? "#f00000" : "#000040")
          .text_size(11)
          .text_color("#ffffff")
          .cursor_pointer()
          .on_hover((on, cx) => { if (!on && this.confirmClear) { this.confirmClear = false; cx.notify(); } })
          .on_click((_event, cx) => {
            cx.stop_propagation();
            if (!this.confirmClear) { this.confirmClear = true; cx.notify(); return; }
            this.confirmClear = false;
            this.clearDone(cx);
          })
          .child(this.confirmClear ? "Sure?" : "Clear");
        const doneBar = this.bar("todo-done", "Done", done.length, "#2f5a00", this.showDone ? clear : null)
          .cursor_pointer()
          .on_click((_event, cx) => { this.showDone = !this.showDone; cx.notify(); });
        body.push(doneBar);
        if (this.showDone) body.push(...done.map((item) => this.row(item, t, [])));
      }
    } else if (!this.error) {
      body.push(div().px(12).py(8).text_size(12).text_color(t.dim).child("Loading..."));
    }

    return v_flex()
      .id("todo-list")
      .size_full()
      .min_h(0)
      .child(header)
      .child(field)
      .child(v_flex().id("todo-scroll").flex_1().min_h(0).overflow_y_scrollbar().children(body));
  }
}
