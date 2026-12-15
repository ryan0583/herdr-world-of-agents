// A thin strip beside a side panel with one button that hides or shows that panel.
// The layout gives each strip a `target` (the id of the layout node to toggle) and a `side`.
// The strip stays on screen when its panel is hidden, so there is always a way to bring it back.

import { View, div, svg } from "gpui-kit";
import { v_flex } from "gpui-base";
import { props, run, theme } from "herdr";

export default class EdgeToggle extends View {
  render() {
    const t = theme();
    const { target, side } = props() ?? {};
    return v_flex()
      .size_full()
      .bg(t.chrome)
      .items_center()
      // Clear of the brand row and the macOS traffic lights.
      .pt(54)
      .child(
        div()
          .id(`edge-toggle-${target}`)
          .p(4)
          .text_color(t.dim)
          .cursor_pointer()
          .hover((style) => style.bg(t.hover).text_color(t.foreground))
          .tooltip(side === "left" ? "Show or hide the agents (cmd-b)" : "Show or hide the to-dos and pull requests (cmd-shift-b)")
          .on_click(() => run("layout.toggle", { id: target }))
          .child(svg(side === "left" ? "mods/woa-edge/panel-left.svg" : "mods/woa-edge/panel-right.svg").size(14)),
      );
  }
}
