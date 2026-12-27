import { div, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { fonts as installedFonts } from "herdr";
import { pressed, typed } from "./chrome.js";
import { pickFonts } from "./theme.js";

export function fontsOf(host) {
  return host?.look?.fonts?.() ?? pickFonts(installedFonts());
}

export function pressable(element, handler) {
  return element.cursor_pointer().on_mouse_down("left", pressed(handler));
}

export function iconImage(path, size) {
  return image(path).w(size).h(size).flex_none();
}

export function chipButton(tokens, fonts, button) {
  const face = h_flex()
    .id(`scm-button-${button.id}`)
    .h(24)
    .px(8)
    .flex_none()
    .items_center()
    .justify_center()
    .rounded(6)
    .border(1)
    .border_color(tokens.hairline)
    .when(button.selected === true, (el) =>
      el.bg(tokens.selected).border_color(tokens.selectedRing)
    )
    .when(button.selected !== true && button.disabled !== true, (el) =>
      el.hover((s) => s.bg(tokens.hover))
    )
    .when(button.disabled === true, (el) => el.opacity(0.4))
    .child(
      typed(div(), button.family ?? fonts.body, 12, tokens.t2)
        .whitespace_nowrap()
        .child(button.label)
    );
  if (button.disabled === true) return face;
  return pressable(face, button.onPress);
}
