import { div } from "gpui-kit";
import { chromeOf, tokens } from "../theme/tokens.js";

export function palette(state) {
  const look = state.look ?? {};
  const chrome = chromeOf();
  const mode = look.mode ?? chrome?.mode ?? "dark";
  return { mode, t: tokens(mode), fonts: state.fonts ?? null };
}

export function textOf(fonts, voice, size, color, content) {
  const family = fonts?.[voice] ?? null;
  return div()
    .text_size(size)
    .text_color(color)
    .when(family !== null, (el) => el.font_family(family))
    .child(content);
}
