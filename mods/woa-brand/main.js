// The top row of the sidebar, in the style of a classic football game's title screen:
// a multicoloured logo, with a small tagline. Window dragging comes from the layout block.

import { View, div, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, window } from "herdr";

export default class SensiBrand extends View {
  render() {
    const t = theme();
    return h_flex()
      .size_full()
      .font_family("Jersey 15")
      .bg(t.chrome)
      .pl(14)
      .pr(12)
      .gap(12)
      .items_center()
      // On macOS the traffic lights sit over the top-left corner, outside fullscreen.
      .when(window()?.platform === "macos" && !window()?.fullscreen, (element) => element.pl(76))
      // The lettering is a picture (chrome gradient letters), made by tools/make_brand_logo.py, since text can't be
      // gradient-filled. The tagline's font, Jersey 15, is in fonts/ (SIL Open Font License).
      .child(image("mods/woa-brand/herdr.png").w(116).h(34).flex_none())
      .child(div().flex_1())
      .child(div().text_size(14).text_color(t.dim).child("WORLD OF AGENTS"));
  }
}
