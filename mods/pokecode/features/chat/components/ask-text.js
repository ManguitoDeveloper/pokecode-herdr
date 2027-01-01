import { div } from "gpui-kit";
import { v_flex, h_flex, Input } from "gpui-base";
import { inFont } from "../../../shared/ui/bands.js";
import { SIZES, TYPE, withAlpha } from "../../../shared/theme/tokens.js";

export const GAP = 8;
export const TIGHT = 4;
export const ROW_H = 28;
export const CHIP_PAD_X = 6;
export const CHIP_PAD_Y = 2;
export const WELL_PAD = 8;
export const COMMAND_MAX = 160;
const MUTED = 0.72;

export const ink = (paint) => paint.t.skinInk;
export const muted = (paint) => paint.t.skinMuted ?? withAlpha(ink(paint), MUTED);

export function pixel(value, size, paint, color = ink(paint)) {
  return inFont(div(), paint.fonts.pixel).text_size(size).text_color(color).child(value);
}

export function small(value, paint, color = ink(paint)) {
  return inFont(div(), paint.fonts.small).text_size(TYPE.small.hint).text_color(color).child(value);
}

export function body(value, size, paint, color = ink(paint)) {
  return inFont(div(), paint.fonts.body).text_size(size).text_color(color).child(value);
}

export function mono(value, size, paint, color = ink(paint)) {
  return inFont(div(), paint.fonts.mono).text_size(size).text_color(color).child(value);
}

export function chip(value, paint) {
  return h_flex()
    .flex_none()
    .items_center()
    .px(CHIP_PAD_X)
    .py(CHIP_PAD_Y)
    .rounded(SIZES.radius.skin)
    .bg(paint.t.skinWell)
    .child(pixel(value, TYPE.pixel.card, paint));
}

export function well(lines, paint, maxHeight, id) {
  return v_flex()
    .id(id)
    .w_full()
    .max_h(maxHeight)
    .overflow_y_scrollbar()
    .p(WELL_PAD)
    .rounded(SIZES.radius.skin)
    .bg(paint.t.skinWell)
    .children(lines);
}

export function monoLines(value, paint) {
  return String(value)
    .split("\n")
    .map((line) => mono(line === "" ? " " : line, TYPE.mono.code, paint));
}

export const metaLine = (value, paint) => body(value, TYPE.body.meta, paint, muted(paint));

export function textField(input, height, paint, name) {
  return div()
    .flex_1()
    .min_w_0()
    .h(height)
    .px(WELL_PAD)
    .rounded(SIZES.radius.skin)
    .bg(paint.t.skinWell)
    .when(Boolean(input), (el) =>
      el.child(
        Input.new(input)
          .accessibility_label(name)
          .size_full()
          .text_size(TYPE.body.name)
          .text_color(ink(paint))
      )
    );
}
