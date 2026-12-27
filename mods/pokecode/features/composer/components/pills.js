import { svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { glyph, inFont } from "../../../shared/ui/bands.js";
import { BUTTON } from "../../../shared/ui/composer-box.js";
import { TYPE } from "../../../shared/theme/tokens.js";
import { CLOCK, COMPOSER_PILL_HEIGHT, PILL_ICON } from "../composer.constants.js";

export function pillBase(id, paint) {
  return h_flex()
    .id(id)
    .flex_none()
    .h(COMPOSER_PILL_HEIGHT)
    .min_w(COMPOSER_PILL_HEIGHT)
    .px(10)
    .gap(5)
    .items_center()
    .justify_center()
    .rounded(COMPOSER_PILL_HEIGHT / 2)
    .text_size(TYPE.body.meta + 0.5)
    .font_medium()
    .bg(paint.t.raise)
    .text_color(paint.t.t2);
}

export function circle(id) {
  return h_flex()
    .id(id)
    .flex_none()
    .w(BUTTON)
    .h(BUTTON)
    .items_center()
    .justify_center()
    .rounded(BUTTON / 2);
}

export function circleBase(id, paint) {
  return circle(id).bg(paint.t.raise).text_color(paint.t.t2);
}

export function actionCircle(id, paint, onClick) {
  return circleBase(id, paint)
    .cursor_pointer()
    .hover((state) => state.bg(paint.t.hover))
    .on_click(onClick);
}

export function actionPill(id, paint, onClick) {
  return pillBase(id, paint)
    .cursor_pointer()
    .hover((state) => state.bg(paint.t.hover))
    .on_click(onClick);
}

export function glyphPill(id, label, paint, onClick) {
  return inFont(actionPill(id, paint, onClick), paint.fonts.mono)
    .px(9)
    .child(label);
}

export function clockPill(id, paint, onClick) {
  return actionPill(id, paint, onClick)
    .px(7)
    .child(
      svg(CLOCK)
        .w(PILL_ICON + 2)
        .h(PILL_ICON + 2)
        .text_color(paint.t.t2)
    );
}

export function chevron(paint) {
  return glyph("cursor-down", [12, 8], paint.t.t3);
}
