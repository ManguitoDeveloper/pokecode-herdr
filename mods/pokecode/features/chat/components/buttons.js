import { div, svg } from "gpui-kit";
import { inFont } from "../../../shared/ui/bands.js";
import { SIZES, TYPE } from "../../../shared/theme/tokens.js";
import { ACTION_HEIGHT, BUTTON, BUTTON_ICON, DOT } from "../chat.constants.js";

export function dot(color) {
  return div()
    .flex_none()
    .w(DOT)
    .h(DOT)
    .rounded(DOT / 2)
    .bg(color);
}

export function iconButton(paint, { id, icon, tip, press, color, disabled = false }) {
  const { t } = paint;
  return div()
    .id(id)
    .flex_none()
    .w(BUTTON.width)
    .h(BUTTON.height)
    .flex()
    .items_center()
    .justify_center()
    .rounded(SIZES.radius.control)
    .tooltip(tip)
    .when(disabled, (el) => el.opacity(0.4))
    .when(!disabled, (el) =>
      el
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click((_event, cx) => press(cx))
    )
    .child(
      svg(icon)
        .w(BUTTON_ICON)
        .h(BUTTON_ICON)
        .text_color(color ?? t.t2)
    );
}

export function textButton(paint, { id, label, press, primary = false }) {
  const { t, fonts } = paint;
  const fill = primary ? t.blue : t.raise2;
  const ink = primary ? t.onAccent : t.t1;
  return inFont(div(), fonts.body)
    .id(id)
    .flex_none()
    .h(ACTION_HEIGHT)
    .px(14)
    .flex()
    .items_center()
    .rounded(SIZES.radius.control)
    .bg(fill)
    .text_size(TYPE.body.name - 0.5)
    .font_medium()
    .text_color(ink)
    .whitespace_nowrap()
    .cursor_pointer()
    .on_click((_event, cx) => press(cx))
    .child(label);
}
