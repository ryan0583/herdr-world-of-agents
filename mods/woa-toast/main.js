// How notifications look, in the Herdr World of Agents style.
//
// An agent notification (an agent finished, or needs you) shows that agent's footballer and its name. When Herdr
// isn't the app in front, the same thing is also sent as a system notification, with the footballer as its picture
// (png/, made by tools/make_notification_images.py): on macOS through terminal-notifier
// (brew install terminal-notifier), on Linux through notify-send. Without either, there's no system notification.
// Anything else posted with notify() (an update ready, a machine needing a login) just shows its title and text.
//
// Herdr gives an agent notification: title "<Program> finished" or "<Program> needs you", body "<space> / <tab>",
// and the action agent.focus with the agent's terminal address.

import { View, div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, run, theme, agents, spaces, shared, window, exec, appHome } from "herdr";

const NEEDS = "#f00000";
const FINISHED = "#ff7a0e";
const OTHER = "#0000f0";

// Where Homebrew puts terminal-notifier's app (Apple silicon, then Intel).
const TERMINAL_NOTIFIER_APPS = [
  "/opt/homebrew/opt/terminal-notifier/terminal-notifier.app",
  "/usr/local/opt/terminal-notifier/terminal-notifier.app",
];

// Sends a system notification; resolves once it's gone out (or there was no way to send one).
async function systemNotification(title, subtitle, message, picture) {
  if (window()?.platform === "macos") {
    // terminal-notifier is the route macOS actually shows with a picture. It has to be launched as an app
    // (open -a) for macOS to let it notify; run as a plain command it's refused.
    for (const app of TERMINAL_NOTIFIER_APPS) {
      const args = ["-a", app, "--args", "-title", title, "-subtitle", subtitle, "-message", message];
      if (picture) args.push("-contentImage", picture);
      const result = await exec("open", args).catch(() => null);
      if (result?.code === 0) return;
    }
    return;
  }
  await exec("notify-send", [...(picture ? ["-i", picture] : []), title, `${subtitle}\n${message}`]).catch(() => null);
}

// The name the agents list shows: its tab's name, or its title when the tab is only numbered.
function agentLabel(agent) {
  const name = agent.tab_name ?? "";
  return !name || /^\d+$/.test(name) ? agent.title || name || agent.address : name;
}

// Turns what Herdr passed into what to show, or null if this isn't about an agent.
function describe(p) {
  const terminal = p.action?.name === "agent.focus" ? p.action.args?.terminal : null;
  const agent = terminal ? agents().find((candidate) => candidate.address === terminal) : null;
  if (!agent) return null;
  const needs = /needs/i.test(p.title ?? "");
  const space = String(p.body ?? "").split(" / ")[0];
  const sprite = (shared("woa.sprites") ?? {})[terminal] ?? null;
  return {
    name: agentLabel(agent),
    what: needs ? "Needs you" : /finish/i.test(p.title ?? "") ? "Finished" : String(p.title ?? ""),
    needs,
    space: spaces().length > 1 ? space : "",
    sprite,
    picture: sprite ? `${appHome()}/mods/woa-toast/png/${sprite}.png` : "",
  };
}

// What a hand-opened toast shows, to look at it: an example about the first agent.
function example(given) {
  return {
    ...given,
    title: "Claude Code finished",
    body: "Work / example",
    action: { name: "agent.focus", args: { terminal: agents()[0]?.address ?? "" } },
  };
}

export default class SensiToast extends View {
  init(_props, cx) {
    const given = props() ?? {};
    // A preview (opened by hand, with nothing in it) looks up the message but never sends a macOS notification.
    const preview = !given.title;
    const p = preview ? example(given) : given;
    const info = describe(p);
    if (!info) return;
    // No popup inside the app for an agent finishing or needing you (the agents list and the sound already say so).
    // Anything else posted with notify() (an update ready, a failure) still shows as usual.
    // Only when Herdr isn't the app in front is there anything to send: a system notification.
    const away = window()?.active === false || window()?.visible === false;
    if (!preview && !away) {
      closeOverlay(given.overlay);
      return;
    }
    // What the agent last said (or is asking to do), read from its transcript by scripts/last_message.py. Claude Code
    // agents only; for anything else, or if it can't be read, the notification just says "Finished" or "Needs you".
    const terminal = p.action.args.terminal;
    cx.spawn(async (cx) => {
      const text = await exec("python3", [`${appHome()}/mods/woa-toast/scripts/last_message.py`, terminal], { timeout: 8000 })
        .then((result) => JSON.parse(result.stdout).text || "")
        .catch(() => "");
      this.message = text;
      cx.notify();
      if (preview) return;
      await systemNotification(info.name, info.space ? `${info.what} · ${info.space}` : info.what, text || info.what, info.picture);
      // Close the in-app popup once the notification has gone out, so nothing is left behind when Herdr comes forward.
      closeOverlay(given.overlay);
    });
  }

  render(_cx) {
    const t = theme();
    // Opened by hand with no notification (to look at it): show an example using the first agent.
    const given = props() ?? {};
    const p = given.title ? given : example(given);
    const info = describe(p);
    const stripe = info ? (info.needs ? NEEDS : FINISHED) : OTHER;
    const line = (text, build) => (p.fitHeight ? build(div().child(text)) : build(div().truncate().child(String(text).split("\n", 1)[0])));
    return h_flex()
      .id("toast")
      .when(p.fitHeight, (element) => element.w_full().min_h(70).flex_none().py(12))
      .when(!p.fitHeight, (element) => element.size_full())
      .gap(12)
      .items_center()
      .bg(t.popover)
      .cursor_pointer()
      .hover((style) => style.bg(t.hover))
      .on_click(() => {
        if (given.action?.name) run(given.action.name, given.action.args ?? {});
        closeOverlay(given.overlay);
      })
      .child(div().w(4).h_full().flex_none().bg(stripe))
      .when(Boolean(info?.sprite), (element) => element.child(image(`mods/woa-agents/pixels/${info.sprite}w1.svg`).w(39).h(39).flex_none()))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .pr(14)
          .child(line(info ? info.name : p.title ?? "", (element) => element.font_semibold().text_size(14).text_color(t.foreground)))
          .when(Boolean(info || p.body), (element) => element.child(
            line(info ? `${info.what}${info.space ? ` · ${info.space}` : ""}` : p.body, (row) => row.text_size(12).text_color(info ? (info.needs ? "#ff7070" : "#ffb070") : t.muted)),
          ))
          // What the agent last said, so the toast says something the agents list doesn't.
          .when(Boolean(info && this.message), (element) => element.child(
            line(this.message, (row) => row.mt(3).text_size(12).text_color(t.foreground)),
          )),
      );
  }
}
